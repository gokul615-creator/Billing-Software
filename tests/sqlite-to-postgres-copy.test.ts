import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { categoryService } from '../electron/services/category.service';
import { invoiceService } from '../electron/services/invoice.service';
import { productService } from '../electron/services/product.service';
import { copySqliteToPostgres } from '../server/migration/sqlite-to-postgres';

describe('One-Time SQLite-to-PostgreSQL Copy Tool Verification', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-sqlite-pg-copy-'));
  const sqliteFile = path.join(tempDir, 'source-copy.db');
  const pgKey = path.join(tempDir, 'target-pg-copy.db');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  beforeAll(() => {
    const sqlite = new DatabaseSync(sqliteFile);
    sqlite.exec(`
      CREATE TABLE "BusinessSettings" (
        "id" INTEGER PRIMARY KEY, "businessName" TEXT, "legalName" TEXT, "tagline" TEXT,
        "gstin" TEXT, "pan" TEXT, "stateName" TEXT, "stateCode" TEXT, "address" TEXT,
        "city" TEXT, "pincode" TEXT, "phone" TEXT, "email" TEXT, "website" TEXT, "logoDataUrl" TEXT,
        "bankName" TEXT, "bankAccountNumber" TEXT, "bankIfsc" TEXT, "bankBranch" TEXT, "upiId" TEXT,
        "invoicePrefix" TEXT, "nextInvoiceNumber" INTEGER, "purchasePrefix" TEXT, "nextPurchaseNumber" INTEGER,
        "paymentPrefix" TEXT, "nextPaymentNumber" INTEGER, "expensePrefix" TEXT, "nextExpenseNumber" INTEGER,
        "financialYearStartMonth" INTEGER, "defaultInvoiceFormat" TEXT, "defaultTerms" TEXT,
        "invoiceFooterNote" TEXT, "enableRoundOff" INTEGER, "allowNegativeStock" INTEGER,
        "allowEmployeePriceOverride" INTEGER, "autoBackupOnExit" INTEGER, "backupRetentionCount" INTEGER,
        "updatedAt" INTEGER
      );
      CREATE TABLE "User" (
        "id" INTEGER PRIMARY KEY, "username" TEXT, "passwordHash" TEXT, "displayName" TEXT,
        "role" TEXT, "isActive" INTEGER, "lastLoginAt" INTEGER, "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "UserSession" (
        "id" INTEGER PRIMARY KEY, "tokenHash" TEXT, "userId" INTEGER, "expiresAt" INTEGER,
        "revokedAt" INTEGER, "lastSeenAt" INTEGER, "createdAt" INTEGER
      );
      CREATE TABLE "Category" (
        "id" INTEGER PRIMARY KEY, "name" TEXT, "description" TEXT, "isActive" INTEGER,
        "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "Product" (
        "id" INTEGER PRIMARY KEY, "name" TEXT, "sku" TEXT, "barcode" TEXT, "hsnCode" TEXT,
        "description" TEXT, "categoryId" INTEGER, "unit" TEXT,
        "purchasePricePaise" INTEGER, "sellingPricePaise" INTEGER,
        "wholesalePricePaise" INTEGER, "wholesaleGstMode" TEXT,
        "retailPricePaise" INTEGER, "retailGstMode" TEXT,
        "mrpPaise" INTEGER, "gstBps" INTEGER, "stockMilli" INTEGER, "minStockMilli" INTEGER,
        "isActive" INTEGER, "createdByUserId" INTEGER, "updatedByUserId" INTEGER,
        "createdByName" TEXT, "updatedByName" TEXT, "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "Customer" (
        "id" INTEGER PRIMARY KEY, "name" TEXT, "contactPerson" TEXT, "phone" TEXT, "email" TEXT,
        "gstin" TEXT, "address" TEXT, "city" TEXT, "stateName" TEXT, "stateCode" TEXT, "pincode" TEXT,
        "openingBalancePaise" INTEGER, "creditLimitPaise" INTEGER, "defaultPriceType" TEXT,
        "notes" TEXT, "isActive" INTEGER, "createdByUserId" INTEGER, "updatedByUserId" INTEGER,
        "createdByName" TEXT, "updatedByName" TEXT, "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "Supplier" (
        "id" INTEGER PRIMARY KEY, "name" TEXT, "contactPerson" TEXT, "phone" TEXT, "email" TEXT,
        "gstin" TEXT, "address" TEXT, "city" TEXT, "stateName" TEXT, "stateCode" TEXT, "pincode" TEXT,
        "openingBalancePaise" INTEGER, "notes" TEXT, "isActive" INTEGER, "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "SalesInvoice" (
        "id" INTEGER PRIMARY KEY, "invoiceNumber" TEXT, "invoiceDate" INTEGER, "dueDate" INTEGER,
        "status" TEXT, "paymentStatus" TEXT, "supplyType" TEXT, "priceType" TEXT,
        "customerId" INTEGER, "customerName" TEXT, "customerPhone" TEXT, "customerGstin" TEXT,
        "customerAddress" TEXT, "customerStateName" TEXT, "customerStateCode" TEXT,
        "businessNameSnapshot" TEXT, "businessGstinSnapshot" TEXT, "businessAddressSnapshot" TEXT,
        "businessStateCodeSnapshot" TEXT, "subtotalPaise" INTEGER, "discountPaise" INTEGER,
        "taxablePaise" INTEGER, "cgstPaise" INTEGER, "sgstPaise" INTEGER, "igstPaise" INTEGER,
        "totalTaxPaise" INTEGER, "roundOffPaise" INTEGER, "grandTotalPaise" INTEGER,
        "paidPaise" INTEGER, "balancePaise" INTEGER, "notes" TEXT, "terms" TEXT,
        "cancellationReason" TEXT, "cancelledAt" INTEGER, "createdByUserId" INTEGER,
        "updatedByUserId" INTEGER, "createdByName" TEXT, "updatedByName" TEXT,
        "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "SalesInvoiceItem" (
        "id" INTEGER PRIMARY KEY, "invoiceId" INTEGER, "productId" INTEGER, "productName" TEXT,
        "sku" TEXT, "hsnCode" TEXT, "unit" TEXT, "qtyMilli" INTEGER, "unitPricePaise" INTEGER,
        "priceTypeSnapshot" TEXT, "gstModeSnapshot" TEXT, "listPricePaiseSnapshot" INTEGER,
        "isPriceOverridden" INTEGER, "discountBps" INTEGER, "discountPaise" INTEGER,
        "taxablePaise" INTEGER, "gstBps" INTEGER, "cgstPaise" INTEGER, "sgstPaise" INTEGER,
        "igstPaise" INTEGER, "totalTaxPaise" INTEGER, "lineTotalPaise" INTEGER,
        "costPricePaiseSnapshot" INTEGER
      );
      CREATE TABLE "Purchase" (
        "id" INTEGER PRIMARY KEY, "purchaseNumber" TEXT, "supplierInvoiceNo" TEXT, "purchaseDate" INTEGER,
        "dueDate" INTEGER, "status" TEXT, "paymentStatus" TEXT, "supplyType" TEXT, "supplierId" INTEGER,
        "supplierName" TEXT, "supplierGstin" TEXT, "supplierAddress" TEXT, "supplierStateCode" TEXT,
        "subtotalPaise" INTEGER, "discountPaise" INTEGER, "taxablePaise" INTEGER, "cgstPaise" INTEGER,
        "sgstPaise" INTEGER, "igstPaise" INTEGER, "totalTaxPaise" INTEGER, "roundOffPaise" INTEGER,
        "grandTotalPaise" INTEGER, "paidPaise" INTEGER, "balancePaise" INTEGER, "notes" TEXT,
        "cancellationReason" TEXT, "cancelledAt" INTEGER, "createdByUserId" INTEGER, "updatedByUserId" INTEGER,
        "createdByName" TEXT, "updatedByName" TEXT, "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "PurchaseItem" (
        "id" INTEGER PRIMARY KEY, "purchaseId" INTEGER, "productId" INTEGER, "productName" TEXT,
        "sku" TEXT, "hsnCode" TEXT, "unit" TEXT, "qtyMilli" INTEGER, "unitCostPaise" INTEGER,
        "discountPaise" INTEGER, "taxablePaise" INTEGER, "gstBps" INTEGER, "cgstPaise" INTEGER,
        "sgstPaise" INTEGER, "igstPaise" INTEGER, "totalTaxPaise" INTEGER, "lineTotalPaise" INTEGER
      );
      CREATE TABLE "StockMovement" (
        "id" INTEGER PRIMARY KEY, "productId" INTEGER, "movementType" TEXT, "qtyChangeMilli" INTEGER,
        "beforeMilli" INTEGER, "afterMilli" INTEGER, "unitCostPaise" INTEGER, "referenceType" TEXT,
        "referenceId" INTEGER, "referenceNumber" TEXT, "reason" TEXT, "createdAt" INTEGER
      );
      CREATE TABLE "Payment" (
        "id" INTEGER PRIMARY KEY, "receiptNumber" TEXT, "partyType" TEXT, "direction" TEXT,
        "customerId" INTEGER, "supplierId" INTEGER, "paymentDate" INTEGER, "amountPaise" INTEGER,
        "paymentMode" TEXT, "referenceNo" TEXT, "notes" TEXT, "status" TEXT, "voidReason" TEXT,
        "voidedAt" INTEGER, "createdByUserId" INTEGER, "createdByName" TEXT, "createdAt" INTEGER,
        "updatedAt" INTEGER
      );
      CREATE TABLE "PaymentAllocation" (
        "id" INTEGER PRIMARY KEY, "paymentId" INTEGER, "invoiceId" INTEGER, "purchaseId" INTEGER,
        "allocatedPaise" INTEGER, "createdAt" INTEGER
      );
      CREATE TABLE "Expense" (
        "id" INTEGER PRIMARY KEY, "expenseNumber" TEXT, "expenseDate" INTEGER, "category" TEXT,
        "title" TEXT, "vendorName" TEXT, "amountPaise" INTEGER, "gstPaise" INTEGER, "totalPaise" INTEGER,
        "paymentMode" TEXT, "referenceNo" TEXT, "notes" TEXT, "status" TEXT, "voidReason" TEXT,
        "createdAt" INTEGER, "updatedAt" INTEGER
      );
      CREATE TABLE "BackupLog" (
        "id" INTEGER PRIMARY KEY, "fileName" TEXT, "filePath" TEXT, "sizeBytes" INTEGER,
        "type" TEXT, "notes" TEXT, "createdAt" INTEGER
      );
    `);

    const nowMs = Date.UTC(2026, 11, 20, 10, 0, 0);
    sqlite.exec(`
      INSERT INTO "BusinessSettings" VALUES (
        1, 'GARUDA PACKS', '', 'Packaging', '33ABCDE1234F1Z5', '', 'Tamil Nadu', '33', 'Chennai', 'Chennai',
        '600001', '9876543210', '', '', '', '', '', '', '', '',
        'INV', 2, 'PUR', 2, 'PAY', 2, 'EXP', 2, 4, 'A4_GST', 'Terms', 'Thanks',
        1, 0, 0, 0, 10, ${nowMs}
      );
      INSERT INTO "User" VALUES (5, 'owner', 'scrypt$16384$8$1$salt$hash', 'Shop Owner', 'ADMIN', 1, ${nowMs}, ${nowMs}, ${nowMs});
      INSERT INTO "Category" VALUES (10, 'Areca Plates', 'Eco plates', 1, ${nowMs}, ${nowMs});
      INSERT INTO "Category" VALUES (11, 'Foil Covers', '', 1, ${nowMs}, ${nowMs});
      INSERT INTO "Product" VALUES (
        101, 'Areca Plate 12 inch', 'ARECA-12', '', '4823', '', 10, 'PACK',
        7500, 10000, 10000, 'INCLUSIVE', NULL, 'EXCLUSIVE', NULL, 1800, 25000, 5000,
        1, 5, 5, 'Shop Owner', 'Shop Owner', ${nowMs}, ${nowMs}
      );
      INSERT INTO "Product" VALUES (
        102, 'Foil Cover 4x6', 'FOIL-4X6', '', '7607', '', 11, 'KG',
        23800, 28000, 28000, 'INCLUSIVE', 32000, 'INCLUSIVE', NULL, 1800, 15000, 3000,
        1, 5, 5, 'Shop Owner', 'Shop Owner', ${nowMs}, ${nowMs}
      );
      INSERT INTO "Customer" VALUES (
        20, 'Walk-in Retail Customer', '', '', '', '', '', '', 'Tamil Nadu', '33', '',
        0, NULL, 'RETAIL', '', 1, 5, 5, 'Shop Owner', 'Shop Owner', ${nowMs}, ${nowMs}
      );
      INSERT INTO "Customer" VALUES (
        21, 'Sri Murugan Sweets', '', '9840011223', '', '', '', 'Madurai', 'Tamil Nadu', '33', '',
        15000, NULL, 'WHOLESALE', '', 1, 5, 5, 'Shop Owner', 'Shop Owner', ${nowMs}, ${nowMs}
      );
      INSERT INTO "Supplier" VALUES (1, 'Internal Stock Procurement', '', '', '', '', '', '', 'Tamil Nadu', '33', '', 0, '', 0, ${nowMs}, ${nowMs});
      INSERT INTO "SalesInvoice" VALUES (
        30, 'INV/2026-27/0001', ${nowMs}, NULL, 'FINALIZED', 'PARTIAL', 'INTRA_STATE', 'WHOLESALE',
        21, 'Sri Murugan Sweets', '9840011223', '', '', 'Tamil Nadu', '33',
        'GARUDA PACKS', '33ABCDE1234F1Z5', 'Chennai', '33',
        100000, 0, 84746, 7627, 7627, 0, 15254, 0, 100000, 40000, 60000, '', 'Terms',
        NULL, NULL, 5, 5, 'Shop Owner', 'Shop Owner', ${nowMs}, ${nowMs}
      );
      INSERT INTO "SalesInvoiceItem" VALUES (
        40, 30, 101, 'Areca Plate 12 inch', 'ARECA-12', '4823', 'PACK', 10000, 10000,
        'WHOLESALE', 'INCLUSIVE', 10000, 0, 0, 0, 84746, 1800, 7627, 7627, 0, 15254, 100000, 7500
      );
      INSERT INTO "Payment" VALUES (
        50, 'PAY/2026-27/0001', 'CUSTOMER', 'RECEIVED', 21, NULL, ${nowMs}, 40000,
        'UPI', 'UPI-REF-1', '', 'ACTIVE', NULL, NULL, 5, 'Shop Owner', ${nowMs}, ${nowMs}
      );
      INSERT INTO "PaymentAllocation" VALUES (60, 50, 30, NULL, 40000, ${nowMs});
      INSERT INTO "StockMovement" VALUES (
        70, 101, 'SALE_OUT', -10000, 35000, 25000, 7500, 'INVOICE', 30, 'INV/2026-27/0001', 'Sold', ${nowMs}
      );
    `);
    sqlite.close();
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp cleanup
    }
  });

  it('supports dryRun without writing to PostgreSQL, then copies all SQLite tables cleanly in FK order, resets sequences, and verifies exact counts & money totals', async () => {
    const prisma = await initDatabaseClient(pgKey);
    await runEmbeddedMigrations(prisma, migrationsDir);

    const dryReport = await copySqliteToPostgres({
      sqlitePath: sqliteFile,
      prisma,
      dryRun: true,
    });
    expect(dryReport.dryRun).toBe(true);
    expect(dryReport.totalSqliteRows).toBeGreaterThan(0);
    expect(dryReport.totalPostgresRows).toBe(0);
    expect(dryReport.moneyTotalsSummary.invoiceGrandTotalPaiseSum).toBe('100000');

    const report = await copySqliteToPostgres({
      sqlitePath: sqliteFile,
      prisma,
    });
    expect(report.dryRun).toBe(false);

    expect(report.allCountsMatch).toBe(true);
    expect(report.allMoneySumsMatch).toBe(true);
    expect(report.sequencesVerified).toBe(true);
    expect(report.totalSqliteRows).toBe(report.totalPostgresRows);
    expect(report.moneyTotalsSummary).toEqual({
      productPurchasePaiseSum: '31300',
      productWholesalePaiseSum: '38000',
      productRetailPaiseSum: '32000',
      productStockMilliSum: '40000',
      invoiceGrandTotalPaiseSum: '100000',
      invoicePaidPaiseSum: '40000',
      invoiceBalancePaiseSum: '60000',
      purchaseGrandTotalPaiseSum: '0',
      paymentAmountPaiseSum: '40000',
      expenseTotalPaiseSum: '0',
    });

    // Refuses to overwrite non-empty target unless clearTargetBeforeCopy: true
    await expect(
      copySqliteToPostgres({ sqlitePath: sqliteFile, prisma }),
    ).rejects.toThrow(/not empty/i);

    // Sequences must advance cleanly past copied max IDs (Category > 11, Product > 102, Invoice > 30)
    const newCat = await categoryService.create({ name: 'After Copy Cat', description: '' });
    expect(newCat.id).toBeGreaterThan(11);

    const newProd = await productService.create({
      name: 'Post Copy Spoon',
      sku: 'POST-SPOON-1',
      barcode: '',
      hsnCode: '',
      description: '',
      categoryId: newCat.id,
      unit: 'PACK',
      purchasePricePaise: 3000,
      wholesalePricePaise: 4500,
      gstBps: 1800,
      stockMilli: 20000,
      minStockMilli: 2000,
    });
    expect(newProd.id).toBeGreaterThan(102);

    const nextInv = await invoiceService.save({
      finalize: true,
      customerId: 21,
      invoiceDate: '2026-12-27',
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId: newProd.id,
          qtyMilli: 1000,
          unitPricePaise: 4500,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });
    expect(nextInv.id).toBeGreaterThan(30);
    expect(nextInv.invoiceNumber).toMatch(/INV\/\d{4}-\d{2}\/0002$/);
  });
});
