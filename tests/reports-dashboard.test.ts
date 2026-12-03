import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { customerService } from '../electron/services/customer.service';
import { dashboardService } from '../electron/services/dashboard.service';
import { expenseService } from '../electron/services/expense.service';
import { invoiceService } from '../electron/services/invoice.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { reportService } from '../electron/services/report.service';
import { supplierService } from '../electron/services/supplier.service';

describe('Phase 5: Dashboard KPIs, GST Summary & Profit/Loss Reports', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vyapardesk-p5-'));
  const dbPath = path.join(tempDir, 'test.db');

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, path.resolve(process.cwd(), 'prisma', 'migrations'));
    await ensureDefaultSeedData(prisma);

    const prod = await productService.create({
      name: 'Cooking Palm Oil 15L',
      sku: 'PALM-15',
      barcode: '',
      hsnCode: '1511',
      description: '',
      categoryId: null,
      unit: 'TIN',
      purchasePricePaise: 150000, // ₹1,500
      sellingPricePaise: 180000, // ₹1,800
      mrpPaise: null,
      gstBps: 500, // 5%
      stockMilli: 0,
      minStockMilli: 5000,
    });

    const supp = await supplierService.create({
      name: 'Coastal Refineries',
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
      notes: '',
    });

    const cust = await customerService.create({
      name: 'Surya Traders',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '',
      address: '',
      city: 'Trichy',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });

    // Buy 10 tins at ₹1,500 + 5% GST = ₹15,000 + ₹750 = ₹15,750
    await purchaseService.save({
      supplierId: supp.id,
      supplierInvoiceNo: 'CR-001',
      purchaseDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      items: [
        {
          productId: prod.id,
          qtyMilli: 10000,
          unitCostPaise: 150000,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });

    // Sell 6 tins at ₹1,800 + 5% GST = ₹10,800 + ₹540 = ₹11,340 (paid ₹5,000 immediately)
    await invoiceService.save({
      customerId: cust.id,
      invoiceDate: '2026-12-01',
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: prod.id,
          qtyMilli: 6000,
          unitPricePaise: 180000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
      initialPayment: {
        amountPaise: 500000,
        paymentMode: 'UPI',
        referenceNo: 'UPI-555',
        notes: '',
      },
    });

    // Operating expense ₹400
    await expenseService.create({
      expenseDate: '2026-12-01',
      category: 'TRANSPORT',
      title: 'Delivery Van Fuel',
      vendorName: '',
      amountPaise: 40000,
      gstPaise: 0,
      paymentMode: 'CASH',
      referenceNo: '',
      notes: '',
    });
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp lock
    }
  });

  it('computes accurate dashboard KPIs, GST liability, stock valuation, and Profit & Loss', async () => {
    const dash = await dashboardService.getSummary();
    expect(dash.totalSalesPaise).toBe(1134000);
    expect(dash.totalPurchasesPaise).toBe(1575000);
    expect(dash.totalCollectedPaise).toBe(500000);
    expect(dash.customerOutstandingPaise).toBe(634000);
    expect(dash.supplierOutstandingPaise).toBe(1575000);
    expect(dash.lowStockCount).toBe(1); // 4 tins <= 5 min
    expect(dash.inventoryValuePaise).toBe(600000); // 4 * 1500

    const gst = await reportService.gst({ fromDate: '2026-12-01', toDate: '2026-12-31' });
    expect(gst.outwardSupplies.totalTaxPaise).toBe(54000);
    expect(gst.inwardSupplies.totalTaxPaise).toBe(75000);
    expect(gst.netGstLiabilityPaise).toBe(-21000);
    expect(gst.hsnSummary[0].hsnCode).toBe('1511');

    const pnl = await reportService.profitLoss({ fromDate: '2026-12-01', toDate: '2026-12-31' });
    // Revenue excl tax = 1080000, COGS = 6 * 150000 = 900000 -> Gross Profit = 180000
    // Expenses = 40000 -> Net Profit = 140000
    expect(pnl.revenueExclTaxPaise).toBe(1080000);
    expect(pnl.cogsPaise).toBe(900000);
    expect(pnl.grossProfitPaise).toBe(180000);
    expect(pnl.operatingExpensesPaise).toBe(40000);
    expect(pnl.netProfitPaise).toBe(140000);

    const stock = await reportService.stock();
    expect(stock.totalCostValuationPaise).toBe(600000);
    expect(stock.totalSellingValuationPaise).toBe(720000);
  });
});
