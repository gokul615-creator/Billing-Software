import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { customerService } from '../electron/services/customer.service';
import { inventoryService } from '../electron/services/inventory.service';
import { invoiceService } from '../electron/services/invoice.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { buildGstInvoiceHtml } from '../electron/services/pdf.service';
import { settingsService } from '../electron/services/settings.service';
import { supplierService } from '../electron/services/supplier.service';

describe('Phase 3: Billing, Purchases & Inventory Integration', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-packs-p3-'));
  const dbPath = path.join(tempDir, 'test.db');

  let productId = 0;
  let customerIntraId = 0;
  let customerInterId = 0;
  let supplierId = 0;

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, path.resolve(process.cwd(), 'prisma', 'migrations'));
    await ensureDefaultSeedData(prisma);

    const p = await productService.create({
      name: 'Refined Sunflower Oil 15L Tin',
      sku: 'OIL-15L',
      barcode: '',
      hsnCode: '1512',
      description: '',
      categoryId: null,
      unit: 'TIN',
      purchasePricePaise: 180000, // ₹1,800
      sellingPricePaise: 200000, // ₹2,000
      mrpPaise: 220000,
      gstBps: 500, // 5%
      stockMilli: 2000, // 2 tins opening
      minStockMilli: 5000,
    });
    productId = p.id;

    const cIntra = await customerService.create({
      name: 'Local Mart',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '33AABCL1234D1Z1',
      address: '',
      city: 'Chennai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    customerIntraId = cIntra.id;

    const cInter = await customerService.create({
      name: 'Bengaluru Wholesale',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '29AABCB1234E1Z1',
      address: '',
      city: 'Bengaluru',
      stateName: 'Karnataka',
      stateCode: '29',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    customerInterId = cInter.id;

    const supp = await supplierService.create({
      name: 'Agri Mills Pvt Ltd',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '33AABCA9999F1Z1',
      address: '',
      city: 'Coimbatore',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      notes: '',
    });
    supplierId = supp.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp lock
    }
  });

  it('increases stock on purchase receipt and rejects overselling', async () => {
    const pur = await purchaseService.save({
      supplierId,
      supplierInvoiceNo: 'MILL-101',
      purchaseDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      items: [
        {
          productId,
          qtyMilli: 10000, // +10 tins -> total 12 tins
          unitCostPaise: 185000,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(pur.status).toBe('RECEIVED');
    expect(pur.cgstPaise).toBe(46250);
    expect(pur.sgstPaise).toBe(46250);

    const afterPurchaseProd = await productService.getById(productId);
    expect(afterPurchaseProd.stockMilli).toBe(12000);

    // Try selling 15 tins when only 12 exist -> must fail
    await expect(
      invoiceService.save({
        customerId: customerIntraId,
        invoiceDate: '2026-12-01',
        dueDate: null,
        finalize: true,
        extraDiscountPaise: 0,
        notes: '',
        terms: '',
        items: [
          {
            productId,
            qtyMilli: 15000,
            unitPricePaise: 200000,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 500,
          },
        ],
      }),
    ).rejects.toThrow(/Insufficient stock/);
  });

  it('creates intra-state & inter-state invoices, deducts stock, and restores on cancellation', async () => {
    const inv1 = await invoiceService.save({
      customerId: customerIntraId,
      invoiceDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 4000, // 4 tins
          unitPricePaise: 200000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(inv1.supplyType).toBe('INTRA_STATE');
    expect(inv1.cgstPaise).toBe(20000);
    expect(inv1.sgstPaise).toBe(20000);
    expect(inv1.grandTotalPaise).toBe(840000);

    const inv2 = await invoiceService.save({
      customerId: customerInterId,
      invoiceDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 2000, // 2 tins
          unitPricePaise: 200000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(inv2.supplyType).toBe('INTER_STATE');
    expect(inv2.igstPaise).toBe(20000);
    expect(inv2.cgstPaise).toBe(0);
    expect(inv2.invoiceNumber).not.toBe(inv1.invoiceNumber);

    expect((await productService.getById(productId)).stockMilli).toBe(6000);

    // Cancel inv2 -> stock restored to 8000
    const cancelled = await invoiceService.cancel({ id: inv2.id, reason: 'Order cancelled by buyer' });
    expect(cancelled.status).toBe('CANCELLED');
    expect((await productService.getById(productId)).stockMilli).toBe(8000);

    // Manual adjustment OUT 2 -> 6000, and OUT 10 rejected
    await inventoryService.adjustStock({
      productId,
      direction: 'OUT',
      qtyMilli: 2000,
      reason: 'Damaged tin leakage',
    });
    expect((await productService.getById(productId)).stockMilli).toBe(6000);

    // Stock IN without reason succeeds and records default "Stock added"
    await inventoryService.adjustStock({
      productId,
      direction: 'IN',
      qtyMilli: 5000,
    });
    expect((await productService.getById(productId)).stockMilli).toBe(11000);

    // Stock OUT without reason succeeds and records default "Stock removed"
    await inventoryService.adjustStock({
      productId,
      direction: 'OUT',
      qtyMilli: 5000,
    });
    expect((await productService.getById(productId)).stockMilli).toBe(6000);

    await expect(
      inventoryService.adjustStock({
        productId,
        direction: 'OUT',
        qtyMilli: 10000,
      }),
    ).rejects.toThrow(/Cannot reduce stock below zero/);

    const movements = await inventoryService.listMovements({ productId });
    expect(movements.length).toBe(8);
    expect(movements[0].reason).toBe('Stock removed');
    expect(movements[1].reason).toBe('Stock added');

    // Verify GARUDA PACKS invoice HTML generation (both A4_GST & A4_COMPACT)
    const settings = await settingsService.get();
    const htmlStandard = buildGstInvoiceHtml(inv1, settings);
    expect(htmlStandard).toContain('GARUDA PACKS');
    expect(htmlStandard).toContain('#556B2F');
    expect(htmlStandard).toContain(inv1.invoiceNumber);

    const htmlCompact = buildGstInvoiceHtml(inv1, {
      ...settings,
      defaultInvoiceFormat: 'A4_COMPACT',
    });
    expect(htmlCompact).toContain('GARUDA PACKS');

    // Verify allowNegativeStock setting permits negative stock only when enabled
    await settingsService.update({ ...settings, allowNegativeStock: true });
    await inventoryService.adjustStock({
      productId,
      direction: 'OUT',
      qtyMilli: 10000,
      reason: 'Authorized negative stock test',
    });
    expect((await productService.getById(productId)).stockMilli).toBe(-4000);
    await settingsService.update({ ...settings, allowNegativeStock: false });
  });
});
