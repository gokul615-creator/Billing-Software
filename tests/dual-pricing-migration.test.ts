import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

const { tempDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodePath = require('node:path') as typeof import('node:path');
  return {
    tempDir: nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'garuda-dp-mig-')),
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
  dialog: {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  },
  shell: { openPath: async () => '' },
}));

import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { backupService } from '../electron/services/backup.service';
import { customerService } from '../electron/services/customer.service';
import { invoiceService } from '../electron/services/invoice.service';
import { buildGstInvoiceHtml } from '../electron/services/pdf.service';
import { productService } from '../electron/services/product.service';
import { reportService } from '../electron/services/report.service';
import { settingsService } from '../electron/services/settings.service';

describe('GARUDA PACKS Dual Pricing Migration & Pre-Upgrade Backup Restore', () => {
  afterAll(async () => {
    await disconnectDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('migrates legacy products/customers/invoices cleanly, keeps historical invoices immutable, and restores pre-dual-pricing backups safely', async () => {
    const dbPath = path.join(tempDir, 'legacy-shop.db');
    const backupsDir = path.join(tempDir, 'backups');
    const fullMigrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

    // Stage 1: Prepare pre-dual-pricing migrations directory (everything before 20261219000000_dual_pricing)
    const preDualMigDir = path.join(tempDir, 'pre-dual-migrations');
    fs.mkdirSync(preDualMigDir, { recursive: true });
    for (const mig of ['20261201063715_init', '20261213000000_garuda_packs', '20261214000000_rbac_audit']) {
      fs.cpSync(path.join(fullMigrationsDir, mig), path.join(preDualMigDir, mig), {
        recursive: true,
      });
    }

    const prismaLegacy = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prismaLegacy, preDualMigDir);
    await ensureDefaultSeedData(prismaLegacy);

    // Insert legacy BusinessSettings, Product, Customer, and finalized SalesInvoice via raw SQL matching pre-20261219 schema
    await prismaLegacy.$executeRawUnsafe(`
      INSERT INTO "Product" ("name", "sku", "unit", "purchasePricePaise", "sellingPricePaise", "gstBps", "stockMilli", "minStockMilli", "updatedAt")
      VALUES ('Legacy Carry Bag 13x16', 'LEGACY-BAG-13', 'KG', 11000, 14500, 1800, 50000, 5000, CURRENT_TIMESTAMP);
    `);
    await prismaLegacy.$executeRawUnsafe(`
      INSERT INTO "Customer" ("name", "phone", "stateName", "stateCode", "updatedAt")
      VALUES ('Legacy Traders', '9840012345', 'Tamil Nadu', '33', CURRENT_TIMESTAMP);
    `);
    // Pre-dual-pricing finalized invoice: 2 KG * ₹145 = ₹290 taxable, 18% GST = ₹52.20 (CGST 2610 + SGST 2610), total ₹342.20 rounded -> ₹342.00
    const dec10Ms = Date.UTC(2026, 11, 10);
    await prismaLegacy.$executeRawUnsafe(`
      INSERT INTO "SalesInvoice" (
        "invoiceNumber", "invoiceDate", "customerId", "customerName", "customerStateCode",
        "businessNameSnapshot", "businessAddressSnapshot", "businessGstinSnapshot", "businessStateCodeSnapshot",
        "supplyType", "status", "paymentStatus",
        "subtotalPaise", "discountPaise", "taxablePaise", "cgstPaise", "sgstPaise", "igstPaise", "totalTaxPaise",
        "roundOffPaise", "grandTotalPaise", "paidPaise", "balancePaise", "updatedAt"
      ) VALUES (
        'GP-LEGACY-001', ${dec10Ms}, 1, 'Legacy Traders', '33',
        'GARUDA PACKS', 'Chennai', '', '33',
        'INTRA_STATE', 'FINALIZED', 'PAID',
        29000, 0, 29000, 2610, 2610, 0, 5220,
        -20, 34200, 34200, 0, ${dec10Ms}
      );
    `);
    await prismaLegacy.$executeRawUnsafe(`
      INSERT INTO "SalesInvoiceItem" (
        "invoiceId", "productId", "productName", "sku", "unit", "qtyMilli", "unitPricePaise",
        "discountBps", "discountPaise", "taxablePaise", "gstBps",
        "cgstPaise", "sgstPaise", "igstPaise", "totalTaxPaise", "lineTotalPaise"
      ) VALUES (
        1, 1, 'Legacy Carry Bag 13x16', 'LEGACY-BAG-13', 'KG', 2000, 14500,
        0, 0, 29000, 1800,
        2610, 2610, 0, 5220, 34220
      );
    `);

    // Create a genuine pre-dual-pricing SQLite backup BEFORE upgrading
    const preUpgradeBackupPath = path.join(tempDir, 'pre-dual-pricing-backup.db');
    await prismaLegacy.$executeRawUnsafe(`VACUUM INTO '${preUpgradeBackupPath.replace(/'/g, "''")}';`);

    // Stage 2: Apply 20261219000000_dual_pricing migration onto existing legacy database
    await runEmbeddedMigrations(prismaLegacy, fullMigrationsDir);
    await ensureDefaultSeedData(prismaLegacy);

    const migratedProduct = await productService.getById(1);
    expect(migratedProduct.wholesalePricePaise).toBe(14500);
    expect(migratedProduct.wholesaleGstMode).toBe('EXCLUSIVE');
    expect(migratedProduct.retailPricePaise).toBeNull();
    expect(migratedProduct.retailPriceMissing).toBe(true);
    expect(migratedProduct.sellingPricePaise).toBe(14500);

    const migratedCustomer = await customerService.getById(1);
    expect(migratedCustomer.defaultPriceType).toBe('WHOLESALE');

    const historicalInvBeforeEdit = await invoiceService.getById(1);
    expect(historicalInvBeforeEdit.priceType).toBe('WHOLESALE');
    expect(historicalInvBeforeEdit.grandTotalPaise).toBe(34200);
    expect(historicalInvBeforeEdit.taxablePaise).toBe(29000);
    expect(historicalInvBeforeEdit.totalTaxPaise).toBe(5220);
    expect(historicalInvBeforeEdit.items[0].unitPricePaise).toBe(14500);
    expect(historicalInvBeforeEdit.items[0].gstModeSnapshot).toBe('EXCLUSIVE');
    const legacyPdfHtml = buildGstInvoiceHtml(historicalInvBeforeEdit, await settingsService.get());

    // Edit the product's prices AFTER migration (Wholesale -> ₹180, Retail -> ₹220 Incl.)
    await productService.update({
      id: 1,
      name: migratedProduct.name,
      sku: migratedProduct.sku,
      barcode: '',
      hsnCode: migratedProduct.hsnCode,
      description: '',
      categoryId: migratedProduct.categoryId,
      unit: migratedProduct.unit,
      purchasePricePaise: migratedProduct.purchasePricePaise,
      wholesalePricePaise: 18000,
      wholesaleGstMode: 'EXCLUSIVE',
      retailPricePaise: 22000,
      retailGstMode: 'INCLUSIVE',
      mrpPaise: 25000,
      gstBps: 1800,
      minStockMilli: 5000,
    });

    // Historical invoice & PDF & Sales Report remain 100% IDENTICAL!
    const historicalInvAfterEdit = await invoiceService.getById(1);
    expect(historicalInvAfterEdit.grandTotalPaise).toBe(34200);
    expect(historicalInvAfterEdit.items[0].unitPricePaise).toBe(14500);
    expect(buildGstInvoiceHtml(historicalInvAfterEdit, await settingsService.get())).toBe(
      legacyPdfHtml,
    );

    const reportAfterMig = await reportService.sales({
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      groupBy: 'DAY',
    });
    expect(reportAfterMig.summary.grandTotalPaise).toBe(34200);
    expect(reportAfterMig.priceTypeSplit.wholesale.grandTotalPaise).toBe(34200);
    expect(reportAfterMig.priceTypeSplit.retail.grandTotalPaise).toBe(0);

    // Stage 3: Restore the pre-dual-pricing backup file using backupService.restoreFromFile
    const restoreRes = await backupService.restoreFromFile({
      dbPath,
      backupsDir,
      migrationsDir: fullMigrationsDir,
      filePath: preUpgradeBackupPath,
    });
    expect(restoreRes.restoredFrom).toBe(preUpgradeBackupPath);
    expect(fs.existsSync(restoreRes.preRestoreBackup)).toBe(true);

    // Restored DB automatically re-runs 20261219000000_dual_pricing & reverts price edits cleanly!
    const restoredProd = await productService.getById(1);
    expect(restoredProd.wholesalePricePaise).toBe(14500);
    expect(restoredProd.retailPricePaise).toBeNull();
    expect(restoredProd.retailPriceMissing).toBe(true);

    const restoredInv = await invoiceService.getById(1);
    expect(restoredInv.grandTotalPaise).toBe(34200);
    expect(restoredInv.priceType).toBe('WHOLESALE');
  });
});
