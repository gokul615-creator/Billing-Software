import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { customerService } from '../electron/services/customer.service';
import { invoiceService } from '../electron/services/invoice.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { reportService } from '../electron/services/report.service';
import { supplierService } from '../electron/services/supplier.service';
import { buildCsvContent, escapeCsvCell } from '../shared/utils/csv';
import { getIstCalendarDate } from '../shared/utils/ist-date';
import { buildReportCsvPayload } from '../shared/utils/report-csv';

/** Strict RFC 4180 CSV parser to verify generated CSV files round-trip cleanly. */
function parseCsv(csvText: string): string[][] {
  const text = csvText.startsWith('\uFEFF') ? csvText.slice(1) : csvText;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function shiftDay(yyyyMmDd: string, delta: number): string {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function toPaise(decimalStr: string): number {
  expect(decimalStr).toMatch(/^-?\d+\.\d{2}$/);
  return Math.round(Number(decimalStr) * 100);
}

describe('GARUDA PACKS CSV exports: plain decimal amounts, DD/MM/YYYY dates, quoting, UTF-8 BOM & sum integrity', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-csv-'));
  const dbPath = path.join(tempDir, 'test.db');

  const todayIst = getIstCalendarDate();
  const yesterdayIst = shiftDay(todayIst, -1);

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, path.resolve(process.cwd(), 'prisma', 'migrations'));
    await ensureDefaultSeedData(prisma);

    const p1 = await productService.create({
      name: 'கேக் பாக்ஸ் 10", பிரவுன் (50 Pcs)',
      sku: 'GP-TAMIL-01',
      barcode: '',
      hsnCode: '4819',
      description: 'Tamil name with comma & quote',
      categoryId: null,
      unit: 'BUNDLE',
      purchasePricePaise: 90000,
      sellingPricePaise: 120000,
      retailPricePaise: 135000,
      wholesalePricePaise: 120000,
      retailGstMode: 'EXCLUSIVE',
      wholesaleGstMode: 'EXCLUSIVE',
      mrpPaise: null,
      gstBps: 500,
      stockMilli: 0,
      minStockMilli: 5000,
    });

    const p2 = await productService.create({
      name: '500ml Food Container (100 Pack)',
      sku: 'GP-CONT-02',
      barcode: '',
      hsnCode: '3923',
      description: '',
      categoryId: null,
      unit: 'PACK',
      purchasePricePaise: 40000,
      sellingPricePaise: 55000,
      retailPricePaise: 62000,
      wholesalePricePaise: 55000,
      retailGstMode: 'EXCLUSIVE',
      wholesaleGstMode: 'EXCLUSIVE',
      mrpPaise: null,
      gstBps: 1200,
      stockMilli: 0,
      minStockMilli: 5000,
    });

    const supp = await supplierService.create({
      name: 'Kovai Paper Mills',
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

    const tamilCust = await customerService.create({
      name: 'கருடா பேக்ஸ், "மதுரை" கிளை',
      contactPerson: '',
      phone: '9876543210',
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

    await purchaseService.save({
      supplierId: supp.id,
      supplierInvoiceNo: 'KPM-101',
      purchaseDate: `${yesterdayIst}T10:00:00+05:30`,
      dueDate: null,
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      items: [
        { productId: p1.id, qtyMilli: 200000, unitCostPaise: 90000, discountPaise: 0, gstBps: 500 },
        { productId: p2.id, qtyMilli: 200000, unitCostPaise: 40000, discountPaise: 0, gstBps: 1200 },
      ],
    });

    // Multi-lakh Day 1 Wholesale invoice (₹1,37,760.00)
    await invoiceService.save({
      customerId: tamilCust.id,
      invoiceDate: `${yesterdayIst}T14:30:00+05:30`,
      dueDate: null,
      finalize: true,
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        { productId: p1.id, qtyMilli: 80000, unitPricePaise: 120000, discountBps: 0, discountPaise: 0, gstBps: 500 },
        { productId: p2.id, qtyMilli: 60000, unitPricePaise: 55000, discountBps: 0, discountPaise: 0, gstBps: 1200 },
      ],
    });

    // Day 2 Retail invoice
    await invoiceService.save({
      customerId: tamilCust.id,
      invoiceDate: `${todayIst}T11:15:00+05:30`,
      dueDate: null,
      finalize: true,
      priceType: 'RETAIL',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        { productId: p1.id, qtyMilli: 10000, unitPricePaise: 135000, discountBps: 0, discountPaise: 0, gstBps: 500 },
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

  it('quotes commas/quotes properly and prepends UTF-8 BOM for Excel', () => {
    expect(escapeCsvCell('123456.00')).toBe('123456.00');
    expect(escapeCsvCell('₹')).toBe('₹');
    expect(escapeCsvCell('கருடா பேக்ஸ், "மதுரை"')).toBe('"கருடா பேக்ஸ், ""மதுரை"""');

    const raw = buildCsvContent(
      ['Customer', 'Amount'],
      [['கருடா பேக்ஸ், "மதுரை" கிளை', '123456.00']],
    );
    const outPath = path.join(tempDir, 'quoting-check.csv');
    fs.writeFileSync(outPath, raw, 'utf8');

    const buf = fs.readFileSync(outPath);
    expect([buf[0], buf[1], buf[2]]).toEqual([0xef, 0xbb, 0xbf]);

    const parsed = parseCsv(buf.toString('utf8'));
    expect(parsed).toEqual([
      ['Customer', 'Amount'],
      ['கருடா பேக்ஸ், "மதுரை" கிளை', '123456.00'],
    ]);
  });

  it('writes plain 2-decimal Excel-summable amounts, DD/MM/YYYY dates, and Tamil text across report CSVs', async () => {
    const [salesReport, purchaseReport, gstReport, stockReport, allCustomers] = await Promise.all([
      reportService.sales({ fromDate: yesterdayIst, toDate: todayIst, groupBy: 'DAY' }),
      reportService.purchases({ fromDate: yesterdayIst, toDate: todayIst }),
      reportService.gst({ fromDate: yesterdayIst, toDate: todayIst }),
      reportService.stock(),
      customerService.list(),
    ]);

    // 1. Daily Sales CSV -> write file, open it, check amounts have NO ₹ / commas and column sums match
    const salesCsvPayload = buildReportCsvPayload({ tab: 'dailySales', salesReport });
    const salesCsvFile = path.join(tempDir, 'daily-sales.csv');
    fs.writeFileSync(salesCsvFile, buildCsvContent(salesCsvPayload.headers, salesCsvPayload.rows), 'utf8');

    const salesRawBuf = fs.readFileSync(salesCsvFile);
    expect([salesRawBuf[0], salesRawBuf[1], salesRawBuf[2]]).toEqual([0xef, 0xbb, 0xbf]);

    const salesRows = parseCsv(salesRawBuf.toString('utf8')).slice(1);
    expect(salesRows).toHaveLength(2);
    expect(salesRows.some((r) => r[3] === '137760.00')).toBe(true); // > ₹1 lakh plain number!

    let retailSum = 0;
    let wholesaleSum = 0;
    let taxableSum = 0;
    let gstSum = 0;
    let totalSum = 0;
    for (const r of salesRows) {
      expect(r[0]).toMatch(/^\d{2}\/\d{2}\/\d{4}$/); // DD/MM/YYYY
      expect(r.slice(2).join('|')).not.toContain('₹');
      expect(r.slice(2).join('|')).not.toContain(',');
      retailSum += toPaise(r[2]);
      wholesaleSum += toPaise(r[3]);
      taxableSum += toPaise(r[4]);
      gstSum += toPaise(r[5]);
      totalSum += toPaise(r[6]);
    }
    expect(retailSum).toBe(salesReport.priceTypeSplit.retail.grandTotalPaise);
    expect(wholesaleSum).toBe(salesReport.priceTypeSplit.wholesale.grandTotalPaise);
    expect(taxableSum).toBe(salesReport.summary.taxablePaise);
    expect(gstSum).toBe(salesReport.summary.totalTaxPaise);
    expect(totalSum).toBe(salesReport.summary.grandTotalPaise);
    expect(retailSum + wholesaleSum).toBe(totalSum);

    // 2. Purchases CSV -> check DD/MM/YYYY and numeric sums
    const purchaseCsvPayload = buildReportCsvPayload({ tab: 'purchases', purchaseReport });
    const purchaseFile = path.join(tempDir, 'purchases.csv');
    fs.writeFileSync(purchaseFile, buildCsvContent(purchaseCsvPayload.headers, purchaseCsvPayload.rows), 'utf8');
    const purchaseRows = parseCsv(fs.readFileSync(purchaseFile, 'utf8')).slice(1);
    expect(purchaseRows[0][1]).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    const purchaseTotalSum = purchaseRows.reduce((s, r) => s + toPaise(r[4]), 0);
    expect(purchaseTotalSum).toBe(purchaseReport.summary.grandTotalPaise);

    // 3. Customer Outstanding CSV -> verify Tamil text with commas & quotes + plain numeric sum
    const outstandingCustomers = allCustomers.filter((c) => c.outstandingPaise > 0);
    const custPayload = buildReportCsvPayload({
      tab: 'customerOutstanding',
      customers: outstandingCustomers,
    });
    const custFile = path.join(tempDir, 'customer-outstanding.csv');
    fs.writeFileSync(custFile, buildCsvContent(custPayload.headers, custPayload.rows), 'utf8');
    const custRows = parseCsv(fs.readFileSync(custFile, 'utf8')).slice(1);
    expect(custRows[0][0]).toBe('கருடா பேக்ஸ், "மதுரை" கிளை');
    expect(toPaise(custRows[0][2])).toBe(salesReport.summary.grandTotalPaise);

    // 4. GST Summary CSV -> verify rate rows add up to outwardSupplies
    const gstPayload = buildReportCsvPayload({ tab: 'gst', gstReport });
    const gstFile = path.join(tempDir, 'gst.csv');
    fs.writeFileSync(gstFile, buildCsvContent(gstPayload.headers, gstPayload.rows), 'utf8');
    const gstRows = parseCsv(fs.readFileSync(gstFile, 'utf8')).slice(1);
    const gstTaxableSum = gstRows.reduce((s, r) => s + toPaise(r[1]), 0);
    const gstTaxSum = gstRows.reduce((s, r) => s + toPaise(r[5]), 0);
    expect(gstTaxableSum).toBe(gstReport.outwardSupplies.taxablePaise);
    expect(gstTaxSum).toBe(gstReport.outwardSupplies.totalTaxPaise);

    // 5. Stock CSV -> verify Tamil product name with quote/comma survives round-trip
    const stockPayload = buildReportCsvPayload({ tab: 'currentStock', stockReport });
    const stockFile = path.join(tempDir, 'stock.csv');
    fs.writeFileSync(stockFile, buildCsvContent(stockPayload.headers, stockPayload.rows), 'utf8');
    const stockRows = parseCsv(fs.readFileSync(stockFile, 'utf8')).slice(1);
    expect(stockRows.some((r) => r[1] === 'கேக் பாக்ஸ் 10", பிரவுன் (50 Pcs)')).toBe(true);
  });

  it('neutralizes CSV formula injection strings while preserving plain numeric negative amounts', () => {
    expect(escapeCsvCell("=cmd|'/C calc'!A0")).toBe("'=cmd|'/C calc'!A0");
    expect(escapeCsvCell('+SUM(1,2)')).toBe('"\'+SUM(1,2)"');
    expect(escapeCsvCell('@HYPERLINK("http://x")')).toBe('"\'@HYPERLINK(""http://x"")"');
    expect(escapeCsvCell('-cmd')).toBe("'-cmd");
    expect(escapeCsvCell(-123.45)).toBe('-123.45');
    expect(escapeCsvCell('-123.45')).toBe('-123.45');
  });
});
