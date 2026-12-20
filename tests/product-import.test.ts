import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiResult } from '../shared/types/api';

type IpcHandlerFn = (event: unknown, rawInput: unknown) => Promise<ApiResult<unknown>>;

const { ipcHandlers, tempDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodePath = require('node:path') as typeof import('node:path');
  return {
    ipcHandlers: new Map<string, IpcHandlerFn>(),
    tempDir: nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'garuda-product-import-')),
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
import { backupService } from '../electron/services/backup.service';
import { categoryService } from '../electron/services/category.service';
import { productService } from '../electron/services/product.service';
import { buildCsvContent } from '../shared/utils/csv';
import {
  buildProductDisplayName,
  generateDeterministicSku,
  inferProductUnit,
  mapSheetCategory,
  parseStrictRupeesToPaise,
} from '../shared/utils/product-import';

async function invokeIpc<T>(
  channel: string,
  payload?: unknown,
): Promise<{ ok: true; data: T } | { ok: false; error: { code: string; message: string } }> {
  const handler = ipcHandlers.get(channel);
  if (!handler) throw new Error(`Missing IPC handler: ${channel}`);
  return handler({ sender: { id: 1 } }, payload) as Promise<
    { ok: true; data: T } | { ok: false; error: { code: string; message: string } }
  >;
}

describe('GARUDA PACKS Admin Bulk Product & Price-List Import', () => {
  const dbPath = path.join(tempDir, 'test.db');
  const backupsDir = path.join(tempDir, 'backups');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  beforeAll(async () => {
    fs.mkdirSync(backupsDir, { recursive: true });
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, migrationsDir);
    await ensureDefaultSeedData(prisma);
    authService.configureSessionStorage(tempDir);
    registerAllIpcHandlers();

    const admin = await authService.setupInitialAdmin({
      username: 'admin',
      displayName: 'Shop Owner',
      password: 'AdminPassword@123',
    });
    expect(admin.role).toBe('ADMIN');

    await authService.createEmployee({
      username: 'staff1',
      displayName: 'Counter Staff',
      password: 'StaffPassword@123',
    });
    // Ensure Admin is active logged-in user
    await authService.login({ username: 'admin', password: 'AdminPassword@123' });
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp cleanup errors
    }
  });

  it('converts rupees cleanly to integer paise and rejects invalid/high-precision numbers', () => {
    expect(parseStrictRupeesToPaise('17.5')).toEqual({ ok: true, valuePaise: 1750 });
    expect(parseStrictRupeesToPaise('3.8')).toEqual({ ok: true, valuePaise: 380 });
    expect(parseStrictRupeesToPaise('1.30')).toEqual({ ok: true, valuePaise: 130 });
    expect(parseStrictRupeesToPaise('280')).toEqual({ ok: true, valuePaise: 28000 });
    expect(parseStrictRupeesToPaise('₹1,234.50')).toEqual({ ok: true, valuePaise: 123450 });
    expect(parseStrictRupeesToPaise('')).toEqual({ ok: true, valuePaise: null });

    expect(parseStrictRupeesToPaise('2.555').ok).toBe(false);
    expect(parseStrictRupeesToPaise('-10').ok).toBe(false);
    expect(parseStrictRupeesToPaise('abc').ok).toBe(false);
    expect(parseStrictRupeesToPaise('999999999999').ok).toBe(false);
  });

  it('supports Standard CSV (UTF-8 BOM) product create/update, auto-categories, opening stock, rollback, and backup restore', async () => {
    // Seed an existing product to verify case-insensitive UPDATE and old vs new diff
    const existingProd = await productService.create({
      name: 'Old Tissue Name',
      sku: 'GP-TIS-100',
      barcode: '',
      hsnCode: '4818',
      description: '',
      categoryId: null,
      unit: 'BOX',
      purchasePricePaise: 2000,
      wholesalePricePaise: 3000,
      wholesaleGstMode: 'EXCLUSIVE',
      retailPricePaise: null,
      retailGstMode: 'EXCLUSIVE',
      mrpPaise: null,
      gstBps: 1800,
      stockMilli: 12000,
      minStockMilli: 3000,
    });

    const csvPath = path.join(tempDir, 'standard-products.csv');
    const csvContent = buildCsvContent(
      [
        'Product code',
        'Product name',
        'Category',
        'Unit',
        'GST slab (%)',
        'Wholesale price (₹)',
        'Wholesale GST mode',
        'Retail price (₹)',
        'Retail GST mode',
        'Purchase price (₹)',
        'Opening stock',
        'Minimum stock alert',
        'HSN',
      ],
      [
        // NEW with opening stock, auto-created category, retail missing (blank!)
        ['GP-NEW-01', 'Cake Box 8", Kraft', 'Cake Packaging', 'BUNDLE', '5', '17.5', 'Inclusive', '', '', '12.50', '25', '5', '4819'],
        // UPDATE matched case-insensitively ('gp-tis-100')
        ['gp-tis-100', 'Facial Tissue 100 Pulls', 'Tissue Items', 'BOX', '18', '35.00', 'Exclusive', '45.00', 'Inclusive', '24.00', '999', '10', '4818'],
        // DUPLICATE code
        ['GP-NEW-01', 'Duplicate Item', 'Cake Packaging', 'PCS', '5', '20', 'Exclusive', '', '', '', '', '', ''],
        // INVALID GST slab (10% not in 0,5,12,18,28)
        ['GP-BAD-GST', 'Bad GST Item', 'Other', 'PCS', '10', '50', 'Exclusive', '', '', '', '', '', ''],
        // INVALID >2 decimals
        ['GP-BAD-DEC', 'Bad Precision', 'Other', 'PCS', '5', '2.555', 'Exclusive', '', '', '', '', '', ''],
      ],
    );
    fs.writeFileSync(csvPath, csvContent, 'utf8');

    const preview = await invokeIpc<{
      mode: string;
      missingCategories: string[];
      standardRows: Array<{
        rowNumber: number;
        action: 'NEW' | 'UPDATE';
        sku: string;
        retailPricePaise: number | null;
        oldValues?: { name: string; wholesalePricePaise: number | null };
      }>;
      invalidRows: Array<{ sku: string; isDuplicate?: boolean; reason: string }>;
    }>('products:previewProductImport', csvPath);

    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    expect(preview.data.mode).toBe('STANDARD');
    expect(preview.data.missingCategories).toEqual(['Cake Packaging', 'Tissue Items']);
    expect(preview.data.standardRows).toHaveLength(2);
    expect(preview.data.invalidRows).toHaveLength(3);
    expect(preview.data.invalidRows[0].isDuplicate).toBe(true);

    const newRow = preview.data.standardRows.find((r) => r.sku === 'GP-NEW-01');
    const updRow = preview.data.standardRows.find((r) => r.sku === 'GP-TIS-100');
    expect(newRow?.action).toBe('NEW');
    expect(newRow?.retailPricePaise).toBeNull();
    expect(updRow?.action).toBe('UPDATE');
    expect(updRow?.oldValues?.name).toBe('Old Tissue Name');
    expect(updRow?.oldValues?.wholesalePricePaise).toBe(3000);

    // Atomic rollback check: inject one invalid row alongside a valid new row
    const atomicFail = await invokeIpc('products:applyProductImport', {
      mode: 'STANDARD',
      rows: [
        ...preview.data.standardRows,
        {
          ...preview.data.standardRows[0],
          rowNumber: 99,
          sku: 'GP-NEW-01', // duplicate SKU inside batch forces transaction rollback
        },
      ],
    });
    expect(atomicFail.ok).toBe(false);
    // Neither the category nor GP-NEW-01 should have been saved!
    const catsAfterRollback = await categoryService.list();
    expect(catsAfterRollback.some((c) => c.name === 'Cake Packaging')).toBe(false);
    const prodsAfterRollback = await productService.list();
    expect(prodsAfterRollback.some((p) => p.sku === 'GP-NEW-01')).toBe(false);

    // Apply valid preview rows
    const applied = await invokeIpc<{
      createdCount: number;
      updatedCount: number;
      categoriesCreatedCount: number;
      openingMovementsCount: number;
    }>('products:applyProductImport', {
      mode: 'STANDARD',
      rows: preview.data.standardRows,
    });
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.data.createdCount).toBe(1);
      expect(applied.data.updatedCount).toBe(1);
      expect(applied.data.categoriesCreatedCount).toBe(2);
      expect(applied.data.openingMovementsCount).toBe(1);
    }

    const created = (await productService.list({ search: 'GP-NEW-01' }))[0];
    expect(created.wholesalePricePaise).toBe(1750);
    expect(created.wholesaleGstMode).toBe('INCLUSIVE');
    expect(created.retailPricePaise).toBeNull();
    expect(created.retailPriceMissing).toBe(true);
    expect(created.stockMilli).toBe(25000);

    // Verify normal OPENING_STOCK movement created
    const prisma = (await import('../electron/database/client')).getDb();
    const movements = await prisma.stockMovement.findMany({ where: { productId: created.id } });
    expect(movements).toHaveLength(1);
    expect(movements[0].movementType).toBe('OPENING_STOCK');
    expect(movements[0].reason).toBe('Opening stock');
    expect(movements[0].qtyChangeMilli).toBe(25000);

    // Existing product kept its live stock (12000), did NOT take CSV opening stock 999
    const reloadedExisting = await productService.getById(existingProd.id);
    expect(reloadedExisting.name).toBe('Facial Tissue 100 Pulls');
    expect(reloadedExisting.stockMilli).toBe(12000);
    expect(reloadedExisting.retailPricePaise).toBe(4500);

    // Backup & Restore compatibility
    const backup = await backupService.createBackup({ backupsDir, type: 'MANUAL', notes: 'After import' });
    await productService.create({
      name: 'Post Backup Temp Product',
      sku: 'TEMP-RESTORE',
      barcode: '',
      hsnCode: '',
      description: '',
      categoryId: null,
      unit: 'PCS',
      purchasePricePaise: 1000,
      wholesalePricePaise: 1500,
      gstBps: 500,
      stockMilli: 0,
      minStockMilli: 5000,
    });
    await backupService.restoreFromFile({
      dbPath,
      backupsDir,
      migrationsDir,
      filePath: backup.filePath,
    });
    const restoredList = await productService.list();
    expect(restoredList.some((p) => p.sku === 'GP-NEW-01')).toBe(true);
    expect(restoredList.some((p) => p.sku === 'TEMP-RESTORE')).toBe(false);
  });

  it('parses GARUDA PACKS notebook Price List xlsx fixture, enforces section 2-10 rules, blocks Retail billing & Employee role', async () => {
    // 15-row hand-crafted fixture covering all Section 10 requirements
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Price List');
    ws.addRow([
      'Sr',
      'Product code (fill)',
      'Category',
      'Product / size',
      'Pack / qty (as written)',
      'Buying total (₹)',
      'Buying unit cost (₹)',
      'Notebook bracket price (₹)',
      'Notebook red price (₹)',
      'Wholesale price (₹, GST included)',
      'Retail price (₹)',
      'Margin over unit cost',
      'Check?',
      'Notes',
      'Photo',
    ]);
    // 1: Foil Covers 4x6 (3 kg -> KG auto, 238 -> 280)
    ws.addRow([1, '', 'Foil Covers', '4x6', '3 kg', 714, 238, '', 280, 280, '', '', '', '', 1]);
    // 2: Paper Plate 8" (10 -> PACK confirm!, 16 -> 23)
    ws.addRow([2, '', 'Paper Plate', '8"', 10, 160, 16, 23, '', 23, '', '', '', '', 1]);
    // 3: Tin - Round 8 inch (empty pack -> PCS, 100 -> 190)
    ws.addRow([3, '', 'Tin - Round', '8 inch', '', '', 100, '', '', 190, '', '', '', 'First number cost', 6]);
    // 4: Tin - Square 6 inch (-> Baking Tins)
    ws.addRow([4, '', 'Tin - Square', '6 inch', '', '', 85, '', '', 210, '', '', '', '', 4]);
    // 5: Areca Plate - B Grade 12 inch (no purchase cost -> 0, wholesale 7)
    ws.addRow([5, '', 'Areca Plate - B Grade', '12 inch', '', '', '', '', '', 7, '', '', '', '', 7]);
    // 6: Areca Plate - Premium Square 10 inch (Notes say Price is for the pack -> PACK confirmed!)
    ws.addRow([6, '', 'Areca Plate - Premium Square', '10 inch', '10 pcs', '', '', '', '', 75, '', '', '', 'Price is for the pack', 7]);
    // 7: Boxes Big Burger Box (300 -> PCS, 3.55 -> 5)
    ws.addRow([7, '', 'Boxes', 'Big Burger Box', 300, 1065, 3.55, 5, '', 5, '', '', '', '', 1]);
    // 8: Spoon / Fork 160 mm Spoon (10 -> confirm!)
    ws.addRow([8, '', 'Spoon / Fork', '160 mm Spoon', 10, 490, 49, 70, 70, 70, '', '', '', '', 1]);
    // 9: Couverture Chocolate Dark 46.5% -> Chocolate
    ws.addRow([9, '', 'Couverture Chocolate', 'Dark 46.5%', '', '', '', '', '', 1000, '', '', '', '', 9]);
    // 10: Decimal price test (Courier Cover 8x12 -> 3.8 wholesale, 2.8 cost)
    ws.addRow([10, '', 'Courier Cover', '8x12', 100, 280, 2.8, 3.8, '', 3.8, '', '', '', '', 2]);
    // 11: Collision test (duplicate Foil Covers 4x6 cleanly becomes FOIL-4X6-2)
    ws.addRow([11, '', 'Foil Covers', '4x6', '3 kg', 714, 238, '', 280, 280, '', '', '', '', 1]);
    // 12: Clean row WITHOUT wholesale price -> error row!
    ws.addRow([12, '', 'Brownie Box', 'Missing Price Test', '300 pcs', 390, 1.3, '', '', '', '', '', '', '', 1]);
    // 13: Clean row with >2 decimals (2.555) -> rejected as error!
    ws.addRow([13, '', 'Brownie Box', 'Bad Precision Test', '300 pcs', 390, 1.3, '', '', '2.555', '', '', '', '', 1]);
    // 14: CHECK row -> held back!
    ws.addRow([14, '', 'Foil Covers', '6x8', '3 kg', 678, 226, '', '', '', '', '', 'CHECK', 'No selling price written', 1]);
    // 15: CHECK row with Unlabelled category -> held back, NEVER creates Unlabelled category!
    ws.addRow([15, '', 'Unlabelled', '50 ml', '', '', '', '', '', 2.5, '', '', 'CHECK', 'Product name not written', 8]);

    const fixturePath = path.join(tempDir, 'fixture-price-list.xlsx');
    await wb.xlsx.writeFile(fixturePath);

    // Check name & code helpers directly too
    expect(buildProductDisplayName('Foil Covers', '4x6')).toBe('Foil Cover 4x6');
    expect(buildProductDisplayName('Tin - Round', '8 inch')).toBe('Round Tin 8 inch');
    expect(buildProductDisplayName('Areca Plate - Premium Square', '10 inch')).toBe(
      'Areca Plate Premium Square 10 inch',
    );
    expect(buildProductDisplayName('Spoon / Fork', '160 mm Spoon')).toBe('Spoon 160 mm');
    expect(buildProductDisplayName('Boxes', 'Big Burger Box')).toBe('Big Burger Box');
    expect(mapSheetCategory('Areca Plate - B Grade')).toBe('Areca Plates');
    expect(mapSheetCategory('Tin - Round')).toBe('Baking Tins');
    expect(mapSheetCategory('Couverture Chocolate')).toBe('Chocolate');

    const skuTestSet = new Set<string>();
    expect(generateDeterministicSku('Foil Covers', '4x6', skuTestSet)).toBe('FOIL-4X6');
    expect(generateDeterministicSku('Foil Covers', '4x6', skuTestSet)).toBe('FOIL-4X6-2');
    expect(generateDeterministicSku('Areca Plate - Premium Square', '10 inch', skuTestSet)).toBe(
      'ARECA-PREM-SQ-10',
    );

    expect(inferProductUnit({ packRaw: '3 kg', notesRaw: '' })).toMatchObject({
      unit: 'KG',
      needsConfirm: false,
    });
    expect(inferProductUnit({ packRaw: '15 pcs', notesRaw: 'Price is for the pack' })).toMatchObject({
      unit: 'PACK',
      needsConfirm: false,
    });
    expect(inferProductUnit({ packRaw: '10', notesRaw: '' })).toMatchObject({
      unit: 'PACK',
      needsConfirm: true,
    });
    expect(inferProductUnit({ packRaw: '300', notesRaw: '' })).toMatchObject({
      unit: 'PCS',
      needsConfirm: false,
    });

    // Preview via IPC
    const preview = await invokeIpc<{
      mode: string;
      totalRows: number;
      missingCategories: string[];
      priceListRows: Array<{
        rowNumber: number;
        sku: string;
        name: string;
        targetCategory: string;
        unit: string;
        unitConfirmed: boolean;
        purchasePricePaise: number;
        wholesalePricePaise: number;
        retailPricePaise: null;
        status: 'WILL_IMPORT' | 'ALREADY_EXISTS';
      }>;
      heldBackRows: Array<{ sr: string; category: string }>;
      alreadyExistsRows: Array<{ sku: string }>;
      invalidRows: Array<{ sku: string; reason: string }>;
    }>('products:previewProductImport', fixturePath);

    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    expect(preview.data.mode).toBe('PRICE_LIST');
    expect(preview.data.totalRows).toBe(15);
    expect(preview.data.priceListRows).toHaveLength(11); // Rows 1..11
    expect(preview.data.heldBackRows).toHaveLength(2); // Rows 14..15
    expect(preview.data.invalidRows).toHaveLength(2); // Rows 12 (missing wholesale) & 13 (2.555)
    expect(preview.data.missingCategories).not.toContain('Unlabelled');
    expect(preview.data.missingCategories).toEqual(
      expect.arrayContaining(['Areca Plates', 'Baking Tins', 'Chocolate', 'Foil Covers']),
    );

    const foilRow = preview.data.priceListRows.find((r) => r.sku === 'FOIL-4X6');
    const foilDup = preview.data.priceListRows.find((r) => r.sku === 'FOIL-4X6-2');
    const decimalRow = preview.data.priceListRows.find((r) => r.sku === 'COURIER-8X12');
    const plate8 = preview.data.priceListRows.find((r) => r.sku === 'PLATE-8');
    expect(foilRow?.purchasePricePaise).toBe(23800);
    expect(foilRow?.wholesalePricePaise).toBe(28000);
    expect(foilRow?.retailPricePaise).toBeNull();
    expect(foilDup).toBeTruthy();
    expect(decimalRow?.wholesalePricePaise).toBe(380);
    expect(decimalRow?.purchasePricePaise).toBe(280);
    expect(plate8?.unitConfirmed).toBe(false); // pack 10 requires confirm!

    // 1. Missing GST slab rejected by handler
    const missingGst = await invokeIpc('products:applyProductImport', {
      mode: 'PRICE_LIST',
      updateExistingPrices: false,
      rows: preview.data.priceListRows.map((r) => ({ ...r, rawCategory: r.targetCategory, unitConfirmed: true })),
    });
    expect(missingGst.ok).toBe(false);

    // 2. Unconfirmed ambiguous units rejected by handler
    const unconfirmedUnits = await invokeIpc('products:applyProductImport', {
      mode: 'PRICE_LIST',
      gstBps: 500,
      updateExistingPrices: false,
      rows: preview.data.priceListRows.map((r) => ({ ...r, rawCategory: r.targetCategory })),
    });
    expect(unconfirmedUnits.ok).toBe(false);

    // 3. Employee cannot call any import preview, apply, template, or held-back IPC channel!
    await authService.login({ username: 'staff1', password: 'StaffPassword@123' });
    const empTemplate = await invokeIpc('products:downloadImportTemplate', 'csv');
    const empPreview = await invokeIpc('products:previewProductImport', fixturePath);
    const empApply = await invokeIpc('products:applyProductImport', {
      mode: 'PRICE_LIST',
      gstBps: 500,
      updateExistingPrices: false,
      rows: preview.data.priceListRows.map((r) => ({ ...r, rawCategory: r.targetCategory, unitConfirmed: true })),
    });
    const empHeldBack = await invokeIpc('products:exportHeldBackCsv', { rows: [] });
    expect(empTemplate.ok).toBe(false);
    expect(empPreview.ok).toBe(false);
    expect(empApply.ok).toBe(false);
    expect(empHeldBack.ok).toBe(false);
    if (!empApply.ok) expect(empApply.error.code).toBe('FORBIDDEN');

    // Back to Admin: verify atomic rollback when a failing row is in the PRICE_LIST batch
    await authService.login({ username: 'admin', password: 'AdminPassword@123' });
    const priceListRollback = await invokeIpc('products:applyProductImport', {
      mode: 'PRICE_LIST',
      gstBps: 500,
      updateExistingPrices: false,
      rows: [
        ...preview.data.priceListRows.map((r) => ({
          ...r,
          rawCategory: r.targetCategory,
          unitConfirmed: true,
        })),
        {
          ...preview.data.priceListRows[0],
          rowNumber: 999,
          sku: preview.data.priceListRows[0].sku, // duplicate code in confirmation triggers rollback
          rawCategory: preview.data.priceListRows[0].targetCategory,
          unitConfirmed: true,
        },
      ],
    });
    expect(priceListRollback.ok).toBe(false);
    expect((await productService.list({ search: 'FOIL-4X6' })).length).toBe(0);

    // Apply confirmed clean rows
    const confirmedApply = await invokeIpc<{
      createdCount: number;
      updatedCount: number;
      skippedCount: number;
      openingMovementsCount: number;
    }>('products:applyProductImport', {
      mode: 'PRICE_LIST',
      gstBps: 500,
      updateExistingPrices: false,
      rows: preview.data.priceListRows.map((r) => ({
        ...r,
        rawCategory: r.targetCategory,
        unitConfirmed: true,
      })),
    });
    expect(confirmedApply.ok).toBe(true);
    if (confirmedApply.ok) {
      expect(confirmedApply.data.createdCount).toBe(11);
      expect(confirmedApply.data.openingMovementsCount).toBe(0);
    }

    // Confirm Retail stays null, Wholesale is INCLUSIVE, sellingPricePaise mirrors Wholesale, no Unlabelled category
    const importedFoil = (await productService.list({ search: 'FOIL-4X6' })).find(
      (p) => p.sku === 'FOIL-4X6',
    )!;
    expect(importedFoil.retailPricePaise).toBeNull();
    expect(importedFoil.retailPriceMissing).toBe(true);
    expect(importedFoil.wholesalePricePaise).toBe(28000);
    expect(importedFoil.sellingPricePaise).toBe(28000);
    expect(importedFoil.wholesaleGstMode).toBe('INCLUSIVE');
    expect(importedFoil.stockMilli).toBe(0);

    const allCats = await categoryService.list();
    expect(allCats.some((c) => c.name.toLowerCase() === 'unlabelled')).toBe(false);

    // Add 5 KG stock via adjustment so stock check passes and Retail missing-price guard fires
    const adj = await invokeIpc('inventory:adjustStock', {
      productId: importedFoil.id,
      direction: 'IN',
      qtyMilli: 5000,
      unitCostPaise: 23800,
      reason: 'Initial stock receipt for billing test',
    });
    expect(adj.ok).toBe(true);

    // Retail-mode billing on imported product is blocked cleanly (no fallback!)
    const walkIn = (await invokeIpc<Array<{ id: number; name: string }>>('customers:list'));
    expect(walkIn.ok).toBe(true);
    if (walkIn.ok) {
      const custId = walkIn.data[0].id;
      const retailBillAttempt = await invokeIpc('invoices:save', {
        customerId: custId,
        invoiceDate: '2026-12-20',
        priceType: 'RETAIL',
        supplyType: 'INTRA_STATE',
        finalize: true,
        extraDiscountPaise: 0,
        notes: '',
        terms: '',
        items: [
          {
            productId: importedFoil.id,
            qtyMilli: 1000,
            unitPricePaise: 28000,
            gstMode: 'INCLUSIVE',
            isPriceOverridden: false,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 500,
          },
        ],
      });
      expect(retailBillAttempt.ok).toBe(false);
      if (!retailBillAttempt.ok) {
        expect(retailBillAttempt.error.code).toBe('MISSING_PRICE');
        expect(retailBillAttempt.error.message).toBe(
          'Product "Foil Cover 4x6" (FOIL-4X6) does not have a Retail price set.',
        );
      }

      // Wholesale-mode billing on the exact same product succeeds cleanly with GST-inclusive extraction
      const wholesaleBillOk = await invokeIpc<{ grandTotalPaise: number }>('invoices:save', {
        customerId: custId,
        invoiceDate: '2026-12-20',
        priceType: 'WHOLESALE',
        supplyType: 'INTRA_STATE',
        finalize: true,
        extraDiscountPaise: 0,
        notes: '',
        terms: '',
        items: [
          {
            productId: importedFoil.id,
            qtyMilli: 1000,
            unitPricePaise: 28000,
            gstMode: 'INCLUSIVE',
            isPriceOverridden: false,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 500,
          },
        ],
      });
      expect(wholesaleBillOk.ok).toBe(true);
      if (wholesaleBillOk.ok) {
        expect(wholesaleBillOk.data.grandTotalPaise).toBe(28000);
      }
    }

    // Re-run preview & apply on same file -> all 11 appear as ALREADY_EXISTS and are skipped with 0 duplicates!
    const rerunPreview = await invokeIpc<{
      priceListRows: unknown[];
      alreadyExistsRows: Array<{
        rowNumber: number;
        sku: string;
        name: string;
        rawCategory: string;
        targetCategory: string;
        unit: string;
        unitConfirmed: boolean;
        purchasePricePaise: number;
        wholesalePricePaise: number;
        status: 'ALREADY_EXISTS';
      }>;
    }>('products:previewProductImport', fixturePath);
    expect(rerunPreview.ok).toBe(true);
    if (rerunPreview.ok) {
      expect(rerunPreview.data.priceListRows).toHaveLength(0);
      expect(rerunPreview.data.alreadyExistsRows).toHaveLength(11);

      const rerunApply = await invokeIpc<{ createdCount: number; updatedCount: number; skippedCount: number }>(
        'products:applyProductImport',
        {
          mode: 'PRICE_LIST',
          gstBps: 500,
          updateExistingPrices: false,
          rows: rerunPreview.data.alreadyExistsRows,
        },
      );
      expect(rerunApply.ok).toBe(true);
      if (rerunApply.ok) {
        expect(rerunApply.data.createdCount).toBe(0);
        expect(rerunApply.data.updatedCount).toBe(0);
        expect(rerunApply.data.skippedCount).toBe(11);
      }
    }
  });
});
