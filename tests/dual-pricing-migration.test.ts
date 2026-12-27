import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { assertSafeTestDatabaseUrl } from '../shared/utils/db-guard';

const { tempDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodePath = require('node:path') as typeof import('node:path');
  return {
    tempDir: nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'garuda-pg-mig-')),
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
import { runEmbeddedMigrations, splitSqlStatements } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { backupService } from '../electron/services/backup.service';
import { customerService } from '../electron/services/customer.service';
import { invoiceService } from '../electron/services/invoice.service';
import { buildGstInvoiceHtml } from '../electron/services/pdf.service';
import { productService } from '../electron/services/product.service';
import { reportService } from '../electron/services/report.service';
import { settingsService } from '../electron/services/settings.service';

describe('GARUDA PACKS PostgreSQL Baseline, RLS Security, Price Immutability & Snapshot Restore', () => {
  afterAll(async () => {
    await disconnectDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('refuses unsafe non-localhost database URLs (protects Supabase from accidental test runs)', () => {
    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://postgres:secret@db.abcdefghijk.supabase.co:5432/postgres'),
    ).toThrow(/UNSAFE_TEST_DATABASE_URL/);
    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://postgres:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'),
    ).toThrow(/UNSAFE_TEST_DATABASE_URL/);
    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://postgres:secret@127.0.0.1:5432/production_db'),
    ).toThrow(/UNSAFE_TEST_DATABASE_URL/);
  });

  it('applies PostgreSQL baseline migrations + RLS script cleanly, preserves historical invoices across price edits, and restores clean snapshots', async () => {
    const dbKey = path.join(tempDir, 'pg-baseline-mig.db');
    const backupsDir = path.join(tempDir, 'backups');
    const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

    const prisma = await initDatabaseClient(dbKey);
    const applied = await runEmbeddedMigrations(prisma, migrationsDir);
    expect(applied.length).toBeGreaterThanOrEqual(2);
    await ensureDefaultSeedData(prisma);

    // Apply Supabase RLS hardening script in embedded Postgres and verify every model table has rowsecurity = true
    const rlsSql = fs.readFileSync(path.resolve(process.cwd(), 'prisma', 'supabase-rls.sql'), 'utf8');
    for (const stmt of splitSqlStatements(rlsSql)) {
      await prisma.$executeRawUnsafe(stmt);
    }
    const rlsRows = await prisma.$queryRawUnsafe<Array<{ tablename: string; rowsecurity: boolean }>>(`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename IN ('BusinessSettings', 'Category', 'Product', 'Customer', 'Supplier', 'SalesInvoice', 'SalesInvoiceItem', 'Purchase', 'PurchaseItem', 'StockMovement', 'Payment', 'PaymentAllocation', 'Expense', 'BackupLog', 'User', 'UserSession', 'IdempotencyKey')
    `);
    expect(rlsRows).toHaveLength(17);
    expect(rlsRows.every((r) => r.rowsecurity === true)).toBe(true);

    // Seed product with wholesale price only (missing retail), customer, and finalized historical invoice
    const product = await productService.create({
      name: 'Legacy Carry Bag 13x16',
      sku: 'LEGACY-BAG-13',
      barcode: '',
      hsnCode: '',
      description: '',
      categoryId: null,
      unit: 'KG',
      purchasePricePaise: 11000,
      wholesalePricePaise: 14500,
      wholesaleGstMode: 'EXCLUSIVE',
      retailPricePaise: null,
      retailGstMode: 'EXCLUSIVE',
      gstBps: 1800,
      stockMilli: 50000,
      minStockMilli: 5000,
    });
    expect(product.wholesalePricePaise).toBe(14500);
    expect(product.wholesaleGstMode).toBe('EXCLUSIVE');
    expect(product.retailPricePaise).toBeNull();
    expect(product.retailPriceMissing).toBe(true);
    expect(product.sellingPricePaise).toBe(14500);

    const customer = await customerService.create({
      name: 'Legacy Traders',
      contactPerson: '',
      phone: '9840012345',
      email: '',
      gstin: '',
      address: '',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      defaultPriceType: 'WHOLESALE',
      notes: '',
    });
    expect(customer.defaultPriceType).toBe('WHOLESALE');

    const invoice = await invoiceService.save({
      finalize: true,
      customerId: customer.id,
      invoiceDate: '2026-12-10',
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: product.id,
          qtyMilli: 2000,
          unitPricePaise: 14500,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(invoice.grandTotalPaise).toBe(34200);
    expect(invoice.roundOffPaise).toBe(-20);
    expect(invoice.taxablePaise).toBe(29000);
    expect(invoice.totalTaxPaise).toBe(5220);

    const legacyPdfHtml = buildGstInvoiceHtml(invoice, await settingsService.get());
    const preEditSnapshot = await backupService.createBackup({
      backupsDir,
      type: 'MANUAL',
      notes: 'Before price revision',
    });

    // Edit product prices AFTER invoice finalization
    await productService.update({
      id: product.id,
      name: product.name,
      sku: product.sku,
      barcode: '',
      hsnCode: product.hsnCode,
      description: '',
      categoryId: product.categoryId,
      unit: product.unit,
      purchasePricePaise: product.purchasePricePaise,
      wholesalePricePaise: 18000,
      wholesaleGstMode: 'EXCLUSIVE',
      retailPricePaise: 22000,
      retailGstMode: 'INCLUSIVE',
      mrpPaise: 25000,
      gstBps: 1800,
      minStockMilli: 5000,
    });

    // Historical invoice, PDF & Sales Report remain 100% identical
    const historicalInvAfterEdit = await invoiceService.getById(invoice.id);
    expect(historicalInvAfterEdit.grandTotalPaise).toBe(34200);
    expect(historicalInvAfterEdit.items[0].unitPricePaise).toBe(14500);
    expect(buildGstInvoiceHtml(historicalInvAfterEdit, await settingsService.get())).toBe(
      legacyPdfHtml,
    );

    const reportAfterEdit = await reportService.sales({
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      groupBy: 'DAY',
    });
    expect(reportAfterEdit.summary.grandTotalPaise).toBe(34200);
    expect(reportAfterEdit.priceTypeSplit.wholesale.grandTotalPaise).toBe(34200);
    expect(reportAfterEdit.priceTypeSplit.retail.grandTotalPaise).toBe(0);

    // Restore pre-edit JSON snapshot and verify price edits revert cleanly
    const restoreRes = await backupService.restoreFromFile({
      backupsDir,
      migrationsDir,
      filePath: preEditSnapshot.filePath,
    });
    expect(restoreRes.restoredFrom).toBe(preEditSnapshot.filePath);
    expect(fs.existsSync(restoreRes.preRestoreBackup)).toBe(true);

    const restoredProd = await productService.getById(product.id);
    expect(restoredProd.wholesalePricePaise).toBe(14500);
    expect(restoredProd.retailPricePaise).toBeNull();
    expect(restoredProd.retailPriceMissing).toBe(true);

    const restoredInv = await invoiceService.getById(invoice.id);
    expect(restoredInv.grandTotalPaise).toBe(34200);
    expect(restoredInv.priceType).toBe('WHOLESALE');
  });
});
