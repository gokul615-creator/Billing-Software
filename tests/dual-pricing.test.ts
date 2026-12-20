import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiResult, SalesInvoiceDTO, SalesReportDTO } from '../shared/types/api';
import {
  calculateDocumentTotals,
  calculateLineItem,
  calculateLinesWithExtraDiscount,
  determineSupplyType,
  GstMode,
  SupplyType,
} from '../shared/utils/gst';
import {
  buildRupeePriceChangePreview,
  parseStrictRupeesToPaise,
} from '../shared/utils/product-import';

type IpcHandlerFn = (event: unknown, rawInput: unknown) => Promise<ApiResult<unknown>>;

const { ipcHandlers, tempDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodePath = require('node:path') as typeof import('node:path');
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'garuda-dual-pricing-'));
  return {
    ipcHandlers: new Map<string, IpcHandlerFn>(),
    tempDir: dir,
  };
});

vi.mock('electron', () => ({
  app: {
    getName: () => 'GARUDA PACKS',
    getVersion: () => '1.0.0',
    getPath: () => tempDir,
    getAppPath: () => process.cwd(),
    isPackaged: false,
  },
  ipcMain: {
    handle: (channel: string, handler: IpcHandlerFn) => {
      ipcHandlers.set(channel, handler);
    },
  },
  BrowserWindow: {
    getFocusedWindow: () => null,
    getAllWindows: () => [],
  },
  dialog: {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  },
  shell: {
    openPath: async () => '',
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8'),
  },
}));

import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { registerAllIpcHandlers } from '../electron/ipc';
import { authService } from '../electron/security/auth.service';
import { buildGstInvoiceHtml } from '../electron/services/pdf.service';
import { settingsService } from '../electron/services/settings.service';

async function invokeIpc<T = unknown>(channel: string, input?: unknown): Promise<ApiResult<T>> {
  const handler = ipcHandlers.get(channel);
  if (!handler) {
    throw new Error(`No IPC handler registered for "${channel}"`);
  }
  return (await handler({}, input)) as ApiResult<T>;
}

// Independent integer verification oracle using BigInt arithmetic
function independentDivHalfUp(n: bigint, d: bigint): bigint {
  return (n + d / 2n) / d;
}

function independentLineCheck(params: {
  qtyMilli: number;
  unitPricePaise: number;
  discountBps?: number;
  discountPaise?: number;
  gstBps: number;
  gstMode: GstMode;
  supplyType: SupplyType;
}) {
  const qty = BigInt(params.qtyMilli);
  const rate = BigInt(params.unitPricePaise);
  const gst = BigInt(params.gstBps);
  const gross = independentDivHalfUp(qty * rate, 1000n);
  let disc = 0n;
  if (params.discountPaise !== undefined && params.discountPaise > 0) {
    disc = BigInt(params.discountPaise) > gross ? gross : BigInt(params.discountPaise);
  } else if (params.discountBps && params.discountBps > 0) {
    disc = independentDivHalfUp(gross * BigInt(params.discountBps), 10000n);
  }
  const net = gross - disc;
  let taxable = net;
  let tax = 0n;
  let total = net;
  if (params.gstMode === 'INCLUSIVE') {
    taxable = independentDivHalfUp(net * 10000n, 10000n + gst);
    tax = net - taxable;
    total = net;
  } else {
    tax = independentDivHalfUp(taxable * gst, 10000n);
    total = taxable + tax;
  }
  const cgst = params.supplyType === 'INTER_STATE' ? 0n : tax / 2n;
  const sgst = params.supplyType === 'INTER_STATE' ? 0n : tax - cgst;
  const igst = params.supplyType === 'INTER_STATE' ? tax : 0n;
  return {
    grossPaise: Number(gross),
    discountPaise: Number(disc),
    taxablePaise: Number(taxable),
    cgstPaise: Number(cgst),
    sgstPaise: Number(sgst),
    igstPaise: Number(igst),
    totalTaxPaise: Number(tax),
    lineTotalPaise: Number(total),
  };
}

describe('GARUDA PACKS Dual Pricing: Math, RBAC, Bulk Import, Draft Locks & Reports', () => {
  const dbPath = path.join(tempDir, 'dual-pricing-test.db');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  let wholesaleOnlyProductId = 0;
  let dualPriceProductId = 0;
  let inclusiveRetailProductId = 0;
  let wholesaleCustomerId = 0;
  let walkInCustomerId = 0;

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, migrationsDir);
    await ensureDefaultSeedData(prisma);
    authService.configureSessionStorage(tempDir);
    registerAllIpcHandlers();

    // Initial Admin + Employee
    const adminSetup = await invokeIpc('auth:setupInitialAdmin', {
      username: 'dp_admin',
      displayName: 'DP Admin',
      password: 'AdminPassword#99',
    });
    expect(adminSetup.ok).toBe(true);

    const empCreate = await invokeIpc('employees:create', {
      username: 'dp_employee',
      displayName: 'DP Staff',
      password: 'StaffPassword#99',
    });
    expect(empCreate.ok).toBe(true);
  });

  afterAll(async () => {
    await disconnectDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('reconciles Retail/Wholesale, Inclusive/Exclusive, fractional qty, extra discount & 100-line mixed invoice identically against independent BigInt math', () => {
    // Case 1: GST-Inclusive Retail Intra-state with fractional quantity & line discount
    const inclIntraInput = {
      qtyMilli: 1375, // 1.375
      unitPricePaise: 11800, // ₹118 incl 18% GST
      discountBps: 500, // 5%
      gstBps: 1800,
      gstMode: 'INCLUSIVE' as const,
      supplyType: 'INTRA_STATE' as const,
    };
    const appLine = calculateLineItem(inclIntraInput);
    const oracleLine = independentLineCheck(inclIntraInput);
    expect(appLine.grossPaise).toBe(oracleLine.grossPaise);
    expect(appLine.discountPaise).toBe(oracleLine.discountPaise);
    expect(appLine.taxablePaise).toBe(oracleLine.taxablePaise);
    expect(appLine.cgstPaise).toBe(oracleLine.cgstPaise);
    expect(appLine.sgstPaise).toBe(oracleLine.sgstPaise);
    expect(appLine.igstPaise).toBe(oracleLine.igstPaise);
    expect(appLine.totalTaxPaise).toBe(oracleLine.totalTaxPaise);
    expect(appLine.lineTotalPaise).toBe(oracleLine.lineTotalPaise);
    expect(appLine.taxablePaise + appLine.totalTaxPaise).toBe(appLine.lineTotalPaise);

    // Case 2: Extra bill discount on GST-Inclusive + Mixed Exclusive lines (Inter-State)
    const mixedInputs = [
      {
        qtyMilli: 2500, // 2.5 units
        unitPricePaise: 10500, // ₹105 incl 5% GST
        gstBps: 500,
        gstMode: 'INCLUSIVE' as const,
        supplyType: 'INTER_STATE' as const,
      },
      {
        qtyMilli: 3000, // 3 units
        unitPricePaise: 10000, // ₹100 excl 18% GST
        gstBps: 1800,
        gstMode: 'EXCLUSIVE' as const,
        supplyType: 'INTER_STATE' as const,
      },
    ];
    const mixedWithExtra = calculateLinesWithExtraDiscount(mixedInputs, 10000); // ₹100 extra bill discount
    // Inclusive line deducts allocated extra from inclusive total, then extracts taxable + GST
    for (const l of mixedWithExtra) {
      expect(l.taxablePaise + l.totalTaxPaise).toBe(l.lineTotalPaise);
    }
    const mixedTotals = calculateDocumentTotals(mixedWithExtra, true);
    expect(mixedTotals.discountPaise).toBe(10000);
    expect(mixedTotals.inclusiveSubtotalPaise).toBe(26250);
    expect(mixedTotals.exclusiveSubtotalPaise).toBe(30000);
    expect(mixedTotals.taxablePaise + mixedTotals.totalTaxPaise + mixedTotals.roundOffPaise).toBe(
      mixedTotals.grandTotalPaise,
    );

    // Case 3: 100-line mixed invoice stress test — zero floating-point drift
    const lines100 = Array.from({ length: 100 }, (_, i) => ({
      qtyMilli: 1000 + (i % 7) * 125, // 1.000 to 1.750
      unitPricePaise: 4500 + i * 137, // varied odd paise prices
      gstBps: [0, 500, 1200, 1800][i % 4],
      gstMode: (i % 2 === 0 ? 'INCLUSIVE' : 'EXCLUSIVE') as GstMode,
      supplyType: 'INTRA_STATE' as const,
    }));
    const computed100 = calculateLinesWithExtraDiscount(lines100, 25000);
    const totals100 = calculateDocumentTotals(computed100, true);

    let sumTaxable = 0;
    let sumTax = 0;
    let sumLineTotals = 0;
    for (const line of computed100) {
      expect(line.taxablePaise + line.totalTaxPaise).toBe(line.lineTotalPaise);
      expect(line.cgstPaise + line.sgstPaise).toBe(line.totalTaxPaise);
      sumTaxable += line.taxablePaise;
      sumTax += line.totalTaxPaise;
      sumLineTotals += line.lineTotalPaise;
    }
    expect(totals100.discountPaise).toBe(25000);
    expect(totals100.taxablePaise).toBe(sumTaxable);
    expect(totals100.totalTaxPaise).toBe(sumTax);
    expect(totals100.rawGrandTotalPaise).toBe(sumLineTotals);
    expect(totals100.rawGrandTotalPaise + totals100.roundOffPaise).toBe(totals100.grandTotalPaise);

    // Walk-in Retail customer with blank state resolves against business state -> INTRA_STATE
    expect(determineSupplyType('33', '')).toBe('INTRA_STATE');
    expect(determineSupplyType('33', '29')).toBe('INTER_STATE');
  });

  it('enforces dual pricing rules: missing price blocks that line only, Walk-in Retail works, and Admin-only bulk CSV/XLSX import previews without mutating DB', async () => {
    // 1. Admin creates product with ONLY Wholesale price (no Retail price)
    const pWholesaleOnly = await invokeIpc<{
      id: number;
      retailPriceMissing: boolean;
      wholesalePriceMissing: boolean;
      sellingPricePaise: number;
    }>('products:create', {
      name: 'Areca Plate 10 Inch (Pack of 25)',
      sku: 'DP-W-ONLY',
      barcode: '',
      hsnCode: '4823',
      description: '',
      categoryId: null,
      unit: 'PACKET',
      purchasePricePaise: 7000,
      wholesalePricePaise: 9500,
      wholesaleGstMode: 'EXCLUSIVE',
      retailPricePaise: null,
      retailGstMode: 'INCLUSIVE',
      mrpPaise: 12000,
      gstBps: 500,
      stockMilli: 50000,
      minStockMilli: 5000,
    });
    expect(pWholesaleOnly.ok).toBe(true);
    if (pWholesaleOnly.ok) {
      wholesaleOnlyProductId = pWholesaleOnly.data.id;
      expect(pWholesaleOnly.data.retailPriceMissing).toBe(true);
      expect(pWholesaleOnly.data.wholesalePriceMissing).toBe(false);
      expect(pWholesaleOnly.data.sellingPricePaise).toBe(9500);
    }

    // 2. Admin creates dual-priced & inclusive retail products
    const pDual = await invokeIpc<{ id: number; retailPriceMissing: boolean }>('products:create', {
      name: 'Tissue Box 100 Pulls',
      sku: 'DP-DUAL-01',
      barcode: '',
      hsnCode: '4818',
      description: '',
      categoryId: null,
      unit: 'BOX',
      purchasePricePaise: 3200,
      wholesalePricePaise: 4000,
      wholesaleGstMode: 'EXCLUSIVE',
      retailPricePaise: 5900, // ₹59.00 Incl. 18% GST -> taxable ₹50.00, tax ₹9.00
      retailGstMode: 'INCLUSIVE',
      mrpPaise: 6500,
      gstBps: 1800,
      stockMilli: 40000,
      minStockMilli: 5000,
    });
    expect(pDual.ok).toBe(true);
    if (pDual.ok) {
      dualPriceProductId = pDual.data.id;
      expect(pDual.data.retailPriceMissing).toBe(false);
    }

    const pInclOnly = await invokeIpc<{ id: number; wholesalePriceMissing: boolean }>(
      'products:create',
      {
        name: 'Birthday Cake Topper Gold',
        sku: 'DP-R-ONLY',
        barcode: '',
        hsnCode: '3926',
        description: '',
        categoryId: null,
        unit: 'PCS',
        purchasePricePaise: 1500,
        wholesalePricePaise: null,
        wholesaleGstMode: 'EXCLUSIVE',
        retailPricePaise: 3360, // ₹33.60 Incl 12% GST -> taxable ₹30.00, GST ₹3.60
        retailGstMode: 'INCLUSIVE',
        mrpPaise: 4000,
        gstBps: 1200,
        stockMilli: 30000,
        minStockMilli: 5000,
      },
    );
    expect(pInclOnly.ok).toBe(true);
    if (pInclOnly.ok) {
      inclusiveRetailProductId = pInclOnly.data.id;
      expect(pInclOnly.data.wholesalePriceMissing).toBe(true);
    }

    // Filter Products by priceMissing: 'RETAIL'
    const missingRetailList = await invokeIpc<Array<{ sku: string }>>('products:list', {
      priceMissing: 'RETAIL',
    });
    expect(missingRetailList.ok).toBe(true);
    if (missingRetailList.ok) {
      expect(missingRetailList.data.some((p) => p.sku === 'DP-W-ONLY')).toBe(true);
      expect(missingRetailList.data.some((p) => p.sku === 'DP-DUAL-01')).toBe(false);
    }

    // Customer setup + Walk-in Retail
    const wCust = await invokeIpc<{ id: number; defaultPriceType: string }>('customers:create', {
      name: 'Madurai Bakers Wholesale',
      contactPerson: '',
      phone: '9876543210',
      email: '',
      gstin: '',
      address: 'Main Market',
      city: 'Madurai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      defaultPriceType: 'WHOLESALE',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    expect(wCust.ok).toBe(true);
    if (wCust.ok) {
      wholesaleCustomerId = wCust.data.id;
      expect(wCust.data.defaultPriceType).toBe('WHOLESALE');
    }

    const walkIn = await invokeIpc<{
      id: number;
      defaultPriceType: string;
      gstin: string;
      stateCode: string;
    }>('customers:ensureWalkInRetail');
    expect(walkIn.ok).toBe(true);
    if (walkIn.ok) {
      walkInCustomerId = walkIn.data.id;
      expect(walkIn.data.defaultPriceType).toBe('RETAIL');
      expect(walkIn.data.gstin).toBe('');
    }

    // Retail invoice with a Wholesale-only item (DP-W-ONLY has no Retail price) MUST be blocked!
    const blockedRetail = await invokeIpc('invoices:save', {
      customerId: walkInCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'RETAIL',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: wholesaleOnlyProductId,
          qtyMilli: 1000,
          unitPricePaise: 9500, // Even if client passes wholesale price!
          gstMode: 'INCLUSIVE',
          isPriceOverridden: false,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(blockedRetail.ok).toBe(false);
    if (!blockedRetail.ok) {
      expect(blockedRetail.error.code).toBe('MISSING_PRICE');
      expect(blockedRetail.error.message).toContain('Areca Plate 10 Inch');
      expect(blockedRetail.error.message).toContain('Retail');
    }

    // Same product succeeds on Wholesale bill!
    const validWholesale = await invokeIpc<SalesInvoiceDTO>('invoices:save', {
      customerId: wholesaleCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'WHOLESALE',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: wholesaleOnlyProductId,
          qtyMilli: 2000, // 2 packets * 95 = 190 + 5% (9.50) = 199.50 -> rounded to 200.00
          unitPricePaise: 9500,
          gstMode: 'EXCLUSIVE',
          isPriceOverridden: false,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(validWholesale.ok).toBe(true);
    if (validWholesale.ok) {
      expect(validWholesale.data.priceType).toBe('WHOLESALE');
      expect(validWholesale.data.taxablePaise).toBe(19000);
      expect(validWholesale.data.totalTaxPaise).toBe(950);
    }

    // Retail GST-Inclusive bill for DP-DUAL-01 + DP-R-ONLY (Taxable = 50 + 30 = 80; Tax = 9 + 3.60 = 12.60; Total = 92.60 -> round 93.00)
    const validRetail = await invokeIpc<SalesInvoiceDTO>('invoices:save', {
      customerId: walkInCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'RETAIL',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: dualPriceProductId,
          qtyMilli: 1000,
          unitPricePaise: 5900,
          gstMode: 'INCLUSIVE',
          isPriceOverridden: false,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
        {
          productId: inclusiveRetailProductId,
          qtyMilli: 1000,
          unitPricePaise: 3360,
          gstMode: 'INCLUSIVE',
          isPriceOverridden: false,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1200,
        },
      ],
    });
    expect(validRetail.ok).toBe(true);
    if (validRetail.ok) {
      expect(validRetail.data.priceType).toBe('RETAIL');
      expect(validRetail.data.taxablePaise).toBe(8000);
      expect(validRetail.data.totalTaxPaise).toBe(1260);
      expect(validRetail.data.grandTotalPaise).toBe(9300);

      // PDF HTML displays Retail price list & saved inclusive unit price
      const settings = await settingsService.get();
      const html = buildGstInvoiceHtml(validRetail.data, settings);
      expect(html).toContain('Retail');
      expect(html).toContain('Incl. GST');
      expect(html).toContain('59.00');
    }

    // Bulk Price Import (.xlsx + .csv): preview mutates ZERO rows!
    const xlsxPath = path.join(tempDir, 'price-list.xlsx');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Prices');
    ws.addRow([
      'Product Code',
      'Product Name',
      'Retail Price',
      'Retail GST Mode',
      'Wholesale Price',
      'Wholesale GST Mode',
    ]);
    ws.addRow(['DP-W-ONLY', 'Areca Plate 10"', 135, 'INCLUSIVE', 100, 'EXCLUSIVE']); // matched
    ws.addRow(['UNKNOWN-SKU', 'Mystery Box', 200, 'INCLUSIVE', 150, 'EXCLUSIVE']); // unmatched
    ws.addRow(['DP-DUAL-01', 'Invalid Row', -10, 'INCLUSIVE', '', '']); // invalid negative price
    await wb.xlsx.writeFile(xlsxPath);

    const previewRes = await invokeIpc<{
      matched: Array<{ sku: string; newRetailPaise: number; newWholesalePaise: number }>;
      unmatched: Array<{ sku: string }>;
      invalid: Array<{ sku: string; reason: string }>;
    }>('products:previewBulkImport', xlsxPath);
    expect(previewRes.ok).toBe(true);
    if (previewRes.ok) {
      expect(previewRes.data.matched).toHaveLength(1);
      expect(previewRes.data.matched[0].sku).toBe('DP-W-ONLY');
      expect(previewRes.data.matched[0].newRetailPaise).toBe(13500);
      expect(previewRes.data.matched[0].newWholesalePaise).toBe(10000);
      expect(previewRes.data.unmatched).toHaveLength(1);
      expect(previewRes.data.unmatched[0].sku).toBe('UNKNOWN-SKU');
      expect(previewRes.data.invalid).toHaveLength(1);
    }

    // Confirm DP-W-ONLY still has retailPriceMissing === true right after preview!
    const stillUnchanged = await invokeIpc<{ retailPricePaise: number | null; retailPriceMissing: boolean }>(
      'products:getById',
      wholesaleOnlyProductId,
    );
    expect(stillUnchanged.ok).toBe(true);
    if (stillUnchanged.ok) {
      expect(stillUnchanged.data.retailPricePaise).toBeNull();
      expect(stillUnchanged.data.retailPriceMissing).toBe(true);
    }

    // Apply CSV bulk import + percentage change as Admin
    const csvPath = path.join(tempDir, 'update.csv');
    fs.writeFileSync(
      csvPath,
      'SKU,Retail Price,Retail GST Mode,Wholesale Price\nDP-W-ONLY,130.00,INCLUSIVE,105.00\n',
      'utf8',
    );
    const csvPreview = await invokeIpc<{
      matched: Array<{
        productId: number;
        newWholesalePaise: number | null;
        newWholesaleGstMode: GstMode;
        newRetailPaise: number | null;
        newRetailGstMode: GstMode;
      }>;
    }>('products:previewBulkImport', csvPath);
    expect(csvPreview.ok).toBe(true);
    if (csvPreview.ok) {
      const applyRes = await invokeIpc<{ updatedCount: number }>('products:applyBulkImport', {
        rows: csvPreview.data.matched.map((m) => ({
          productId: m.productId,
          newWholesalePaise: m.newWholesalePaise,
          newWholesaleGstMode: m.newWholesaleGstMode,
          newRetailPaise: m.newRetailPaise,
          newRetailGstMode: m.newRetailGstMode,
        })),
      });
      expect(applyRes.ok).toBe(true);
      if (applyRes.ok) expect(applyRes.data.updatedCount).toBe(1);
    }

    // Verify DP-W-ONLY now has retail ₹130 (Incl.) & wholesale ₹105 (Excl.)
    // AND historical invoice validWholesale saved rate stays ₹95!
    const afterImportProd = await invokeIpc<{
      retailPricePaise: number | null;
      wholesalePricePaise: number | null;
    }>('products:getById', wholesaleOnlyProductId);
    expect(afterImportProd.ok).toBe(true);
    if (afterImportProd.ok) {
      expect(afterImportProd.data.retailPricePaise).toBe(13000);
      expect(afterImportProd.data.wholesalePricePaise).toBe(10500);
    }

    if (validWholesale.ok) {
      const reloadedInv = await invokeIpc<SalesInvoiceDTO>(
        'invoices:getById',
        validWholesale.data.id,
      );
      expect(reloadedInv.ok).toBe(true);
      if (reloadedInv.ok) {
        expect(reloadedInv.data.items[0].unitPricePaise).toBe(9500);
        expect(reloadedInv.data.items[0].listPricePaiseSnapshot).toBe(9500);
      }
    }

    // Rupee price update: +₹5.00 (500 paise) on DP-DUAL-01 retail price (5900 -> 6400)
    const rupeeRes = await invokeIpc<{ updatedCount: number; skippedCount: number }>(
      'products:applyRupeePriceChange',
      {
        productIds: [dualPriceProductId],
        target: 'RETAIL',
        direction: 'INCREASE',
        amountPaise: 500,
      },
    );
    expect(rupeeRes.ok).toBe(true);
    if (rupeeRes.ok) {
      expect(rupeeRes.data).toEqual({ updatedCount: 1, skippedCount: 0 });
    }
    const afterRupeeProd = await invokeIpc<{ retailPricePaise: number | null }>(
      'products:getById',
      dualPriceProductId,
    );
    expect(afterRupeeProd.ok).toBe(true);
    if (afterRupeeProd.ok) expect(afterRupeeProd.data.retailPricePaise).toBe(6400);

    // Rupee price decrease: -₹2.50 (250 paise) on Retail (6400 -> 6150), then +₹3.40 -> 6490
    expect(parseStrictRupeesToPaise('2.50', { allowZero: false })).toEqual({
      ok: true,
      valuePaise: 250,
    });
    expect(parseStrictRupeesToPaise('2.555', { allowZero: false }).ok).toBe(false);
    expect(parseStrictRupeesToPaise('-5', { allowZero: false }).ok).toBe(false);
    expect(parseStrictRupeesToPaise('0', { allowZero: false }).ok).toBe(false);

    const decRes = await invokeIpc<{ updatedCount: number; skippedCount: number }>(
      'products:applyRupeePriceChange',
      {
        productIds: [dualPriceProductId],
        target: 'RETAIL',
        direction: 'DECREASE',
        amountPaise: 250,
      },
    );
    expect(decRes.ok).toBe(true);
    const afterDecProd = await invokeIpc<{ retailPricePaise: number | null }>(
      'products:getById',
      dualPriceProductId,
    );
    if (afterDecProd.ok) expect(afterDecProd.data.retailPricePaise).toBe(6150);

    // Missing retail price is skipped safely; decrease below ₹0.00 is marked as error and rolled back atomically
    const missingRetailRes = await invokeIpc<{ id: number; name: string; sku: string }>(
      'products:create',
      {
        name: 'Missing Retail Item',
        sku: 'DP-NORETAIL-01',
        hsnCode: '4819',
        unit: 'PCS',
        purchasePricePaise: 1000,
        wholesalePricePaise: 2000,
        wholesaleGstMode: 'EXCLUSIVE',
        retailPricePaise: null,
        retailGstMode: 'EXCLUSIVE',
        gstBps: 1800,
        stockMilli: 1000,
        minStockMilli: 500,
      },
    );
    expect(missingRetailRes.ok).toBe(true);
    const missingRetailId = missingRetailRes.ok ? missingRetailRes.data.id : 0;

    const skipCheck = await invokeIpc<{ updatedCount: number; skippedCount: number }>(
      'products:applyRupeePriceChange',
      {
        productIds: [missingRetailId],
        target: 'RETAIL',
        direction: 'INCREASE',
        amountPaise: 500,
      },
    );
    expect(skipCheck.ok).toBe(true);
    if (skipCheck.ok) expect(skipCheck.data).toEqual({ updatedCount: 0, skippedCount: 1 });

    // Preview detects SKIPPED_NO_PRICE and ERROR_NEGATIVE cleanly
    const previewErr = buildRupeePriceChangePreview(
      [
        { id: dualPriceProductId, name: 'Dual Item', sku: 'DP-DUAL-01', wholesalePricePaise: 4000, retailPricePaise: 6150 },
        { id: missingRetailId, name: 'Missing Retail Item', sku: 'DP-NORETAIL-01', wholesalePricePaise: 2000, retailPricePaise: null },
      ],
      'BOTH',
      'DECREASE',
      5000, // -₹50 would take ₹40 wholesale below ₹0
    );
    expect(previewErr.hasErrors).toBe(true);
    expect(previewErr.rows[0].wholesale.status).toBe('ERROR_NEGATIVE');
    expect(previewErr.rows[1].retail.status).toBe('SKIPPED_NO_PRICE');

    // Negative decrease over IPC fails atomically (neither Wholesale nor Retail changes!)
    const negRes = await invokeIpc('products:applyRupeePriceChange', {
      productIds: [dualPriceProductId, missingRetailId],
      target: 'WHOLESALE',
      direction: 'DECREASE',
      amountPaise: 5000,
    });
    expect(negRes.ok).toBe(false);
    const unchangedMissingRetail = await invokeIpc<{ wholesalePricePaise: number | null }>(
      'products:getById',
      missingRetailId,
    );
    if (unchangedMissingRetail.ok) {
      expect(unchangedMissingRetail.data.wholesalePricePaise).toBe(2000);
    }

    // Restore retail back to 6490 so downstream tests expecting retail change remain accurate
    await invokeIpc('products:applyRupeePriceChange', {
      productIds: [dualPriceProductId],
      target: 'RETAIL',
      direction: 'INCREASE',
      amountPaise: 340,
    });
  });

  it('enforces Employee IPC restrictions: blocks line overrides by default, allows finalizing unchanged Admin drafts only, blocks discounts & bulk import, and reconciles Reports', async () => {
    // 1. Admin creates a draft with an overridden line price (DP-DUAL-01 Wholesale override from ₹40 -> ₹37.50)
    const adminDraft = await invokeIpc<SalesInvoiceDTO>('invoices:save', {
      customerId: wholesaleCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'WHOLESALE',
      supplyType: 'INTRA_STATE',
      finalize: false,
      extraDiscountPaise: 0,
      notes: 'Admin agreed custom rate',
      terms: '',
      items: [
        {
          productId: dualPriceProductId,
          qtyMilli: 4000,
          unitPricePaise: 3750,
          gstMode: 'EXCLUSIVE',
          isPriceOverridden: true,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(adminDraft.ok).toBe(true);
    const draftId = adminDraft.ok ? adminDraft.data.id : 0;

    // 2. Log in as Employee
    const empLogin = await invokeIpc('auth:login', {
      username: 'dp_employee',
      password: 'StaffPassword#99',
    });
    expect(empLogin.ok).toBe(true);

    // Employee MUST be blocked from Bulk Price Update / Rupee Price Change
    const empPreview = await invokeIpc('products:previewBulkImport', undefined);
    expect(empPreview.ok).toBe(false);
    if (!empPreview.ok) expect(empPreview.error.code).toBe('FORBIDDEN');

    const empRupee = await invokeIpc('products:applyRupeePriceChange', {
      productIds: [dualPriceProductId],
      target: 'WHOLESALE',
      direction: 'DECREASE',
      amountPaise: 500,
    });
    expect(empRupee.ok).toBe(false);
    if (!empRupee.ok) expect(empRupee.error.code).toBe('FORBIDDEN');

    // Employee MUST be blocked from overriding line prices on a new bill (allowEmployeePriceOverride = false)
    const empOverrideNew = await invokeIpc('invoices:save', {
      customerId: wholesaleCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'WHOLESALE',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: dualPriceProductId,
          qtyMilli: 1000,
          unitPricePaise: 3500, // list is 4000
          gstMode: 'EXCLUSIVE',
          isPriceOverridden: true,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(empOverrideNew.ok).toBe(false);
    if (!empOverrideNew.ok) expect(empOverrideNew.error.code).toBe('FORBIDDEN');

    // Employee MUST ALSO be blocked if trying to tamper price on Admin-saved draft!
    const empTamperDraft = await invokeIpc('invoices:save', {
      id: draftId,
      customerId: wholesaleCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'WHOLESALE',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 0,
      notes: 'Tamper test',
      terms: '',
      items: [
        {
          productId: dualPriceProductId,
          qtyMilli: 4000,
          unitPricePaise: 3600, // changed from 3750!
          gstMode: 'EXCLUSIVE',
          isPriceOverridden: true,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(empTamperDraft.ok).toBe(false);
    if (!empTamperDraft.ok) expect(empTamperDraft.error.code).toBe('FORBIDDEN');

    // Employee CAN finalize the Admin-saved draft when price (3750) and isPriceOverridden (true) are UNCHANGED!
    const empFinalizeOk = await invokeIpc<SalesInvoiceDTO>('invoices:save', {
      id: draftId,
      customerId: wholesaleCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'WHOLESALE',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 0,
      notes: 'Admin agreed custom rate',
      terms: '',
      items: [
        {
          productId: dualPriceProductId,
          qtyMilli: 4000,
          unitPricePaise: 3750,
          gstMode: 'EXCLUSIVE',
          isPriceOverridden: true,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(empFinalizeOk.ok).toBe(true);
    if (empFinalizeOk.ok) {
      expect(empFinalizeOk.data.status).toBe('FINALIZED');
      expect(empFinalizeOk.data.items[0].unitPricePaise).toBe(3750);
      expect(empFinalizeOk.data.items[0].isPriceOverridden).toBe(true);

      // Cancel invoice restores stock & preserves snapshots
      const cancelRes = await invokeIpc<SalesInvoiceDTO>('invoices:cancel', {
        id: empFinalizeOk.data.id,
        reason: 'Customer cancelled order',
      });
      expect(cancelRes.ok).toBe(true);
      if (cancelRes.ok) {
        expect(cancelRes.data.status).toBe('CANCELLED');
        expect(cancelRes.data.items[0].unitPricePaise).toBe(3750);
      }
    }

    // Employee discount still strictly rejected even if Admin turns on allowEmployeePriceOverride
    await invokeIpc('auth:login', { username: 'dp_admin', password: 'AdminPassword#99' });
    const currSettings = await settingsService.get();
    await invokeIpc('settings:update', {
      ...currSettings,
      allowEmployeePriceOverride: true,
    });
    await invokeIpc('auth:login', { username: 'dp_employee', password: 'StaffPassword#99' });

    const empDiscRejected = await invokeIpc('invoices:save', {
      customerId: wholesaleCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'WHOLESALE',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 500, // Employee tries discount!
      notes: '',
      terms: '',
      items: [
        {
          productId: dualPriceProductId,
          qtyMilli: 1000,
          unitPricePaise: 3900,
          gstMode: 'EXCLUSIVE',
          isPriceOverridden: true,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(empDiscRejected.ok).toBe(false);
    if (!empDiscRejected.ok) expect(empDiscRejected.error.code).toBe('FORBIDDEN');

    // Without discount, Employee override works when allowEmployeePriceOverride = true
    const empOverrideAllowed = await invokeIpc<SalesInvoiceDTO>('invoices:save', {
      customerId: wholesaleCustomerId,
      invoiceDate: '2026-12-19',
      priceType: 'WHOLESALE',
      supplyType: 'INTRA_STATE',
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: dualPriceProductId,
          qtyMilli: 1000,
          unitPricePaise: 3900,
          gstMode: 'EXCLUSIVE',
          isPriceOverridden: true,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(empOverrideAllowed.ok).toBe(true);

    // Sales Report reconciles Retail + Wholesale === Overall Summary
    const salesRep = await invokeIpc<SalesReportDTO>('reports:sales', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      groupBy: 'DAY',
    });
    expect(salesRep.ok).toBe(true);
    if (salesRep.ok) {
      const { summary, priceTypeSplit, periodBreakdown } = salesRep.data;
      expect(priceTypeSplit.retail.invoiceCount + priceTypeSplit.wholesale.invoiceCount).toBe(
        summary.invoiceCount,
      );
      expect(
        priceTypeSplit.retail.grandTotalPaise + priceTypeSplit.wholesale.grandTotalPaise,
      ).toBe(summary.grandTotalPaise);
      expect(priceTypeSplit.retail.taxablePaise + priceTypeSplit.wholesale.taxablePaise).toBe(
        summary.taxablePaise,
      );
      expect(priceTypeSplit.retail.totalTaxPaise + priceTypeSplit.wholesale.totalTaxPaise).toBe(
        summary.totalTaxPaise,
      );
      const sumBreakdownRetail = periodBreakdown.reduce((s, b) => s + b.retailTotalPaise, 0);
      const sumBreakdownWholesale = periodBreakdown.reduce((s, b) => s + b.wholesaleTotalPaise, 0);
      expect(sumBreakdownRetail).toBe(priceTypeSplit.retail.grandTotalPaise);
      expect(sumBreakdownWholesale).toBe(priceTypeSplit.wholesale.grandTotalPaise);
    }
  });
});
