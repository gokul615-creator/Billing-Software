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
import { paymentService } from '../electron/services/payment.service';
import { buildGstInvoiceHtml } from '../electron/services/pdf.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { reportService } from '../electron/services/report.service';
import { settingsService } from '../electron/services/settings.service';
import { supplierService } from '../electron/services/supplier.service';
import { formatINR } from '../shared/utils/currency';
import { formatDocumentNumber, getIndianFinancialYear } from '../shared/utils/gst';
import {
  formatIstPeriodKey,
  getIstCalendarDate,
  getIstDayEnd,
  getIstDayStart,
} from '../shared/utils/ist-date';

function shiftCalendarDay(yyyyMmDd: string, deltaDays: number): string {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

describe('IST (Asia/Kolkata) calendar day boundaries & Indian currency formatting', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-packs-ist-'));
  const dbPath = path.join(tempDir, 'test.db');

  const todayIst = getIstCalendarDate();
  const yesterdayIst = shiftCalendarDay(todayIst, -1);
  const tomorrowIst = shiftCalendarDay(todayIst, 1);

  let productId = 0;
  let customerId = 0;
  let today0030TotalPaise = 0;
  let today2330TotalPaise = 0;
  let today2330InvoiceId = 0;

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, path.resolve(process.cwd(), 'prisma', 'migrations'));
    await ensureDefaultSeedData(prisma);

    const prod = await productService.create({
      name: '10 Inch Areca Plate (100 Pack)',
      sku: 'GP-IST-ARECA-10',
      barcode: '',
      hsnCode: '4823',
      description: '',
      categoryId: null,
      unit: 'PACK',
      purchasePricePaise: 50000,
      sellingPricePaise: 100000,
      retailPricePaise: 110000,
      wholesalePricePaise: 100000,
      retailGstMode: 'EXCLUSIVE',
      wholesaleGstMode: 'EXCLUSIVE',
      mrpPaise: null,
      gstBps: 500,
      stockMilli: 0,
      minStockMilli: 5000,
    });
    productId = prod.id;

    const supp = await supplierService.create({
      name: 'IST Wholesale Traders',
      contactPerson: '',
      phone: '',
      email: '',
      gstin: '',
      address: 'Erode',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      notes: '',
    });

    const cust = await customerService.create({
      name: 'IST Test Supermart',
      contactPerson: '',
      phone: '9876500111',
      email: '',
      gstin: '',
      address: 'Madurai',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      defaultPriceType: 'WHOLESALE',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    customerId = cust.id;

    await purchaseService.save({
      supplierId: supp.id,
      supplierInvoiceNo: 'IST-PUR-1',
      purchaseDate: `${yesterdayIst}T09:00:00+05:30`,
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      items: [
        {
          productId,
          qtyMilli: 500000,
          unitCostPaise: 50000,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });

    // 1) Yesterday 23:30 IST (= Yesterday 18:00 UTC) -> Must belong to yesterdayIst only
    await invoiceService.save({
      customerId,
      invoiceDate: `${yesterdayIst}T23:30:00+05:30`,
      dueDate: null,
      finalize: true,
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 1000, // ₹1,000 + 5% = ₹1,050
          unitPricePaise: 100000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });

    // 2) Today 00:30 IST (= Yesterday 19:00 UTC!) -> MUST belong to todayIst
    const earlyToday = await invoiceService.save({
      customerId,
      invoiceDate: `${todayIst}T00:30:00+05:30`,
      dueDate: null,
      finalize: true,
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 2000, // ₹2,000 + 5% = ₹2,100
          unitPricePaise: 100000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    today0030TotalPaise = earlyToday.grandTotalPaise;

    // 3) Today 23:30 IST (= Today 18:00 UTC) -> MUST belong to todayIst (₹1,23,456.00 scale check)
    const lateToday = await invoiceService.save({
      customerId,
      invoiceDate: `${todayIst}T23:30:00+05:30`,
      dueDate: null,
      finalize: true,
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 117577, // 117.577 * ₹1,000 = ₹1,17,577.14 -> ₹1,23,456.00-range with GST
          unitPricePaise: 100000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    today2330TotalPaise = lateToday.grandTotalPaise;
    today2330InvoiceId = lateToday.id;

    // 4) Tomorrow 00:30 IST (= Today 19:00 UTC!) -> Must belong to tomorrowIst only
    await invoiceService.save({
      customerId,
      invoiceDate: `${tomorrowIst}T00:30:00+05:30`,
      dueDate: null,
      finalize: true,
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 4000, // ₹4,000 + 5% = ₹4,200
          unitPricePaise: 100000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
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

  it('computes exact IST day start/end boundaries and period keys around midnight', () => {
    const start = getIstDayStart('2026-12-20');
    const end = getIstDayEnd('2026-12-20');
    expect(start.toISOString()).toBe('2026-12-19T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-12-20T18:29:59.999Z');

    // 00:30 IST on Dec 20 is 2026-12-19T19:00:00.000Z -> must map to 2026-12-20 in IST
    expect(formatIstPeriodKey('2026-12-19T19:00:00.000Z', 'DAY')).toBe('2026-12-20');
    // 23:30 IST on Dec 20 is 2026-12-20T18:00:00.000Z -> must map to 2026-12-20 in IST
    expect(formatIstPeriodKey('2026-12-20T18:00:00.000Z', 'DAY')).toBe('2026-12-20');
    // 00:30 IST on Dec 21 is 2026-12-20T19:00:00.000Z -> must map to 2026-12-21 in IST
    expect(formatIstPeriodKey('2026-12-20T19:00:00.000Z', 'DAY')).toBe('2026-12-21');
  });

  it('includes 00:30 IST and 23:30 IST sales in Dashboard Today Sales and excludes adjacent IST days', async () => {
    const dash = await dashboardService.getSummary();
    expect(dash.todaySalesPaise).toBe(today0030TotalPaise + today2330TotalPaise);
  });

  it('filters and groups Reports using the same Asia/Kolkata calendar day boundaries', async () => {
    const dayInvoices = await invoiceService.list({
      status: 'FINALIZED',
      fromDate: todayIst,
      toDate: todayIst,
    });
    expect(dayInvoices).toHaveLength(2);

    const todayReport = await reportService.sales({
      fromDate: todayIst,
      toDate: todayIst,
      groupBy: 'DAY',
    });
    expect(todayReport.summary.invoiceCount).toBe(2);
    expect(todayReport.summary.grandTotalPaise).toBe(today0030TotalPaise + today2330TotalPaise);
    expect(todayReport.periodBreakdown).toHaveLength(1);
    expect(todayReport.periodBreakdown[0].period).toBe(todayIst);

    const spanReport = await reportService.sales({
      fromDate: yesterdayIst,
      toDate: tomorrowIst,
      groupBy: 'DAY',
    });
    expect(spanReport.summary.invoiceCount).toBe(4);
    const byPeriod = new Map(spanReport.periodBreakdown.map((r) => [r.period, r]));
    expect(byPeriod.get(yesterdayIst)?.invoiceCount).toBe(1);
    expect(byPeriod.get(todayIst)?.invoiceCount).toBe(2);
    expect(byPeriod.get(tomorrowIst)?.invoiceCount).toBe(1);

    const gstToday = await reportService.gst({
      fromDate: todayIst,
      toDate: todayIst,
    });
    expect(gstToday.outwardSupplies.totalTaxPaise).toBe(todayReport.summary.totalTaxPaise);
  });

  it('formats multi-lakh Indian digit grouping in formatINR and A4 Invoice PDF HTML', async () => {
    expect(formatINR(12345600)).toBe('₹1,23,456.00');
    expect(formatINR(-12345600)).toBe('-₹1,23,456.00');

    const [invoice, settings] = await Promise.all([
      invoiceService.getById(today2330InvoiceId),
      settingsService.get(),
    ]);
    const html = buildGstInvoiceHtml(invoice, settings);

    expect(html).toContain('GARUDA PACKS');
    expect(html).toContain('TAX INVOICE');
    expect(html).toContain('Price List:');
    expect(html).toContain('Wholesale');
    expect(html).toContain('table.items-table thead { display: table-header-group; }');
    expect(html).toContain(formatINR(invoice.grandTotalPaise));
  });

  it('computes Indian financial year using IST calendar date even across April 1 UTC boundary', () => {
    // 2026-03-31 23:55:00 IST (= 18:25:00 UTC) -> still FY 2025-26
    const beforeRollover = new Date('2026-03-31T18:25:00.000Z');
    // 2026-04-01 00:05:00 IST (= 2026-03-31T18:35:00 UTC) -> rolls over to FY 2026-27
    const afterRollover = new Date('2026-03-31T18:35:00.000Z');

    expect(getIndianFinancialYear(beforeRollover, 4)).toBe('2025-26');
    expect(getIndianFinancialYear(afterRollover, 4)).toBe('2026-27');
    expect(formatDocumentNumber('INV', 1, beforeRollover, 4)).toBe('INV/2025-26/0001');
    expect(formatDocumentNumber('INV', 1, afterRollover, 4)).toBe('INV/2026-27/0001');
  });

  it('filters payment history using IST day boundaries rather than UTC midnight', async () => {
    await paymentService.create({
      partyType: 'CUSTOMER',
      customerId,
      paymentDate: `${todayIst}T01:00:00+05:30`,
      amountPaise: 5000,
      paymentMode: 'UPI',
      referenceNo: 'IST-BOUNDARY-PAY',
      notes: '',
      allocations: [],
    });

    const todayPayments = await paymentService.list({
      fromDate: todayIst,
      toDate: todayIst,
    });
    expect(todayPayments.some((p) => p.referenceNo === 'IST-BOUNDARY-PAY')).toBe(true);

    const yesterdayPayments = await paymentService.list({
      fromDate: yesterdayIst,
      toDate: yesterdayIst,
    });
    expect(yesterdayPayments.some((p) => p.referenceNo === 'IST-BOUNDARY-PAY')).toBe(false);
  });
});
