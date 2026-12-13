import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { customerService } from '../electron/services/customer.service';
import { invoiceService } from '../electron/services/invoice.service';
import { paymentService } from '../electron/services/payment.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { supplierService } from '../electron/services/supplier.service';

describe('GARUDA PACKS: Payments, Partial Settlements, Duplicate Guard & Voiding', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-packs-p4-'));
  const dbPath = path.join(tempDir, 'test.db');

  let customerId = 0;
  let supplierId = 0;
  let invoiceId = 0;
  let purchaseId = 0;

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, path.resolve(process.cwd(), 'prisma', 'migrations'));
    await ensureDefaultSeedData(prisma);

    const prod = await productService.create({
      name: 'Paper Napkins 100s',
      sku: 'GP-NAP-100',
      barcode: '',
      hsnCode: '4818',
      description: '',
      categoryId: null,
      unit: 'PACKET',
      purchasePricePaise: 20000,
      sellingPricePaise: 24000,
      mrpPaise: null,
      gstBps: 500,
      stockMilli: 200000,
      minStockMilli: 5000,
    });

    const cust = await customerService.create({
      name: 'Metro Supermarket',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '',
      address: 'Chennai',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    customerId = cust.id;

    const supp = await supplierService.create({
      name: 'Coimbatore Paper Mills',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '',
      address: 'Coimbatore',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      notes: '',
    });
    supplierId = supp.id;

    const inv = await invoiceService.save({
      customerId,
      invoiceDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: prod.id,
          qtyMilli: 50000,
          unitPricePaise: 24000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    invoiceId = inv.id; // ₹12,600

    const pur = await purchaseService.save({
      supplierId,
      supplierInvoiceNo: 'CPM-55',
      purchaseDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      items: [
        {
          productId: prod.id,
          qtyMilli: 100000,
          unitCostPaise: 20000,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    purchaseId = pur.id; // ₹21,000
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp lock
    }
  });

  it('tracks partial and full customer payments, blocks duplicates, voids cleanly, and blocks cancelling paid invoices', async () => {
    // Partial ₹5,000
    const p1 = await paymentService.create({
      partyType: 'CUSTOMER',
      customerId,
      paymentDate: '2026-12-01',
      amountPaise: 500000,
      paymentMode: 'UPI',
      referenceNo: 'UPI-111',
      notes: 'Part payment',
      allocations: [{ invoiceId, allocatedPaise: 500000 }],
    });
    expect(p1.status).toBe('ACTIVE');

    // Duplicate reference guard
    await expect(
      paymentService.create({
        partyType: 'CUSTOMER',
        customerId,
        paymentDate: '2026-12-01',
        amountPaise: 500000,
        paymentMode: 'UPI',
        referenceNo: 'UPI-111',
        notes: 'Accidental duplicate',
        allocations: [{ invoiceId, allocatedPaise: 500000 }],
      }),
    ).rejects.toThrow(/already exists/);

    let inv = await invoiceService.getById(invoiceId);
    expect(inv.paidPaise).toBe(500000);
    expect(inv.balancePaise).toBe(760000);
    expect(inv.paymentStatus).toBe('PARTIAL');

    // Cannot cancel invoice while paidPaise > 0
    await expect(
      invoiceService.cancel({ id: invoiceId, reason: 'Attempt while paid' }),
    ).rejects.toThrow(/Void linked customer payment/);

    // Void p1 -> balance returns to full
    const voided = await paymentService.voidPayment({ id: p1.id, reason: 'UPI bounced' });
    expect(voided.status).toBe('VOIDED');

    inv = await invoiceService.getById(invoiceId);
    expect(inv.paidPaise).toBe(0);
    expect(inv.balancePaise).toBe(1260000);
    expect(inv.paymentStatus).toBe('UNPAID');

    // Pay full ₹12,600
    await paymentService.create({
      partyType: 'CUSTOMER',
      customerId,
      paymentDate: '2026-12-01',
      amountPaise: 1260000,
      paymentMode: 'BANK_TRANSFER',
      referenceNo: 'NEFT-222',
      notes: '',
      allocations: [{ invoiceId, allocatedPaise: 1260000 }],
    });
    inv = await invoiceService.getById(invoiceId);
    expect(inv.paymentStatus).toBe('PAID');
    expect(inv.balancePaise).toBe(0);
  });

  it('records supplier payments cleanly', async () => {
    await paymentService.create({
      partyType: 'SUPPLIER',
      supplierId,
      paymentDate: '2026-12-01',
      amountPaise: 1000000,
      paymentMode: 'BANK_TRANSFER',
      referenceNo: 'RTGS-901',
      notes: '',
      allocations: [{ purchaseId, allocatedPaise: 1000000 }],
    });

    const pur = await purchaseService.getById(purchaseId);
    expect(pur.paymentStatus).toBe('PARTIAL');
    expect(pur.balancePaise).toBe(1100000);
  });
});
