import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { customerService } from '../electron/services/customer.service';
import { expenseService } from '../electron/services/expense.service';
import { invoiceService } from '../electron/services/invoice.service';
import { paymentService } from '../electron/services/payment.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { supplierService } from '../electron/services/supplier.service';

describe('Phase 4: Payments, Partial Settlements, Voiding & Expenses', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vyapardesk-p4-'));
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
      name: 'Basmati Rice 25kg',
      sku: 'RICE-25',
      barcode: '',
      hsnCode: '1006',
      description: '',
      categoryId: null,
      unit: 'BAG',
      purchasePricePaise: 200000,
      sellingPricePaise: 240000,
      mrpPaise: null,
      gstBps: 500,
      stockMilli: 20000,
      minStockMilli: 5000,
    });

    const cust = await customerService.create({
      name: 'Metro Supermarket',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '',
      address: '',
      city: 'Chennai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    customerId = cust.id;

    const supp = await supplierService.create({
      name: 'Punjab Grain Mills',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '',
      address: '',
      city: 'Amritsar',
      stateName: 'Punjab',
      stateCode: '03',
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
          qtyMilli: 5000,
          unitPricePaise: 240000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    invoiceId = inv.id; // Total = ₹12,600 (1260000 paise)

    const pur = await purchaseService.save({
      supplierId,
      supplierInvoiceNo: 'PGM-55',
      purchaseDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      items: [
        {
          productId: prod.id,
          qtyMilli: 10000,
          unitCostPaise: 200000,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    purchaseId = pur.id; // Total = ₹21,000 (2100000 paise)
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp lock
    }
  });

  it('tracks partial and full customer payments, voids cleanly, and blocks cancelling paid invoices', async () => {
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

  it('records supplier payments and operating expenses with voiding', async () => {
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

    const exp = await expenseService.create({
      expenseDate: '2026-12-01',
      category: 'TRANSPORT',
      title: 'Freight charges',
      vendorName: 'KPN Logistics',
      amountPaise: 150000,
      gstPaise: 7500,
      paymentMode: 'CASH',
      referenceNo: '',
      notes: '',
    });
    expect(exp.totalPaise).toBe(157500);
    expect(exp.status).toBe('ACTIVE');

    const voidExp = await expenseService.voidExpense({ id: exp.id, reason: 'Duplicate entry' });
    expect(voidExp.status).toBe('VOIDED');
  });
});
