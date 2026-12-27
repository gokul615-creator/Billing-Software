import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PrismaClient } from '@prisma/client';
import { resetPostgresIdentitySequences } from '../../electron/services/backup.service';

export interface CopyTableVerification {
  table: string;
  sqliteCount: number;
  postgresCount: number;
  moneySumsMatch: boolean;
  details?: string;
}

export interface SqliteToPostgresCopyReport {
  dryRun: boolean;
  sourceSqlitePath: string;
  targetDatabaseName: string;
  tables: CopyTableVerification[];
  totalSqliteRows: number;
  totalPostgresRows: number;
  allCountsMatch: boolean;
  allMoneySumsMatch: boolean;
  sequencesVerified: boolean;
  moneyTotalsSummary: {
    productPurchasePaiseSum: string;
    productWholesalePaiseSum: string;
    productRetailPaiseSum: string;
    productStockMilliSum: string;
    invoiceGrandTotalPaiseSum: string;
    invoicePaidPaiseSum: string;
    invoiceBalancePaiseSum: string;
    purchaseGrandTotalPaiseSum: string;
    paymentAmountPaiseSum: string;
    expenseTotalPaiseSum: string;
  };
}

type SqliteRow = Record<string, unknown>;

function readSqliteTable(sqlite: DatabaseSync, tableName: string): SqliteRow[] {
  const exists = sqlite
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(tableName);
  if (!exists) return [];
  return sqlite.prepare(`SELECT * FROM "${tableName}" ORDER BY id ASC`).all() as SqliteRow[];
}

function toBigInt(val: unknown, fallback = 0n): bigint {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'bigint') return val;
  if (typeof val === 'number') return BigInt(Math.trunc(val));
  if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) return BigInt(val.trim());
  throw new Error(`Invalid integer value in SQLite export: ${String(val)}`);
}

function toNullableBigInt(val: unknown): bigint | null {
  if (val === null || val === undefined) return null;
  return toBigInt(val);
}

function toDate(val: unknown, fallback = new Date()): Date {
  if (val === null || val === undefined || val === '') return fallback;
  if (val instanceof Date) return val;
  if (typeof val === 'bigint') return new Date(Number(val));
  if (typeof val === 'number') return new Date(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d+$/.test(trimmed)) {
      return new Date(Number(trimmed));
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  throw new Error(`Invalid date value in SQLite export: ${String(val)}`);
}

function toNullableDate(val: unknown): Date | null {
  if (val === null || val === undefined || val === '') return null;
  return toDate(val);
}

function toBool(val: unknown, fallback = false): boolean {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number' || typeof val === 'bigint') return Number(val) !== 0;
  return val === 'true' || val === '1';
}

function toNullableInt(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  return Number(val);
}

function sumBigIntField(rows: SqliteRow[], field: string): bigint {
  return rows.reduce((acc, r) => acc + toBigInt(r[field], 0n), 0n);
}

export async function copySqliteToPostgres(options: {
  sqlitePath: string;
  prisma: PrismaClient;
  clearTargetBeforeCopy?: boolean;
  dryRun?: boolean;
}): Promise<SqliteToPostgresCopyReport> {
  const resolvedSqlitePath = path.resolve(options.sqlitePath);
  if (!fs.existsSync(resolvedSqlitePath) || !fs.statSync(resolvedSqlitePath).isFile()) {
    throw new Error(`SQLite source database not found at: ${resolvedSqlitePath}`);
  }

  // Open SQLite strictly read-only so source data is never altered
  const sqlite = new DatabaseSync(resolvedSqlitePath, { readOnly: true });

  try {
    const businessSettings = readSqliteTable(sqlite, 'BusinessSettings');
    const users = readSqliteTable(sqlite, 'User');
    const userSessions = readSqliteTable(sqlite, 'UserSession');
    const categories = readSqliteTable(sqlite, 'Category');
    const products = readSqliteTable(sqlite, 'Product');
    const customers = readSqliteTable(sqlite, 'Customer');
    const suppliers = readSqliteTable(sqlite, 'Supplier');
    const salesInvoices = readSqliteTable(sqlite, 'SalesInvoice');
    const salesInvoiceItems = readSqliteTable(sqlite, 'SalesInvoiceItem');
    const purchases = readSqliteTable(sqlite, 'Purchase');
    const purchaseItems = readSqliteTable(sqlite, 'PurchaseItem');
    const stockMovements = readSqliteTable(sqlite, 'StockMovement');
    const payments = readSqliteTable(sqlite, 'Payment');
    const paymentAllocations = readSqliteTable(sqlite, 'PaymentAllocation');
    const expenses = readSqliteTable(sqlite, 'Expense');
    const backupLogs = readSqliteTable(sqlite, 'BackupLog');

    const prisma = options.prisma;

    if (options.dryRun) {
      if (!options.clearTargetBeforeCopy) {
        const [existingProds, existingInvoices, existingUsers] = await Promise.all([
          prisma.product.count(),
          prisma.salesInvoice.count(),
          prisma.user.count(),
        ]);
        if (existingProds > 0 || existingInvoices > 0 || existingUsers > 0) {
          throw new Error(
            'Target PostgreSQL database is not empty. Pass clearTargetBeforeCopy: true to replace existing data.',
          );
        }
      }

      const [
        pgSettingsCount,
        pgUsersCount,
        pgUserSessionsCount,
        pgCategoriesCount,
        pgProductsCount,
        pgCustomersCount,
        pgSuppliersCount,
        pgInvoicesCount,
        pgInvoiceItemsCount,
        pgPurchasesCount,
        pgPurchaseItemsCount,
        pgMovementsCount,
        pgPaymentsCount,
        pgAllocationsCount,
        pgExpensesCount,
        pgBackupLogsCount,
        dbNameRows,
      ] = await Promise.all([
        prisma.businessSettings.count(),
        prisma.user.count(),
        prisma.userSession.count(),
        prisma.category.count(),
        prisma.product.count(),
        prisma.customer.count(),
        prisma.supplier.count(),
        prisma.salesInvoice.count(),
        prisma.salesInvoiceItem.count(),
        prisma.purchase.count(),
        prisma.purchaseItem.count(),
        prisma.stockMovement.count(),
        prisma.payment.count(),
        prisma.paymentAllocation.count(),
        prisma.expense.count(),
        prisma.backupLog.count(),
        prisma.$queryRawUnsafe<Array<{ db: string }>>('SELECT current_database() AS db'),
      ]);

      const tables: CopyTableVerification[] = [
        { table: 'BusinessSettings', sqliteCount: businessSettings.length, postgresCount: pgSettingsCount, moneySumsMatch: true },
        { table: 'User', sqliteCount: users.length, postgresCount: pgUsersCount, moneySumsMatch: true },
        { table: 'UserSession', sqliteCount: userSessions.length, postgresCount: pgUserSessionsCount, moneySumsMatch: true },
        { table: 'Category', sqliteCount: categories.length, postgresCount: pgCategoriesCount, moneySumsMatch: true },
        { table: 'Product', sqliteCount: products.length, postgresCount: pgProductsCount, moneySumsMatch: true },
        { table: 'Customer', sqliteCount: customers.length, postgresCount: pgCustomersCount, moneySumsMatch: true },
        { table: 'Supplier', sqliteCount: suppliers.length, postgresCount: pgSuppliersCount, moneySumsMatch: true },
        { table: 'SalesInvoice', sqliteCount: salesInvoices.length, postgresCount: pgInvoicesCount, moneySumsMatch: true },
        { table: 'SalesInvoiceItem', sqliteCount: salesInvoiceItems.length, postgresCount: pgInvoiceItemsCount, moneySumsMatch: true },
        { table: 'Purchase', sqliteCount: purchases.length, postgresCount: pgPurchasesCount, moneySumsMatch: true },
        { table: 'PurchaseItem', sqliteCount: purchaseItems.length, postgresCount: pgPurchaseItemsCount, moneySumsMatch: true },
        { table: 'StockMovement', sqliteCount: stockMovements.length, postgresCount: pgMovementsCount, moneySumsMatch: true },
        { table: 'Payment', sqliteCount: payments.length, postgresCount: pgPaymentsCount, moneySumsMatch: true },
        { table: 'PaymentAllocation', sqliteCount: paymentAllocations.length, postgresCount: pgAllocationsCount, moneySumsMatch: true },
        { table: 'Expense', sqliteCount: expenses.length, postgresCount: pgExpensesCount, moneySumsMatch: true },
        { table: 'BackupLog', sqliteCount: backupLogs.length, postgresCount: pgBackupLogsCount, moneySumsMatch: true },
      ];

      const totalSqliteRows = tables.reduce((s, t) => s + t.sqliteCount, 0);
      const totalPostgresRows = tables.reduce((s, t) => s + t.postgresCount, 0);

      return {
        dryRun: true,
        sourceSqlitePath: resolvedSqlitePath,
        targetDatabaseName: dbNameRows[0]?.db ?? 'unknown',
        tables,
        totalSqliteRows,
        totalPostgresRows,
        allCountsMatch: tables.every((t) => t.sqliteCount === t.postgresCount),
        allMoneySumsMatch: true,
        sequencesVerified: false,
        moneyTotalsSummary: {
          productPurchasePaiseSum: sumBigIntField(products, 'purchasePricePaise').toString(),
          productWholesalePaiseSum: sumBigIntField(products, 'wholesalePricePaise').toString(),
          productRetailPaiseSum: sumBigIntField(products, 'retailPricePaise').toString(),
          productStockMilliSum: sumBigIntField(products, 'stockMilli').toString(),
          invoiceGrandTotalPaiseSum: sumBigIntField(salesInvoices, 'grandTotalPaise').toString(),
          invoicePaidPaiseSum: sumBigIntField(salesInvoices, 'paidPaise').toString(),
          invoiceBalancePaiseSum: sumBigIntField(salesInvoices, 'balancePaise').toString(),
          purchaseGrandTotalPaiseSum: sumBigIntField(purchases, 'grandTotalPaise').toString(),
          paymentAmountPaiseSum: sumBigIntField(payments, 'amountPaise').toString(),
          expenseTotalPaiseSum: sumBigIntField(expenses, 'totalPaise').toString(),
        },
      };
    }

    await prisma.$transaction(
      async (tx) => {
        if (!options.clearTargetBeforeCopy) {
          const [existingProds, existingInvoices, existingUsers] = await Promise.all([
            tx.product.count(),
            tx.salesInvoice.count(),
            tx.user.count(),
          ]);
          if (existingProds > 0 || existingInvoices > 0 || existingUsers > 0) {
            throw new Error(
              'Target PostgreSQL database is not empty. Pass clearTargetBeforeCopy: true to replace existing data.',
            );
          }
        }

        // Clear target tables in reverse FK order before copying
        await tx.paymentAllocation.deleteMany();
        await tx.payment.deleteMany();
        await tx.stockMovement.deleteMany();
        await tx.purchaseItem.deleteMany();
        await tx.purchase.deleteMany();
        await tx.salesInvoiceItem.deleteMany();
        await tx.salesInvoice.deleteMany();
        await tx.expense.deleteMany();
        await tx.backupLog.deleteMany();
        await tx.product.deleteMany();
        await tx.category.deleteMany();
        await tx.customer.deleteMany();
        await tx.supplier.deleteMany();
        await tx.userSession.deleteMany();
        await tx.user.deleteMany();
        await tx.businessSettings.deleteMany();

        // Insert in strict forward FK order preserving IDs
        if (businessSettings.length > 0) {
          await tx.businessSettings.createMany({
            data: businessSettings.map((r) => ({
              id: Number(r.id),
              businessName: String(r.businessName ?? 'GARUDA PACKS'),
              legalName: String(r.legalName ?? ''),
              tagline: String(r.tagline ?? ''),
              gstin: String(r.gstin ?? ''),
              pan: String(r.pan ?? ''),
              stateName: String(r.stateName ?? 'Tamil Nadu'),
              stateCode: String(r.stateCode ?? '33'),
              address: String(r.address ?? ''),
              city: String(r.city ?? ''),
              pincode: String(r.pincode ?? ''),
              phone: String(r.phone ?? ''),
              email: String(r.email ?? ''),
              website: String(r.website ?? ''),
              logoDataUrl: String(r.logoDataUrl ?? ''),
              bankName: String(r.bankName ?? ''),
              bankAccountNumber: String(r.bankAccountNumber ?? ''),
              bankIfsc: String(r.bankIfsc ?? ''),
              bankBranch: String(r.bankBranch ?? ''),
              upiId: String(r.upiId ?? ''),
              invoicePrefix: String(r.invoicePrefix ?? 'INV'),
              nextInvoiceNumber: Number(r.nextInvoiceNumber ?? 1),
              purchasePrefix: String(r.purchasePrefix ?? 'PUR'),
              nextPurchaseNumber: Number(r.nextPurchaseNumber ?? 1),
              paymentPrefix: String(r.paymentPrefix ?? 'PAY'),
              nextPaymentNumber: Number(r.nextPaymentNumber ?? 1),
              expensePrefix: String(r.expensePrefix ?? 'EXP'),
              nextExpenseNumber: Number(r.nextExpenseNumber ?? 1),
              financialYearStartMonth: Number(r.financialYearStartMonth ?? 4),
              defaultInvoiceFormat: String(r.defaultInvoiceFormat ?? 'A4_GST'),
              defaultTerms: String(r.defaultTerms ?? ''),
              invoiceFooterNote: String(r.invoiceFooterNote ?? ''),
              enableRoundOff: toBool(r.enableRoundOff, true),
              allowNegativeStock: toBool(r.allowNegativeStock, false),
              allowEmployeePriceOverride: toBool(r.allowEmployeePriceOverride, false),
              autoBackupOnExit: toBool(r.autoBackupOnExit, false),
              backupRetentionCount: Number(r.backupRetentionCount ?? 10),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (users.length > 0) {
          await tx.user.createMany({
            data: users.map((r) => ({
              id: Number(r.id),
              username: String(r.username),
              passwordHash: String(r.passwordHash),
              displayName: String(r.displayName ?? ''),
              role: String(r.role ?? 'EMPLOYEE'),
              isActive: toBool(r.isActive, true),
              lastLoginAt: toNullableDate(r.lastLoginAt),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (userSessions.length > 0) {
          await tx.userSession.createMany({
            data: userSessions.map((r) => ({
              id: Number(r.id),
              tokenHash: String(r.tokenHash),
              userId: Number(r.userId),
              clientType: String(r.clientType ?? 'DESKTOP'),
              expiresAt: toDate(r.expiresAt),
              revokedAt: toNullableDate(r.revokedAt),
              lastSeenAt: toDate(r.lastSeenAt),
              createdAt: toDate(r.createdAt),
            })),
          });
        }

        if (categories.length > 0) {
          await tx.category.createMany({
            data: categories.map((r) => ({
              id: Number(r.id),
              name: String(r.name),
              description: String(r.description ?? ''),
              isActive: toBool(r.isActive, true),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (products.length > 0) {
          await tx.product.createMany({
            data: products.map((r) => ({
              id: Number(r.id),
              name: String(r.name),
              sku: String(r.sku),
              barcode: String(r.barcode ?? ''),
              hsnCode: String(r.hsnCode ?? ''),
              description: String(r.description ?? ''),
              categoryId: toNullableInt(r.categoryId),
              unit: String(r.unit ?? 'PCS'),
              purchasePricePaise: toBigInt(r.purchasePricePaise, 0n),
              sellingPricePaise: toBigInt(r.sellingPricePaise, 0n),
              wholesalePricePaise: toNullableBigInt(r.wholesalePricePaise),
              wholesaleGstMode: String(r.wholesaleGstMode ?? 'EXCLUSIVE'),
              retailPricePaise: toNullableBigInt(r.retailPricePaise),
              retailGstMode: String(r.retailGstMode ?? 'EXCLUSIVE'),
              mrpPaise: toNullableBigInt(r.mrpPaise),
              gstBps: Number(r.gstBps ?? 1800),
              stockMilli: Number(r.stockMilli ?? 0),
              minStockMilli: Number(r.minStockMilli ?? 5000),
              isActive: toBool(r.isActive, true),
              createdByUserId: toNullableInt(r.createdByUserId),
              updatedByUserId: toNullableInt(r.updatedByUserId),
              createdByName: String(r.createdByName ?? ''),
              updatedByName: String(r.updatedByName ?? ''),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (customers.length > 0) {
          await tx.customer.createMany({
            data: customers.map((r) => ({
              id: Number(r.id),
              name: String(r.name),
              contactPerson: String(r.contactPerson ?? ''),
              phone: String(r.phone ?? ''),
              email: String(r.email ?? ''),
              gstin: String(r.gstin ?? ''),
              address: String(r.address ?? ''),
              city: String(r.city ?? ''),
              stateName: String(r.stateName ?? ''),
              stateCode: String(r.stateCode ?? ''),
              pincode: String(r.pincode ?? ''),
              openingBalancePaise: toBigInt(r.openingBalancePaise, 0n),
              creditLimitPaise: toNullableBigInt(r.creditLimitPaise),
              defaultPriceType: String(r.defaultPriceType ?? 'WHOLESALE'),
              notes: String(r.notes ?? ''),
              isActive: toBool(r.isActive, true),
              createdByUserId: toNullableInt(r.createdByUserId),
              updatedByUserId: toNullableInt(r.updatedByUserId),
              createdByName: String(r.createdByName ?? ''),
              updatedByName: String(r.updatedByName ?? ''),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (suppliers.length > 0) {
          await tx.supplier.createMany({
            data: suppliers.map((r) => ({
              id: Number(r.id),
              name: String(r.name),
              contactPerson: String(r.contactPerson ?? ''),
              phone: String(r.phone ?? ''),
              email: String(r.email ?? ''),
              gstin: String(r.gstin ?? ''),
              address: String(r.address ?? ''),
              city: String(r.city ?? ''),
              stateName: String(r.stateName ?? ''),
              stateCode: String(r.stateCode ?? ''),
              pincode: String(r.pincode ?? ''),
              openingBalancePaise: toBigInt(r.openingBalancePaise, 0n),
              notes: String(r.notes ?? ''),
              isActive: toBool(r.isActive, true),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (salesInvoices.length > 0) {
          await tx.salesInvoice.createMany({
            data: salesInvoices.map((r) => ({
              id: Number(r.id),
              invoiceNumber: String(r.invoiceNumber),
              invoiceDate: toDate(r.invoiceDate),
              dueDate: toNullableDate(r.dueDate),
              status: String(r.status ?? 'FINALIZED'),
              paymentStatus: String(r.paymentStatus ?? 'UNPAID'),
              supplyType: String(r.supplyType ?? 'INTRA_STATE'),
              priceType: String(r.priceType ?? 'WHOLESALE'),
              customerId: Number(r.customerId),
              customerName: String(r.customerName),
              customerPhone: String(r.customerPhone ?? ''),
              customerGstin: String(r.customerGstin ?? ''),
              customerAddress: String(r.customerAddress ?? ''),
              customerStateName: String(r.customerStateName ?? ''),
              customerStateCode: String(r.customerStateCode ?? ''),
              businessNameSnapshot: String(r.businessNameSnapshot ?? ''),
              businessGstinSnapshot: String(r.businessGstinSnapshot ?? ''),
              businessAddressSnapshot: String(r.businessAddressSnapshot ?? ''),
              businessStateCodeSnapshot: String(r.businessStateCodeSnapshot ?? ''),
              subtotalPaise: toBigInt(r.subtotalPaise, 0n),
              discountPaise: toBigInt(r.discountPaise, 0n),
              taxablePaise: toBigInt(r.taxablePaise, 0n),
              cgstPaise: toBigInt(r.cgstPaise, 0n),
              sgstPaise: toBigInt(r.sgstPaise, 0n),
              igstPaise: toBigInt(r.igstPaise, 0n),
              totalTaxPaise: toBigInt(r.totalTaxPaise, 0n),
              roundOffPaise: toBigInt(r.roundOffPaise, 0n),
              grandTotalPaise: toBigInt(r.grandTotalPaise, 0n),
              paidPaise: toBigInt(r.paidPaise, 0n),
              balancePaise: toBigInt(r.balancePaise, 0n),
              notes: String(r.notes ?? ''),
              terms: String(r.terms ?? ''),
              cancellationReason: r.cancellationReason ? String(r.cancellationReason) : null,
              cancelledAt: toNullableDate(r.cancelledAt),
              createdByUserId: toNullableInt(r.createdByUserId),
              updatedByUserId: toNullableInt(r.updatedByUserId),
              createdByName: String(r.createdByName ?? ''),
              updatedByName: String(r.updatedByName ?? ''),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (salesInvoiceItems.length > 0) {
          await tx.salesInvoiceItem.createMany({
            data: salesInvoiceItems.map((r) => ({
              id: Number(r.id),
              invoiceId: Number(r.invoiceId),
              productId: Number(r.productId),
              productName: String(r.productName),
              sku: String(r.sku),
              hsnCode: String(r.hsnCode ?? ''),
              unit: String(r.unit ?? 'PCS'),
              qtyMilli: Number(r.qtyMilli),
              unitPricePaise: toBigInt(r.unitPricePaise, 0n),
              priceTypeSnapshot: String(r.priceTypeSnapshot ?? 'WHOLESALE'),
              gstModeSnapshot: String(r.gstModeSnapshot ?? 'EXCLUSIVE'),
              listPricePaiseSnapshot: toNullableBigInt(r.listPricePaiseSnapshot),
              isPriceOverridden: toBool(r.isPriceOverridden, false),
              discountBps: Number(r.discountBps ?? 0),
              discountPaise: toBigInt(r.discountPaise, 0n),
              taxablePaise: toBigInt(r.taxablePaise, 0n),
              gstBps: Number(r.gstBps),
              cgstPaise: toBigInt(r.cgstPaise, 0n),
              sgstPaise: toBigInt(r.sgstPaise, 0n),
              igstPaise: toBigInt(r.igstPaise, 0n),
              totalTaxPaise: toBigInt(r.totalTaxPaise, 0n),
              lineTotalPaise: toBigInt(r.lineTotalPaise, 0n),
              costPricePaiseSnapshot: toBigInt(r.costPricePaiseSnapshot, 0n),
            })),
          });
        }

        if (purchases.length > 0) {
          await tx.purchase.createMany({
            data: purchases.map((r) => ({
              id: Number(r.id),
              purchaseNumber: String(r.purchaseNumber),
              supplierInvoiceNo: String(r.supplierInvoiceNo ?? ''),
              purchaseDate: toDate(r.purchaseDate),
              dueDate: toNullableDate(r.dueDate),
              status: String(r.status ?? 'RECEIVED'),
              paymentStatus: String(r.paymentStatus ?? 'UNPAID'),
              supplyType: String(r.supplyType ?? 'INTRA_STATE'),
              supplierId: Number(r.supplierId),
              supplierName: String(r.supplierName),
              supplierGstin: String(r.supplierGstin ?? ''),
              supplierAddress: String(r.supplierAddress ?? ''),
              supplierStateCode: String(r.supplierStateCode ?? ''),
              subtotalPaise: toBigInt(r.subtotalPaise, 0n),
              discountPaise: toBigInt(r.discountPaise, 0n),
              taxablePaise: toBigInt(r.taxablePaise, 0n),
              cgstPaise: toBigInt(r.cgstPaise, 0n),
              sgstPaise: toBigInt(r.sgstPaise, 0n),
              igstPaise: toBigInt(r.igstPaise, 0n),
              totalTaxPaise: toBigInt(r.totalTaxPaise, 0n),
              roundOffPaise: toBigInt(r.roundOffPaise, 0n),
              grandTotalPaise: toBigInt(r.grandTotalPaise, 0n),
              paidPaise: toBigInt(r.paidPaise, 0n),
              balancePaise: toBigInt(r.balancePaise, 0n),
              notes: String(r.notes ?? ''),
              cancellationReason: r.cancellationReason ? String(r.cancellationReason) : null,
              cancelledAt: toNullableDate(r.cancelledAt),
              createdByUserId: toNullableInt(r.createdByUserId),
              updatedByUserId: toNullableInt(r.updatedByUserId),
              createdByName: String(r.createdByName ?? ''),
              updatedByName: String(r.updatedByName ?? ''),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (purchaseItems.length > 0) {
          await tx.purchaseItem.createMany({
            data: purchaseItems.map((r) => ({
              id: Number(r.id),
              purchaseId: Number(r.purchaseId),
              productId: Number(r.productId),
              productName: String(r.productName),
              sku: String(r.sku),
              hsnCode: String(r.hsnCode ?? ''),
              unit: String(r.unit ?? 'PCS'),
              qtyMilli: Number(r.qtyMilli),
              unitCostPaise: toBigInt(r.unitCostPaise, 0n),
              discountPaise: toBigInt(r.discountPaise, 0n),
              taxablePaise: toBigInt(r.taxablePaise, 0n),
              gstBps: Number(r.gstBps),
              cgstPaise: toBigInt(r.cgstPaise, 0n),
              sgstPaise: toBigInt(r.sgstPaise, 0n),
              igstPaise: toBigInt(r.igstPaise, 0n),
              totalTaxPaise: toBigInt(r.totalTaxPaise, 0n),
              lineTotalPaise: toBigInt(r.lineTotalPaise, 0n),
            })),
          });
        }

        if (stockMovements.length > 0) {
          await tx.stockMovement.createMany({
            data: stockMovements.map((r) => ({
              id: Number(r.id),
              productId: Number(r.productId),
              movementType: String(r.movementType),
              qtyChangeMilli: Number(r.qtyChangeMilli),
              beforeMilli: Number(r.beforeMilli),
              afterMilli: Number(r.afterMilli),
              unitCostPaise: toBigInt(r.unitCostPaise, 0n),
              referenceType: r.referenceType ? String(r.referenceType) : null,
              referenceId: toNullableInt(r.referenceId),
              referenceNumber: r.referenceNumber ? String(r.referenceNumber) : null,
              reason: r.reason ? String(r.reason) : null,
              createdAt: toDate(r.createdAt),
            })),
          });
        }

        if (payments.length > 0) {
          await tx.payment.createMany({
            data: payments.map((r) => ({
              id: Number(r.id),
              receiptNumber: String(r.receiptNumber),
              partyType: String(r.partyType),
              direction: String(r.direction),
              customerId: toNullableInt(r.customerId),
              supplierId: toNullableInt(r.supplierId),
              paymentDate: toDate(r.paymentDate),
              amountPaise: toBigInt(r.amountPaise, 0n),
              paymentMode: String(r.paymentMode),
              referenceNo: String(r.referenceNo ?? ''),
              notes: String(r.notes ?? ''),
              status: String(r.status ?? 'ACTIVE'),
              voidReason: r.voidReason ? String(r.voidReason) : null,
              voidedAt: toNullableDate(r.voidedAt),
              createdByUserId: toNullableInt(r.createdByUserId),
              createdByName: String(r.createdByName ?? ''),
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (paymentAllocations.length > 0) {
          await tx.paymentAllocation.createMany({
            data: paymentAllocations.map((r) => ({
              id: Number(r.id),
              paymentId: Number(r.paymentId),
              invoiceId: toNullableInt(r.invoiceId),
              purchaseId: toNullableInt(r.purchaseId),
              allocatedPaise: toBigInt(r.allocatedPaise, 0n),
              createdAt: toDate(r.createdAt),
            })),
          });
        }

        if (expenses.length > 0) {
          await tx.expense.createMany({
            data: expenses.map((r) => ({
              id: Number(r.id),
              expenseNumber: String(r.expenseNumber),
              expenseDate: toDate(r.expenseDate),
              category: String(r.category),
              title: String(r.title),
              vendorName: String(r.vendorName ?? ''),
              amountPaise: toBigInt(r.amountPaise, 0n),
              gstPaise: toBigInt(r.gstPaise, 0n),
              totalPaise: toBigInt(r.totalPaise, 0n),
              paymentMode: String(r.paymentMode),
              referenceNo: String(r.referenceNo ?? ''),
              notes: String(r.notes ?? ''),
              status: String(r.status ?? 'ACTIVE'),
              voidReason: r.voidReason ? String(r.voidReason) : null,
              createdAt: toDate(r.createdAt),
              updatedAt: toDate(r.updatedAt),
            })),
          });
        }

        if (backupLogs.length > 0) {
          await tx.backupLog.createMany({
            data: backupLogs.map((r) => ({
              id: Number(r.id),
              fileName: String(r.fileName),
              filePath: String(r.filePath),
              sizeBytes: toBigInt(r.sizeBytes, 0n),
              type: String(r.type),
              notes: r.notes ? String(r.notes) : null,
              createdAt: toDate(r.createdAt),
            })),
          });
        }

        await resetPostgresIdentitySequences(tx);
      },
      { timeout: 60000 },
    );

    // Verification phase: compare counts, money sums, and identity sequences in Postgres
    const [
      pgSettingsCount,
      pgUsersCount,
      pgUserSessionsCount,
      pgCategoriesCount,
      pgProductsAgg,
      pgCustomersAgg,
      pgSuppliersAgg,
      pgInvoicesAgg,
      pgInvoiceItemsAgg,
      pgPurchasesAgg,
      pgPurchaseItemsAgg,
      pgMovementsAgg,
      pgPaymentsAgg,
      pgAllocationsAgg,
      pgExpensesAgg,
      pgBackupLogsAgg,
      dbNameRows,
      seqRows,
    ] = await Promise.all([
      prisma.businessSettings.count(),
      prisma.user.count(),
      prisma.userSession.count(),
      prisma.category.count(),
      prisma.product.aggregate({
        _count: { id: true },
        _sum: {
          purchasePricePaise: true,
          sellingPricePaise: true,
          wholesalePricePaise: true,
          retailPricePaise: true,
          mrpPaise: true,
          stockMilli: true,
        },
      }),
      prisma.customer.aggregate({
        _count: { id: true },
        _sum: { openingBalancePaise: true, creditLimitPaise: true },
      }),
      prisma.supplier.aggregate({
        _count: { id: true },
        _sum: { openingBalancePaise: true },
      }),
      prisma.salesInvoice.aggregate({
        _count: { id: true },
        _sum: {
          subtotalPaise: true,
          discountPaise: true,
          taxablePaise: true,
          cgstPaise: true,
          sgstPaise: true,
          igstPaise: true,
          totalTaxPaise: true,
          roundOffPaise: true,
          grandTotalPaise: true,
          paidPaise: true,
          balancePaise: true,
        },
      }),
      prisma.salesInvoiceItem.aggregate({
        _count: { id: true },
        _sum: {
          qtyMilli: true,
          unitPricePaise: true,
          discountPaise: true,
          taxablePaise: true,
          totalTaxPaise: true,
          lineTotalPaise: true,
          costPricePaiseSnapshot: true,
        },
      }),
      prisma.purchase.aggregate({
        _count: { id: true },
        _sum: {
          subtotalPaise: true,
          discountPaise: true,
          taxablePaise: true,
          totalTaxPaise: true,
          roundOffPaise: true,
          grandTotalPaise: true,
          paidPaise: true,
          balancePaise: true,
        },
      }),
      prisma.purchaseItem.aggregate({
        _count: { id: true },
        _sum: {
          qtyMilli: true,
          unitCostPaise: true,
          taxablePaise: true,
          lineTotalPaise: true,
        },
      }),
      prisma.stockMovement.aggregate({
        _count: { id: true },
        _sum: { qtyChangeMilli: true, unitCostPaise: true },
      }),
      prisma.payment.aggregate({
        _count: { id: true },
        _sum: { amountPaise: true },
      }),
      prisma.paymentAllocation.aggregate({
        _count: { id: true },
        _sum: { allocatedPaise: true },
      }),
      prisma.expense.aggregate({
        _count: { id: true },
        _sum: { amountPaise: true, gstPaise: true, totalPaise: true },
      }),
      prisma.backupLog.aggregate({
        _count: { id: true },
        _sum: { sizeBytes: true },
      }),
      prisma.$queryRawUnsafe<Array<{ db: string }>>('SELECT current_database() AS db'),
      prisma.$queryRawUnsafe<Array<{ last_val: bigint | number; is_called: boolean }>>(
        'SELECT last_value AS last_val, is_called FROM public."Product_id_seq"',
      ),
    ]);

    const productPurchaseMatch =
      sumBigIntField(products, 'purchasePricePaise') === (pgProductsAgg._sum.purchasePricePaise ?? 0n) &&
      sumBigIntField(products, 'wholesalePricePaise') === (pgProductsAgg._sum.wholesalePricePaise ?? 0n) &&
      sumBigIntField(products, 'retailPricePaise') === (pgProductsAgg._sum.retailPricePaise ?? 0n) &&
      sumBigIntField(products, 'sellingPricePaise') === (pgProductsAgg._sum.sellingPricePaise ?? 0n) &&
      sumBigIntField(products, 'stockMilli') === BigInt(pgProductsAgg._sum.stockMilli ?? 0);

    const customerMoneyMatch =
      sumBigIntField(customers, 'openingBalancePaise') === (pgCustomersAgg._sum.openingBalancePaise ?? 0n) &&
      sumBigIntField(customers, 'creditLimitPaise') === (pgCustomersAgg._sum.creditLimitPaise ?? 0n);

    const supplierMoneyMatch =
      sumBigIntField(suppliers, 'openingBalancePaise') === (pgSuppliersAgg._sum.openingBalancePaise ?? 0n);

    const invoiceMoneyMatch =
      sumBigIntField(salesInvoices, 'subtotalPaise') === (pgInvoicesAgg._sum.subtotalPaise ?? 0n) &&
      sumBigIntField(salesInvoices, 'discountPaise') === (pgInvoicesAgg._sum.discountPaise ?? 0n) &&
      sumBigIntField(salesInvoices, 'taxablePaise') === (pgInvoicesAgg._sum.taxablePaise ?? 0n) &&
      sumBigIntField(salesInvoices, 'totalTaxPaise') === (pgInvoicesAgg._sum.totalTaxPaise ?? 0n) &&
      sumBigIntField(salesInvoices, 'roundOffPaise') === (pgInvoicesAgg._sum.roundOffPaise ?? 0n) &&
      sumBigIntField(salesInvoices, 'grandTotalPaise') === (pgInvoicesAgg._sum.grandTotalPaise ?? 0n) &&
      sumBigIntField(salesInvoices, 'paidPaise') === (pgInvoicesAgg._sum.paidPaise ?? 0n) &&
      sumBigIntField(salesInvoices, 'balancePaise') === (pgInvoicesAgg._sum.balancePaise ?? 0n);

    const invoiceItemMoneyMatch =
      sumBigIntField(salesInvoiceItems, 'lineTotalPaise') === (pgInvoiceItemsAgg._sum.lineTotalPaise ?? 0n) &&
      sumBigIntField(salesInvoiceItems, 'taxablePaise') === (pgInvoiceItemsAgg._sum.taxablePaise ?? 0n) &&
      sumBigIntField(salesInvoiceItems, 'qtyMilli') === BigInt(pgInvoiceItemsAgg._sum.qtyMilli ?? 0);

    const purchaseMoneyMatch =
      sumBigIntField(purchases, 'grandTotalPaise') === (pgPurchasesAgg._sum.grandTotalPaise ?? 0n) &&
      sumBigIntField(purchases, 'paidPaise') === (pgPurchasesAgg._sum.paidPaise ?? 0n) &&
      sumBigIntField(purchases, 'balancePaise') === (pgPurchasesAgg._sum.balancePaise ?? 0n);

    const purchaseItemMoneyMatch =
      sumBigIntField(purchaseItems, 'lineTotalPaise') === (pgPurchaseItemsAgg._sum.lineTotalPaise ?? 0n) &&
      sumBigIntField(purchaseItems, 'qtyMilli') === BigInt(pgPurchaseItemsAgg._sum.qtyMilli ?? 0);

    const movementMatch =
      sumBigIntField(stockMovements, 'qtyChangeMilli') === BigInt(pgMovementsAgg._sum.qtyChangeMilli ?? 0) &&
      sumBigIntField(stockMovements, 'unitCostPaise') === (pgMovementsAgg._sum.unitCostPaise ?? 0n);

    const paymentMoneyMatch =
      sumBigIntField(payments, 'amountPaise') === (pgPaymentsAgg._sum.amountPaise ?? 0n);

    const allocationMoneyMatch =
      sumBigIntField(paymentAllocations, 'allocatedPaise') === (pgAllocationsAgg._sum.allocatedPaise ?? 0n);

    const expenseMoneyMatch =
      sumBigIntField(expenses, 'amountPaise') === (pgExpensesAgg._sum.amountPaise ?? 0n) &&
      sumBigIntField(expenses, 'gstPaise') === (pgExpensesAgg._sum.gstPaise ?? 0n) &&
      sumBigIntField(expenses, 'totalPaise') === (pgExpensesAgg._sum.totalPaise ?? 0n);

    const backupSizeMatch =
      sumBigIntField(backupLogs, 'sizeBytes') === (pgBackupLogsAgg._sum.sizeBytes ?? 0n);

    const tables: CopyTableVerification[] = [
      { table: 'BusinessSettings', sqliteCount: businessSettings.length, postgresCount: pgSettingsCount, moneySumsMatch: true },
      { table: 'User', sqliteCount: users.length, postgresCount: pgUsersCount, moneySumsMatch: true },
      { table: 'UserSession', sqliteCount: userSessions.length, postgresCount: pgUserSessionsCount, moneySumsMatch: true },
      { table: 'Category', sqliteCount: categories.length, postgresCount: pgCategoriesCount, moneySumsMatch: true },
      { table: 'Product', sqliteCount: products.length, postgresCount: pgProductsAgg._count.id, moneySumsMatch: productPurchaseMatch },
      { table: 'Customer', sqliteCount: customers.length, postgresCount: pgCustomersAgg._count.id, moneySumsMatch: customerMoneyMatch },
      { table: 'Supplier', sqliteCount: suppliers.length, postgresCount: pgSuppliersAgg._count.id, moneySumsMatch: supplierMoneyMatch },
      { table: 'SalesInvoice', sqliteCount: salesInvoices.length, postgresCount: pgInvoicesAgg._count.id, moneySumsMatch: invoiceMoneyMatch },
      { table: 'SalesInvoiceItem', sqliteCount: salesInvoiceItems.length, postgresCount: pgInvoiceItemsAgg._count.id, moneySumsMatch: invoiceItemMoneyMatch },
      { table: 'Purchase', sqliteCount: purchases.length, postgresCount: pgPurchasesAgg._count.id, moneySumsMatch: purchaseMoneyMatch },
      { table: 'PurchaseItem', sqliteCount: purchaseItems.length, postgresCount: pgPurchaseItemsAgg._count.id, moneySumsMatch: purchaseItemMoneyMatch },
      { table: 'StockMovement', sqliteCount: stockMovements.length, postgresCount: pgMovementsAgg._count.id, moneySumsMatch: movementMatch },
      { table: 'Payment', sqliteCount: payments.length, postgresCount: pgPaymentsAgg._count.id, moneySumsMatch: paymentMoneyMatch },
      { table: 'PaymentAllocation', sqliteCount: paymentAllocations.length, postgresCount: pgAllocationsAgg._count.id, moneySumsMatch: allocationMoneyMatch },
      { table: 'Expense', sqliteCount: expenses.length, postgresCount: pgExpensesAgg._count.id, moneySumsMatch: expenseMoneyMatch },
      { table: 'BackupLog', sqliteCount: backupLogs.length, postgresCount: pgBackupLogsAgg._count.id, moneySumsMatch: backupSizeMatch },
    ];

    const totalSqliteRows = tables.reduce((s, t) => s + t.sqliteCount, 0);
    const totalPostgresRows = tables.reduce((s, t) => s + t.postgresCount, 0);
    const allCountsMatch = tables.every((t) => t.sqliteCount === t.postgresCount);
    const allMoneySumsMatch = tables.every((t) => t.moneySumsMatch);

    const maxProdId = products.reduce((m, r) => Math.max(m, Number(r.id)), 0);
    const seqRow = seqRows[0];
    const lastVal = Number(seqRow?.last_val ?? 1);
    const nextProdId = seqRow?.is_called ? lastVal + 1 : lastVal;
    const sequencesVerified = maxProdId === 0 || nextProdId > maxProdId;

    return {
      dryRun: false,
      sourceSqlitePath: resolvedSqlitePath,
      targetDatabaseName: dbNameRows[0]?.db ?? 'unknown',
      tables,
      totalSqliteRows,
      totalPostgresRows,
      allCountsMatch,
      allMoneySumsMatch,
      sequencesVerified,
      moneyTotalsSummary: {
        productPurchasePaiseSum: (pgProductsAgg._sum.purchasePricePaise ?? 0n).toString(),
        productWholesalePaiseSum: (pgProductsAgg._sum.wholesalePricePaise ?? 0n).toString(),
        productRetailPaiseSum: (pgProductsAgg._sum.retailPricePaise ?? 0n).toString(),
        productStockMilliSum: String(pgProductsAgg._sum.stockMilli ?? 0),
        invoiceGrandTotalPaiseSum: (pgInvoicesAgg._sum.grandTotalPaise ?? 0n).toString(),
        invoicePaidPaiseSum: (pgInvoicesAgg._sum.paidPaise ?? 0n).toString(),
        invoiceBalancePaiseSum: (pgInvoicesAgg._sum.balancePaise ?? 0n).toString(),
        purchaseGrandTotalPaiseSum: (pgPurchasesAgg._sum.grandTotalPaise ?? 0n).toString(),
        paymentAmountPaiseSum: (pgPaymentsAgg._sum.amountPaise ?? 0n).toString(),
        expenseTotalPaiseSum: (pgExpensesAgg._sum.totalPaise ?? 0n).toString(),
      },
    };
  } finally {
    sqlite.close();
  }
}
