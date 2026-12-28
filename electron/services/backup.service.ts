import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import { BackupLogDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { AppServiceError } from '../../shared/errors';
import { logger } from '../utils/logger';

const SNAPSHOT_FORMAT = 'GARUDA_PACKS_JSON_BACKUP_V1' as const;

const SERIAL_TABLES = [
  'Category',
  'Product',
  'Customer',
  'Supplier',
  'SalesInvoice',
  'SalesInvoiceItem',
  'Purchase',
  'PurchaseItem',
  'StockMovement',
  'Payment',
  'PaymentAllocation',
  'Expense',
  'BackupLog',
  'User',
  'UserSession',
] as const;

type SerializedRow = Record<string, unknown>;

export interface BackupSnapshotTables {
  businessSettings: SerializedRow[];
  users: SerializedRow[];
  userSessions: SerializedRow[];
  categories: SerializedRow[];
  products: SerializedRow[];
  customers: SerializedRow[];
  suppliers: SerializedRow[];
  salesInvoices: SerializedRow[];
  salesInvoiceItems: SerializedRow[];
  purchases: SerializedRow[];
  purchaseItems: SerializedRow[];
  stockMovements: SerializedRow[];
  payments: SerializedRow[];
  paymentAllocations: SerializedRow[];
  expenses: SerializedRow[];
}

export interface BackupSnapshotEnvelope {
  format: typeof SNAPSHOT_FORMAT;
  exportedAt: string;
  sha256: string;
  tables: BackupSnapshotTables;
}

function getElectronModules(): {
  dialog: typeof import('electron').dialog;
  shell: typeof import('electron').shell;
} {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('electron') as typeof import('electron');
}

function timestampTag(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function serializeValue(val: unknown): unknown {
  if (typeof val === 'bigint') return val.toString();
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(serializeValue);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function serializeRows(rows: unknown[]): SerializedRow[] {
  return rows.map((row) => serializeValue(row) as SerializedRow);
}

function toBigInt(val: unknown): bigint {
  if (typeof val === 'bigint') return val;
  if (typeof val === 'number') return BigInt(Math.trunc(val));
  if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) return BigInt(val.trim());
  throw new AppServiceError('CORRUPT_BACKUP', 'Invalid integer money/size field in backup.');
}

function toNullableBigInt(val: unknown): bigint | null {
  if (val === null || val === undefined) return null;
  return toBigInt(val);
}

function toDate(val: unknown): Date {
  if (val instanceof Date) return val;
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) return d;
  }
  throw new AppServiceError('CORRUPT_BACKUP', 'Invalid timestamp field in backup.');
}

function toNullableDate(val: unknown): Date | null {
  if (val === null || val === undefined || val === '') return null;
  return toDate(val);
}

function computeTablesDigest(tables: BackupSnapshotTables): string {
  const canonical = JSON.stringify(tables);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function parseAndVerifySnapshotJson(rawJson: string): BackupSnapshotEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.replace(/^\uFEFF/, ''));
  } catch {
    throw new AppServiceError(
      'CORRUPT_BACKUP',
      'Selected file is corrupt or not a valid GARUDA PACKS JSON backup.',
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new AppServiceError('CORRUPT_BACKUP', 'Backup payload is empty or malformed.');
  }

  const candidate = parsed as Partial<BackupSnapshotEnvelope>;
  if (candidate.format !== SNAPSHOT_FORMAT || !candidate.tables || typeof candidate.sha256 !== 'string') {
    throw new AppServiceError(
      'CORRUPT_BACKUP',
      'Selected file is not a valid GARUDA PACKS backup snapshot.',
    );
  }

  const tables = candidate.tables as Partial<BackupSnapshotTables>;
  const requiredArrays: Array<keyof BackupSnapshotTables> = [
    'businessSettings',
    'users',
    'userSessions',
    'categories',
    'products',
    'customers',
    'suppliers',
    'salesInvoices',
    'salesInvoiceItems',
    'purchases',
    'purchaseItems',
    'stockMovements',
    'payments',
    'paymentAllocations',
    'expenses',
  ];

  for (const key of requiredArrays) {
    if (!Array.isArray(tables[key])) {
      throw new AppServiceError(
        'CORRUPT_BACKUP',
        `Backup snapshot is missing required table "${key}".`,
      );
    }
  }

  const expectedHex = computeTablesDigest(tables as BackupSnapshotTables);
  const actualBuf = Buffer.from(candidate.sha256, 'utf8');
  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    throw new AppServiceError(
      'CORRUPT_BACKUP',
      'Backup checksum mismatch: file may be tampered with or corrupt.',
    );
  }

  return candidate as BackupSnapshotEnvelope;
}

export async function resetPostgresIdentitySequences(
  tx: Prisma.TransactionClient,
): Promise<void> {
  for (const table of SERIAL_TABLES) {
    await tx.$executeRawUnsafe(`
      SELECT setval(
        pg_get_serial_sequence('public."${table}"', 'id'),
        COALESCE((SELECT MAX("id") FROM "${table}"), 0) + 1,
        false
      );
    `);
  }
}

export async function buildBackupSnapshotJson(): Promise<{
  envelope: BackupSnapshotEnvelope;
  jsonText: string;
}> {
  const db = getDb();

  const tables = await db.$transaction(async (tx) => {
    const [
      businessSettings,
      users,
      userSessions,
      categories,
      products,
      customers,
      suppliers,
      salesInvoices,
      salesInvoiceItems,
      purchases,
      purchaseItems,
      stockMovements,
      payments,
      paymentAllocations,
      expenses,
    ] = await Promise.all([
      tx.businessSettings.findMany({ orderBy: { id: 'asc' } }),
      tx.user.findMany({ orderBy: { id: 'asc' } }),
      tx.userSession.findMany({ orderBy: { id: 'asc' } }),
      tx.category.findMany({ orderBy: { id: 'asc' } }),
      tx.product.findMany({ orderBy: { id: 'asc' } }),
      tx.customer.findMany({ orderBy: { id: 'asc' } }),
      tx.supplier.findMany({ orderBy: { id: 'asc' } }),
      tx.salesInvoice.findMany({ orderBy: { id: 'asc' } }),
      tx.salesInvoiceItem.findMany({ orderBy: { id: 'asc' } }),
      tx.purchase.findMany({ orderBy: { id: 'asc' } }),
      tx.purchaseItem.findMany({ orderBy: { id: 'asc' } }),
      tx.stockMovement.findMany({ orderBy: { id: 'asc' } }),
      tx.payment.findMany({ orderBy: { id: 'asc' } }),
      tx.paymentAllocation.findMany({ orderBy: { id: 'asc' } }),
      tx.expense.findMany({ orderBy: { id: 'asc' } }),
    ]);

    return {
      businessSettings: serializeRows(businessSettings),
      users: serializeRows(users),
      userSessions: serializeRows(userSessions),
      categories: serializeRows(categories),
      products: serializeRows(products),
      customers: serializeRows(customers),
      suppliers: serializeRows(suppliers),
      salesInvoices: serializeRows(salesInvoices),
      salesInvoiceItems: serializeRows(salesInvoiceItems),
      purchases: serializeRows(purchases),
      purchaseItems: serializeRows(purchaseItems),
      stockMovements: serializeRows(stockMovements),
      payments: serializeRows(payments),
      paymentAllocations: serializeRows(paymentAllocations),
      expenses: serializeRows(expenses),
    } satisfies BackupSnapshotTables;
  });

  const sha256 = computeTablesDigest(tables);
  const envelope: BackupSnapshotEnvelope = {
    format: SNAPSHOT_FORMAT,
    exportedAt: new Date().toISOString(),
    sha256,
    tables,
  };
  return {
    envelope,
    jsonText: JSON.stringify(envelope, null, 2),
  };
}

export async function restoreSnapshotIntoDb(envelope: BackupSnapshotEnvelope): Promise<void> {
  const db = getDb();
  const t = envelope.tables;

  await db.$transaction(
    async (tx) => {
      // Clear tables in reverse foreign-key order
      await tx.paymentAllocation.deleteMany();
      await tx.payment.deleteMany();
      await tx.stockMovement.deleteMany();
      await tx.purchaseItem.deleteMany();
      await tx.purchase.deleteMany();
      await tx.salesInvoiceItem.deleteMany();
      await tx.salesInvoice.deleteMany();
      await tx.expense.deleteMany();
      await tx.product.deleteMany();
      await tx.category.deleteMany();
      await tx.customer.deleteMany();
      await tx.supplier.deleteMany();
      await tx.userSession.deleteMany();
      await tx.user.deleteMany();
      await tx.businessSettings.deleteMany();

      // Restore in forward foreign-key order
      if (t.businessSettings.length > 0) {
        await tx.businessSettings.createMany({
          data: t.businessSettings.map((r) => ({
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
            enableRoundOff: Boolean(r.enableRoundOff ?? true),
            allowNegativeStock: Boolean(r.allowNegativeStock ?? false),
            allowEmployeePriceOverride: Boolean(r.allowEmployeePriceOverride ?? false),
            autoBackupOnExit: Boolean(r.autoBackupOnExit ?? false),
            backupRetentionCount: Number(r.backupRetentionCount ?? 10),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.users.length > 0) {
        await tx.user.createMany({
          data: t.users.map((r) => ({
            id: Number(r.id),
            username: String(r.username),
            passwordHash: String(r.passwordHash),
            displayName: String(r.displayName ?? ''),
            role: String(r.role ?? 'EMPLOYEE'),
            isActive: Boolean(r.isActive ?? true),
            lastLoginAt: toNullableDate(r.lastLoginAt),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.userSessions.length > 0) {
        await tx.userSession.createMany({
          data: t.userSessions.map((r) => ({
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

      if (t.categories.length > 0) {
        await tx.category.createMany({
          data: t.categories.map((r) => ({
            id: Number(r.id),
            name: String(r.name),
            description: String(r.description ?? ''),
            isActive: Boolean(r.isActive ?? true),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.products.length > 0) {
        await tx.product.createMany({
          data: t.products.map((r) => ({
            id: Number(r.id),
            name: String(r.name),
            sku: String(r.sku),
            barcode: String(r.barcode ?? ''),
            hsnCode: String(r.hsnCode ?? ''),
            description: String(r.description ?? ''),
            categoryId: r.categoryId !== null && r.categoryId !== undefined ? Number(r.categoryId) : null,
            unit: String(r.unit ?? 'PCS'),
            purchasePricePaise: toBigInt(r.purchasePricePaise ?? 0),
            sellingPricePaise: toBigInt(r.sellingPricePaise ?? 0),
            wholesalePricePaise: toNullableBigInt(r.wholesalePricePaise),
            wholesaleGstMode: String(r.wholesaleGstMode ?? 'EXCLUSIVE'),
            retailPricePaise: toNullableBigInt(r.retailPricePaise),
            retailGstMode: String(r.retailGstMode ?? 'EXCLUSIVE'),
            mrpPaise: toNullableBigInt(r.mrpPaise),
            gstBps: Number(r.gstBps ?? 1800),
            stockMilli: Number(r.stockMilli ?? 0),
            minStockMilli: Number(r.minStockMilli ?? 5000),
            isActive: Boolean(r.isActive ?? true),
            createdByUserId: r.createdByUserId !== null && r.createdByUserId !== undefined ? Number(r.createdByUserId) : null,
            updatedByUserId: r.updatedByUserId !== null && r.updatedByUserId !== undefined ? Number(r.updatedByUserId) : null,
            createdByName: String(r.createdByName ?? ''),
            updatedByName: String(r.updatedByName ?? ''),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.customers.length > 0) {
        await tx.customer.createMany({
          data: t.customers.map((r) => ({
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
            openingBalancePaise: toBigInt(r.openingBalancePaise ?? 0),
            creditLimitPaise: toNullableBigInt(r.creditLimitPaise),
            defaultPriceType: String(r.defaultPriceType ?? 'WHOLESALE'),
            notes: String(r.notes ?? ''),
            isActive: Boolean(r.isActive ?? true),
            createdByUserId: r.createdByUserId !== null && r.createdByUserId !== undefined ? Number(r.createdByUserId) : null,
            updatedByUserId: r.updatedByUserId !== null && r.updatedByUserId !== undefined ? Number(r.updatedByUserId) : null,
            createdByName: String(r.createdByName ?? ''),
            updatedByName: String(r.updatedByName ?? ''),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.suppliers.length > 0) {
        await tx.supplier.createMany({
          data: t.suppliers.map((r) => ({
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
            openingBalancePaise: toBigInt(r.openingBalancePaise ?? 0),
            notes: String(r.notes ?? ''),
            isActive: Boolean(r.isActive ?? true),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.salesInvoices.length > 0) {
        await tx.salesInvoice.createMany({
          data: t.salesInvoices.map((r) => ({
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
            subtotalPaise: toBigInt(r.subtotalPaise ?? 0),
            discountPaise: toBigInt(r.discountPaise ?? 0),
            taxablePaise: toBigInt(r.taxablePaise ?? 0),
            cgstPaise: toBigInt(r.cgstPaise ?? 0),
            sgstPaise: toBigInt(r.sgstPaise ?? 0),
            igstPaise: toBigInt(r.igstPaise ?? 0),
            totalTaxPaise: toBigInt(r.totalTaxPaise ?? 0),
            roundOffPaise: toBigInt(r.roundOffPaise ?? 0),
            grandTotalPaise: toBigInt(r.grandTotalPaise ?? 0),
            paidPaise: toBigInt(r.paidPaise ?? 0),
            balancePaise: toBigInt(r.balancePaise ?? 0),
            notes: String(r.notes ?? ''),
            terms: String(r.terms ?? ''),
            cancellationReason: r.cancellationReason ? String(r.cancellationReason) : null,
            cancelledAt: toNullableDate(r.cancelledAt),
            createdByUserId: r.createdByUserId !== null && r.createdByUserId !== undefined ? Number(r.createdByUserId) : null,
            updatedByUserId: r.updatedByUserId !== null && r.updatedByUserId !== undefined ? Number(r.updatedByUserId) : null,
            createdByName: String(r.createdByName ?? ''),
            updatedByName: String(r.updatedByName ?? ''),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.salesInvoiceItems.length > 0) {
        await tx.salesInvoiceItem.createMany({
          data: t.salesInvoiceItems.map((r) => ({
            id: Number(r.id),
            invoiceId: Number(r.invoiceId),
            productId: Number(r.productId),
            productName: String(r.productName),
            sku: String(r.sku),
            hsnCode: String(r.hsnCode ?? ''),
            unit: String(r.unit ?? 'PCS'),
            qtyMilli: Number(r.qtyMilli),
            unitPricePaise: toBigInt(r.unitPricePaise),
            priceTypeSnapshot: String(r.priceTypeSnapshot ?? 'WHOLESALE'),
            gstModeSnapshot: String(r.gstModeSnapshot ?? 'EXCLUSIVE'),
            listPricePaiseSnapshot: toNullableBigInt(r.listPricePaiseSnapshot),
            isPriceOverridden: Boolean(r.isPriceOverridden ?? false),
            discountBps: Number(r.discountBps ?? 0),
            discountPaise: toBigInt(r.discountPaise ?? 0),
            taxablePaise: toBigInt(r.taxablePaise),
            gstBps: Number(r.gstBps),
            cgstPaise: toBigInt(r.cgstPaise ?? 0),
            sgstPaise: toBigInt(r.sgstPaise ?? 0),
            igstPaise: toBigInt(r.igstPaise ?? 0),
            totalTaxPaise: toBigInt(r.totalTaxPaise ?? 0),
            lineTotalPaise: toBigInt(r.lineTotalPaise),
            costPricePaiseSnapshot: toBigInt(r.costPricePaiseSnapshot ?? 0),
          })),
        });
      }

      if (t.purchases.length > 0) {
        await tx.purchase.createMany({
          data: t.purchases.map((r) => ({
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
            subtotalPaise: toBigInt(r.subtotalPaise ?? 0),
            discountPaise: toBigInt(r.discountPaise ?? 0),
            taxablePaise: toBigInt(r.taxablePaise ?? 0),
            cgstPaise: toBigInt(r.cgstPaise ?? 0),
            sgstPaise: toBigInt(r.sgstPaise ?? 0),
            igstPaise: toBigInt(r.igstPaise ?? 0),
            totalTaxPaise: toBigInt(r.totalTaxPaise ?? 0),
            roundOffPaise: toBigInt(r.roundOffPaise ?? 0),
            grandTotalPaise: toBigInt(r.grandTotalPaise ?? 0),
            paidPaise: toBigInt(r.paidPaise ?? 0),
            balancePaise: toBigInt(r.balancePaise ?? 0),
            notes: String(r.notes ?? ''),
            cancellationReason: r.cancellationReason ? String(r.cancellationReason) : null,
            cancelledAt: toNullableDate(r.cancelledAt),
            createdByUserId: r.createdByUserId !== null && r.createdByUserId !== undefined ? Number(r.createdByUserId) : null,
            updatedByUserId: r.updatedByUserId !== null && r.updatedByUserId !== undefined ? Number(r.updatedByUserId) : null,
            createdByName: String(r.createdByName ?? ''),
            updatedByName: String(r.updatedByName ?? ''),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.purchaseItems.length > 0) {
        await tx.purchaseItem.createMany({
          data: t.purchaseItems.map((r) => ({
            id: Number(r.id),
            purchaseId: Number(r.purchaseId),
            productId: Number(r.productId),
            productName: String(r.productName),
            sku: String(r.sku),
            hsnCode: String(r.hsnCode ?? ''),
            unit: String(r.unit ?? 'PCS'),
            qtyMilli: Number(r.qtyMilli),
            unitCostPaise: toBigInt(r.unitCostPaise),
            discountPaise: toBigInt(r.discountPaise ?? 0),
            taxablePaise: toBigInt(r.taxablePaise),
            gstBps: Number(r.gstBps),
            cgstPaise: toBigInt(r.cgstPaise ?? 0),
            sgstPaise: toBigInt(r.sgstPaise ?? 0),
            igstPaise: toBigInt(r.igstPaise ?? 0),
            totalTaxPaise: toBigInt(r.totalTaxPaise ?? 0),
            lineTotalPaise: toBigInt(r.lineTotalPaise),
          })),
        });
      }

      if (t.stockMovements.length > 0) {
        await tx.stockMovement.createMany({
          data: t.stockMovements.map((r) => ({
            id: Number(r.id),
            productId: Number(r.productId),
            movementType: String(r.movementType),
            qtyChangeMilli: Number(r.qtyChangeMilli),
            beforeMilli: Number(r.beforeMilli),
            afterMilli: Number(r.afterMilli),
            unitCostPaise: toBigInt(r.unitCostPaise ?? 0),
            referenceType: r.referenceType ? String(r.referenceType) : null,
            referenceId: r.referenceId !== null && r.referenceId !== undefined ? Number(r.referenceId) : null,
            referenceNumber: r.referenceNumber ? String(r.referenceNumber) : null,
            reason: r.reason ? String(r.reason) : null,
            createdAt: toDate(r.createdAt),
          })),
        });
      }

      if (t.payments.length > 0) {
        await tx.payment.createMany({
          data: t.payments.map((r) => ({
            id: Number(r.id),
            receiptNumber: String(r.receiptNumber),
            partyType: String(r.partyType),
            direction: String(r.direction),
            customerId: r.customerId !== null && r.customerId !== undefined ? Number(r.customerId) : null,
            supplierId: r.supplierId !== null && r.supplierId !== undefined ? Number(r.supplierId) : null,
            paymentDate: toDate(r.paymentDate),
            amountPaise: toBigInt(r.amountPaise),
            paymentMode: String(r.paymentMode),
            referenceNo: String(r.referenceNo ?? ''),
            notes: String(r.notes ?? ''),
            status: String(r.status ?? 'ACTIVE'),
            voidReason: r.voidReason ? String(r.voidReason) : null,
            voidedAt: toNullableDate(r.voidedAt),
            createdByUserId: r.createdByUserId !== null && r.createdByUserId !== undefined ? Number(r.createdByUserId) : null,
            createdByName: String(r.createdByName ?? ''),
            createdAt: toDate(r.createdAt),
            updatedAt: toDate(r.updatedAt),
          })),
        });
      }

      if (t.paymentAllocations.length > 0) {
        await tx.paymentAllocation.createMany({
          data: t.paymentAllocations.map((r) => ({
            id: Number(r.id),
            paymentId: Number(r.paymentId),
            invoiceId: r.invoiceId !== null && r.invoiceId !== undefined ? Number(r.invoiceId) : null,
            purchaseId: r.purchaseId !== null && r.purchaseId !== undefined ? Number(r.purchaseId) : null,
            allocatedPaise: toBigInt(r.allocatedPaise),
            createdAt: toDate(r.createdAt),
          })),
        });
      }

      if (t.expenses.length > 0) {
        await tx.expense.createMany({
          data: t.expenses.map((r) => ({
            id: Number(r.id),
            expenseNumber: String(r.expenseNumber),
            expenseDate: toDate(r.expenseDate),
            category: String(r.category),
            title: String(r.title),
            vendorName: String(r.vendorName ?? ''),
            amountPaise: toBigInt(r.amountPaise),
            gstPaise: toBigInt(r.gstPaise ?? 0),
            totalPaise: toBigInt(r.totalPaise),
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

      await resetPostgresIdentitySequences(tx);
    },
    { timeout: 30000 },
  );
}

export const backupService = {
  async list(): Promise<BackupLogDTO[]> {
    const db = getDb();
    const rows = await db.backupLog.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      fileName: r.fileName,
      filePath: r.filePath,
      sizeBytes: toPaiseNumber(r.sizeBytes),
      type: r.type,
      notes: r.notes,
      existsOnDisk: fs.existsSync(r.filePath),
      createdAt: r.createdAt.toISOString(),
    }));
  },

  async createBackup(options: {
    backupsDir: string;
    type: 'MANUAL' | 'AUTO' | 'PRE_RESTORE';
    notes?: string;
  }): Promise<BackupLogDTO> {
    const db = getDb();
    fs.mkdirSync(options.backupsDir, { recursive: true });

    const baseName = `garuda-packs-${options.type.toLowerCase()}-${timestampTag()}`;
    let fileName = `${baseName}.json`;
    let targetPath = path.join(options.backupsDir, fileName);
    let seq = 2;
    while (fs.existsSync(targetPath)) {
      fileName = `${baseName}-${seq}.json`;
      targetPath = path.join(options.backupsDir, fileName);
      seq++;
    }

    const { jsonText } = await buildBackupSnapshotJson();
    fs.writeFileSync(targetPath, jsonText, 'utf8');

    const stats = fs.statSync(targetPath);
    const created = await db.backupLog.create({
      data: {
        fileName,
        filePath: targetPath,
        sizeBytes: BigInt(stats.size),
        type: options.type,
        notes: options.notes ?? null,
      },
    });

    if (options.type === 'AUTO') {
      const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
      const keep = settings?.backupRetentionCount ?? 10;
      const autoLogs = await db.backupLog.findMany({
        where: { type: 'AUTO' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      for (const stale of autoLogs.slice(keep)) {
        try {
          if (fs.existsSync(stale.filePath)) fs.unlinkSync(stale.filePath);
          await db.backupLog.delete({ where: { id: stale.id } });
        } catch {
          // Ignore cleanup errors
        }
      }
    }

    logger.info('Created JSON backup snapshot', { fileName, type: options.type, sizeBytes: stats.size });

    return {
      id: created.id,
      fileName: created.fileName,
      filePath: created.filePath,
      sizeBytes: toPaiseNumber(created.sizeBytes),
      type: created.type,
      notes: created.notes,
      existsOnDisk: true,
      createdAt: created.createdAt.toISOString(),
    };
  },

  async exportToPath(backupsDir: string): Promise<{ filePath: string | null }> {
    const { dialog } = getElectronModules();
    const defaultName = `garuda-packs-backup-${timestampTag()}.json`;
    const result = await dialog.showSaveDialog({
      title: 'Export Database Backup Snapshot',
      defaultPath: defaultName,
      filters: [{ name: 'GARUDA PACKS JSON Backup', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) {
      return { filePath: null };
    }

    const db = getDb();
    const { jsonText } = await buildBackupSnapshotJson();
    fs.writeFileSync(result.filePath, jsonText, 'utf8');

    const stats = fs.statSync(result.filePath);
    fs.mkdirSync(backupsDir, { recursive: true });
    await db.backupLog.create({
      data: {
        fileName: path.basename(result.filePath),
        filePath: result.filePath,
        sizeBytes: BigInt(stats.size),
        type: 'MANUAL',
        notes: 'Exported JSON snapshot to external location',
      },
    });

    return { filePath: result.filePath };
  },

  async restoreFromJsonText(options: {
    jsonText: string;
    sourceLabel?: string;
    backupsDir?: string;
  }): Promise<{ restoredFrom: string; preRestoreBackup: string }> {
    const envelope = parseAndVerifySnapshotJson(options.jsonText);
    const db = getDb();

    let preRestorePath = '';
    if (options.backupsDir) {
      const safety = await this.createBackup({
        backupsDir: options.backupsDir,
        type: 'PRE_RESTORE',
        notes: `Safety snapshot before restoring ${options.sourceLabel ?? 'JSON backup'}`,
      });
      preRestorePath = safety.filePath;
    }

    await restoreSnapshotIntoDb(envelope);

    if (preRestorePath) {
      try {
        const stats = fs.statSync(preRestorePath);
        await db.backupLog.create({
          data: {
            fileName: path.basename(preRestorePath),
            filePath: preRestorePath,
            sizeBytes: BigInt(stats.size),
            type: 'PRE_RESTORE',
            notes: `Safety snapshot before restoring ${options.sourceLabel ?? 'JSON backup'}`,
          },
        });
      } catch {
        // Ignore non-critical log insert failure
      }
    }

    logger.info('Database restored from JSON snapshot', {
      restoredFrom: options.sourceLabel ?? 'inline-json',
      preRestoreBackup: preRestorePath || '(none)',
    });

    return {
      restoredFrom: options.sourceLabel ?? 'inline-json',
      preRestoreBackup: preRestorePath,
    };
  },

  async restoreFromFile(options: {
    dbPath?: string;
    backupsDir: string;
    migrationsDir?: string;
    filePath?: string;
  }): Promise<{ restoredFrom: string; preRestoreBackup: string }> {
    let sourcePath = options.filePath;
    if (!sourcePath) {
      const { dialog } = getElectronModules();
      const pick = await dialog.showOpenDialog({
        title: 'Select Backup Snapshot (.json) to Restore',
        defaultPath: options.backupsDir,
        properties: ['openFile'],
        filters: [{ name: 'GARUDA PACKS JSON Backup', extensions: ['json'] }],
      });
      if (pick.canceled || pick.filePaths.length === 0) {
        throw new AppServiceError('CANCELLED', 'Database restore was cancelled.');
      }
      sourcePath = pick.filePaths[0];
    }

    const resolved = path.resolve(sourcePath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new AppServiceError('NOT_FOUND', 'Selected backup file does not exist.');
    }

    const jsonText = fs.readFileSync(resolved, 'utf8');
    return this.restoreFromJsonText({
      jsonText,
      sourceLabel: resolved,
      backupsDir: options.backupsDir,
    });
  },

  async openBackupsFolder(backupsDir: string): Promise<{ opened: boolean }> {
    const { shell } = getElectronModules();
    fs.mkdirSync(backupsDir, { recursive: true });
    const err = await shell.openPath(backupsDir);
    if (err) {
      throw new AppServiceError('OPEN_FAILED', err);
    }
    return { opened: true };
  },
};
