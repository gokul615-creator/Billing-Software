import { Prisma } from '@prisma/client';

export type SequenceField = 'nextInvoiceNumber' | 'nextPurchaseNumber' | 'nextPaymentNumber';

const ALLOWED_SEQUENCE_FIELDS: ReadonlySet<SequenceField> = new Set([
  'nextInvoiceNumber',
  'nextPurchaseNumber',
  'nextPaymentNumber',
]);

function isRetryablePostgresError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; meta?: { code?: string }; message?: string };
  if (err.code === 'P2034') return true;
  if (err.meta?.code === '40001' || err.meta?.code === '40P01') return true;
  const msg = String(err.message ?? '');
  return (
    msg.includes('40001') ||
    msg.includes('40P01') ||
    msg.toLowerCase().includes('deadlock detected') ||
    msg.toLowerCase().includes('could not serialize access')
  );
}

/**
 * Retries a PostgreSQL transactional workload on transient serialization (40001 / P2034)
 * or deadlock (40P01) errors only. Never retries business validation errors.
 */
export async function withPgRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= maxRetries || !isRetryablePostgresError(error)) {
        throw error;
      }
      attempt += 1;
      const delayMs = 25 + Math.floor(Math.random() * 75) * attempt;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Atomically allocates and increments a sequential counter in BusinessSettings (id = 1)
 * inside the active PostgreSQL transaction. Rolls back automatically if the transaction aborts.
 */
export async function allocateNextSequence(
  tx: Prisma.TransactionClient,
  field: SequenceField,
): Promise<number> {
  if (!ALLOWED_SEQUENCE_FIELDS.has(field)) {
    throw new Error(`Invalid sequence field: ${field}`);
  }

  await tx.$executeRawUnsafe(
    `INSERT INTO "BusinessSettings" ("id", "updatedAt") VALUES (1, NOW()) ON CONFLICT ("id") DO NOTHING`,
  );

  const rows = await tx.$queryRawUnsafe<Array<{ seq: number | bigint }>>(
    `UPDATE "BusinessSettings"
     SET "${field}" = "${field}" + 1, "updatedAt" = NOW()
     WHERE "id" = 1
     RETURNING ("${field}" - 1) AS seq`,
  );

  const rawSeq = rows[0]?.seq;
  if (rawSeq === undefined || rawSeq === null) {
    throw new Error(`Failed to allocate sequence for ${field}`);
  }
  return typeof rawSeq === 'bigint' ? Number(rawSeq) : Number(rawSeq);
}

function uniqueSortedIds(ids: number[]): number[] {
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
}

export async function lockProductsForUpdate(
  tx: Prisma.TransactionClient,
  productIds: number[],
): Promise<void> {
  const sorted = uniqueSortedIds(productIds);
  if (sorted.length === 0) return;
  await tx.$queryRawUnsafe(
    'SELECT "id" FROM "Product" WHERE "id" = ANY($1::int[]) ORDER BY "id" ASC FOR UPDATE',
    sorted,
  );
}

export async function lockInvoicesForUpdate(
  tx: Prisma.TransactionClient,
  invoiceIds: number[],
): Promise<void> {
  const sorted = uniqueSortedIds(invoiceIds);
  if (sorted.length === 0) return;
  await tx.$queryRawUnsafe(
    'SELECT "id" FROM "SalesInvoice" WHERE "id" = ANY($1::int[]) ORDER BY "id" ASC FOR UPDATE',
    sorted,
  );
}

export async function lockPurchasesForUpdate(
  tx: Prisma.TransactionClient,
  purchaseIds: number[],
): Promise<void> {
  const sorted = uniqueSortedIds(purchaseIds);
  if (sorted.length === 0) return;
  await tx.$queryRawUnsafe(
    'SELECT "id" FROM "Purchase" WHERE "id" = ANY($1::int[]) ORDER BY "id" ASC FOR UPDATE',
    sorted,
  );
}

export async function lockPaymentsForUpdate(
  tx: Prisma.TransactionClient,
  paymentIds: number[],
): Promise<void> {
  const sorted = uniqueSortedIds(paymentIds);
  if (sorted.length === 0) return;
  await tx.$queryRawUnsafe(
    'SELECT "id" FROM "Payment" WHERE "id" = ANY($1::int[]) ORDER BY "id" ASC FOR UPDATE',
    sorted,
  );
}
