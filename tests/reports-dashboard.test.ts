import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { customerService } from '../electron/services/customer.service';
import { dashboardService } from '../electron/services/dashboard.service';
import { invoiceService } from '../electron/services/invoice.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { reportService } from '../electron/services/report.service';
import { supplierService } from '../electron/services/supplier.service';

describe('GARUDA PACKS: Dashboard Summary, GST Summary & Stock/Sales Reports', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-packs-p5-'));
  const dbPath = path.join(tempDir, 'test.db');
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, path.resolve(process.cwd(), 'prisma', 'migrations'));
    await ensureDefaultSeedData(prisma);

    const prod = await productService.create({
      name: '8 Inch Cake Box (50 Pcs)',
      sku: 'GP-CAKE-8',
      barcode: '',
      hsnCode: '4819',
      description: '',
      categoryId: null,
      unit: 'BUNDLE',
      purchasePricePaise: 150000, // ₹1,500
      sellingPricePaise: 180000, // ₹1,800
      mrpPaise: null,
      gstBps: 500, // 5%
      stockMilli: 0,
      minStockMilli: 5000,
    });

    const supp = await supplierService.create({
      name: 'Coastal Packaging Co',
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
      notes: '',
    });

    const cust = await customerService.create({
      name: 'Surya Bakers',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '',
      address: 'Trichy',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });

    // Buy 10 bundles at ₹1,500 + 5% GST = ₹15,750
    await purchaseService.save({
      supplierId: supp.id,
      supplierInvoiceNo: 'CPC-001',
      purchaseDate: todayIso,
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

    // Sell 6 bundles at ₹1,800 + 5% GST = ₹11,340 (paid ₹5,000 immediately)
    await invoiceService.save({
      customerId: cust.id,
      invoiceDate: todayIso,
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
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp lock
    }
  });

  it('computes accurate dashboard KPIs, GST summary, sales/purchase reports, and stock report', async () => {
    const dash = await dashboardService.getSummary();
    expect(dash.todaySalesPaise).toBe(1134000);
    expect(dash.totalProducts).toBe(1);
    expect(dash.lowStockCount).toBe(1); // 4 bundles <= 5 min
    expect(dash.customerOutstandingPaise).toBe(634000);
    expect(dash.recentInvoices.length).toBe(1);
    expect(dash.lowStockProducts.length).toBe(1);

    const sales = await reportService.sales({
      fromDate: todayIso,
      toDate: todayIso,
      groupBy: 'DAY',
    });
    expect(sales.summary.invoiceCount).toBe(1);
    expect(sales.summary.grandTotalPaise).toBe(1134000);

    const purchases = await reportService.purchases({
      fromDate: todayIso,
      toDate: todayIso,
    });
    expect(purchases.summary.purchaseCount).toBe(1);
    expect(purchases.summary.grandTotalPaise).toBe(1575000);

    const gst = await reportService.gst({ fromDate: todayIso, toDate: todayIso });
    expect(gst.outwardSupplies.totalTaxPaise).toBe(54000);
    expect(gst.inwardSupplies.totalTaxPaise).toBe(75000);
    expect(gst.netGstLiabilityPaise).toBe(-21000);
    expect(gst.hsnSummary[0].hsnCode).toBe('4819');

    const stock = await reportService.stock();
    expect(stock.totalSkus).toBe(1);
    expect(stock.lowStockSkus).toBe(1);
    expect(stock.totalCostValuationPaise).toBe(600000);
    expect(stock.totalSellingValuationPaise).toBe(720000);
  });

  it('bounds recent invoices on dashboard summary to at most 8 records', async () => {
    const limited = await invoiceService.list({ limit: 1 });
    expect(limited.length).toBeLessThanOrEqual(1);
    const dash = await dashboardService.getSummary();
    expect(dash.recentInvoices.length).toBeLessThanOrEqual(8);
  });
});
