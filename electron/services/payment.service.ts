import { Prisma } from '@prisma/client';
import { PaymentDTO } from '../../shared/types/api';
import { formatINR, toPaiseNumber } from '../../shared/utils/currency';
import { formatDocumentNumber } from '../../shared/utils/gst';
import { getIstDayEnd, getIstDayStart } from '../../shared/utils/ist-date';
import { getDb } from '../database/client';
import {
  allocateNextSequence,
  lockInvoicesForUpdate,
  lockPaymentsForUpdate,
  lockPurchasesForUpdate,
  withPgRetry,
} from '../database/concurrency';
import { AppServiceError } from '../../shared/errors';

type PaymentWithDetails = Prisma.PaymentGetPayload<{
  include: {
    customer: { select: { name: true } };
    supplier: { select: { name: true } };
    allocations: {
      include: {
        invoice: { select: { invoiceNumber: true } };
        purchase: { select: { purchaseNumber: true } };
      };
    };
  };
}>;

function mapPayment(
  row: PaymentWithDetails,
  options?: { redactSupplier?: boolean },
): PaymentDTO {
  const redactSupplier = options?.redactSupplier ?? false;
  return {
    id: row.id,
    receiptNumber: row.receiptNumber,
    partyType: row.partyType as PaymentDTO['partyType'],
    direction: row.direction as PaymentDTO['direction'],
    customerId: row.customerId,
    customerName: row.customer?.name ?? null,
    supplierId: redactSupplier ? null : row.supplierId,
    supplierName: redactSupplier ? null : (row.supplier?.name ?? null),
    paymentDate: row.paymentDate.toISOString(),
    amountPaise: toPaiseNumber(row.amountPaise),
    paymentMode: row.paymentMode,
    referenceNo: row.referenceNo,
    notes: row.notes,
    status: row.status as PaymentDTO['status'],
    voidReason: row.voidReason,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    allocations: row.allocations.map((a) => ({
      id: a.id,
      paymentId: a.paymentId,
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoice?.invoiceNumber ?? null,
      purchaseId: a.purchaseId,
      purchaseNumber: a.purchase?.purchaseNumber ?? null,
      allocatedPaise: toPaiseNumber(a.allocatedPaise),
    })),
    createdAt: row.createdAt.toISOString(),
  };
}

export const paymentService = {
  async list(
    filter?: {
      partyType?: 'CUSTOMER' | 'SUPPLIER';
      customerId?: number;
      supplierId?: number;
      status?: 'ACTIVE' | 'VOIDED';
      paymentMode?: string;
      fromDate?: string;
      toDate?: string;
      search?: string;
    },
    options?: { redactSupplier?: boolean; customerOnly?: boolean },
  ): Promise<PaymentDTO[]> {
    const db = getDb();
    const search = filter?.search?.trim();
    const redactSupplier = options?.redactSupplier ?? false;
    const customerOnly = options?.customerOnly ?? false;

    const effectivePartyType = customerOnly ? 'CUSTOMER' : filter?.partyType;

    const rows = await db.payment.findMany({
      where: {
        ...(effectivePartyType ? { partyType: effectivePartyType } : {}),
        ...(filter?.customerId ? { customerId: filter.customerId } : {}),
        ...(!customerOnly && filter?.supplierId ? { supplierId: filter.supplierId } : {}),
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.paymentMode ? { paymentMode: filter.paymentMode } : {}),
        ...(filter?.fromDate || filter?.toDate
          ? {
              paymentDate: {
                ...(filter.fromDate ? { gte: getIstDayStart(filter.fromDate) } : {}),
                ...(filter.toDate ? { lte: getIstDayEnd(filter.toDate) } : {}),
              },
            }
          : {}),
        ...(search
          ? {
              OR: [
                { receiptNumber: { contains: search, mode: 'insensitive' } },
                { referenceNo: { contains: search, mode: 'insensitive' } },
                { customer: { name: { contains: search, mode: 'insensitive' } } },
                ...(!redactSupplier && !customerOnly ? [{ supplier: { name: { contains: search, mode: 'insensitive' as const } } }] : []),
              ],
            }
          : {}),
      },
      include: {
        customer: { select: { name: true } },
        supplier: { select: { name: true } },
        allocations: {
          include: {
            invoice: { select: { invoiceNumber: true } },
            purchase: { select: { purchaseNumber: true } },
          },
        },
      },
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
    });

    return rows.map((row) => mapPayment(row, { redactSupplier }));
  },

  async create(
    input: {
      partyType: 'CUSTOMER' | 'SUPPLIER';
      customerId?: number;
      supplierId?: number;
      paymentDate: string;
      amountPaise: number;
      paymentMode: string;
      referenceNo: string;
      notes: string;
      allocations: Array<{
        invoiceId?: number;
        purchaseId?: number;
        allocatedPaise: number;
      }>;
    },
    actor?: { id: number; name: string },
    options?: { disallowSupplier?: boolean; redactSupplier?: boolean },
  ): Promise<PaymentDTO> {
    if (options?.disallowSupplier && input.partyType === 'SUPPLIER') {
      throw new AppServiceError(
        'FORBIDDEN',
        'Supplier payments are disabled because supplier information is private.',
      );
    }
    const db = getDb();
    const paymentDate = new Date(input.paymentDate);

    const totalAllocated = input.allocations.reduce((s, a) => s + a.allocatedPaise, 0);
    if (totalAllocated > input.amountPaise) {
      throw new AppServiceError(
        'INVALID_ALLOCATION',
        'Total allocated amount cannot exceed the payment amount.',
      );
    }

    const created = await withPgRetry(() =>
      db.$transaction(async (tx) => {
      if (input.partyType === 'CUSTOMER') {
        if (!input.customerId) {
          throw new AppServiceError('VALIDATION_ERROR', 'Customer is required');
        }
        const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
        if (!customer) throw new AppServiceError('NOT_FOUND', 'Customer not found');
      } else {
        if (!input.supplierId) {
          throw new AppServiceError('VALIDATION_ERROR', 'Supplier is required');
        }
        const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
        if (!supplier) throw new AppServiceError('NOT_FOUND', 'Supplier not found');
      }

      // Guard against accidental duplicate payment entries with the same reference number
      const refTrimmed = input.referenceNo.trim();
      if (refTrimmed.length > 0) {
        const duplicate = await tx.payment.findFirst({
          where: {
            status: 'ACTIVE',
            partyType: input.partyType,
            ...(input.partyType === 'CUSTOMER'
              ? { customerId: input.customerId }
              : { supplierId: input.supplierId }),
            paymentDate,
            paymentMode: input.paymentMode,
            amountPaise: BigInt(input.amountPaise),
            referenceNo: refTrimmed,
          },
        });
        if (duplicate) {
          throw new AppServiceError(
            'DUPLICATE_PAYMENT',
            `A payment (${duplicate.receiptNumber}) with reference "${refTrimmed}" and the same amount already exists.`,
          );
        }
      }

      // Apply allocations atomically
      const allocationRows: Array<{
        invoiceId: number | null;
        purchaseId: number | null;
        allocatedPaise: bigint;
      }> = [];

      if (input.partyType === 'CUSTOMER') {
        await lockInvoicesForUpdate(
          tx,
          input.allocations.map((a) => a.invoiceId ?? 0),
        );
      } else {
        await lockPurchasesForUpdate(
          tx,
          input.allocations.map((a) => a.purchaseId ?? 0),
        );
      }

      for (const alloc of input.allocations) {
        if (input.partyType === 'CUSTOMER') {
          if (!alloc.invoiceId) {
            throw new AppServiceError('INVALID_ALLOCATION', 'Invoice ID required for customer allocation');
          }
          const inv = await tx.salesInvoice.findUnique({ where: { id: alloc.invoiceId } });
          if (!inv || inv.customerId !== input.customerId) {
            throw new AppServiceError('NOT_FOUND', 'Allocated sales invoice not found for customer');
          }
          if (inv.status !== 'FINALIZED') {
            throw new AppServiceError('INVALID_STATE', `Invoice ${inv.invoiceNumber} is not finalized`);
          }
          const curBal = toPaiseNumber(inv.balancePaise);
          if (alloc.allocatedPaise > curBal) {
            throw new AppServiceError(
              'OVER_ALLOCATION',
              `Allocated amount exceeds balance due (${formatINR(curBal)}) on ${inv.invoiceNumber}.`,
            );
          }
          const newPaid = toPaiseNumber(inv.paidPaise) + alloc.allocatedPaise;
          const newBal = toPaiseNumber(inv.grandTotalPaise) - newPaid;
          await tx.salesInvoice.update({
            where: { id: inv.id },
            data: {
              paidPaise: BigInt(newPaid),
              balancePaise: BigInt(newBal),
              paymentStatus: newBal === 0 ? 'PAID' : 'PARTIAL',
            },
          });
          allocationRows.push({
            invoiceId: inv.id,
            purchaseId: null,
            allocatedPaise: BigInt(alloc.allocatedPaise),
          });
        } else {
          if (!alloc.purchaseId) {
            throw new AppServiceError('INVALID_ALLOCATION', 'Purchase ID required for supplier allocation');
          }
          const pur = await tx.purchase.findUnique({ where: { id: alloc.purchaseId } });
          if (!pur || pur.supplierId !== input.supplierId) {
            throw new AppServiceError('NOT_FOUND', 'Allocated purchase not found for supplier');
          }
          if (pur.status !== 'RECEIVED') {
            throw new AppServiceError('INVALID_STATE', `Purchase ${pur.purchaseNumber} is not received`);
          }
          const curBal = toPaiseNumber(pur.balancePaise);
          if (alloc.allocatedPaise > curBal) {
            throw new AppServiceError(
              'OVER_ALLOCATION',
              `Allocated amount exceeds balance payable (${formatINR(curBal)}) on ${pur.purchaseNumber}.`,
            );
          }
          const newPaid = toPaiseNumber(pur.paidPaise) + alloc.allocatedPaise;
          const newBal = toPaiseNumber(pur.grandTotalPaise) - newPaid;
          await tx.purchase.update({
            where: { id: pur.id },
            data: {
              paidPaise: BigInt(newPaid),
              balancePaise: BigInt(newBal),
              paymentStatus: newBal === 0 ? 'PAID' : 'PARTIAL',
            },
          });
          allocationRows.push({
            invoiceId: null,
            purchaseId: pur.id,
            allocatedPaise: BigInt(alloc.allocatedPaise),
          });
        }
      }

      const settings = await tx.businessSettings.upsert({
        where: { id: 1 },
        update: {},
        create: { id: 1 },
      });
      const seq = await allocateNextSequence(tx, 'nextPaymentNumber');
      const receiptNumber = formatDocumentNumber(
        settings.paymentPrefix,
        seq,
        paymentDate,
        settings.financialYearStartMonth,
      );

      return tx.payment.create({
        data: {
          receiptNumber,
          partyType: input.partyType,
          direction: input.partyType === 'CUSTOMER' ? 'RECEIVED' : 'PAID',
          customerId: input.partyType === 'CUSTOMER' ? input.customerId! : null,
          supplierId: input.partyType === 'SUPPLIER' ? input.supplierId! : null,
          paymentDate,
          amountPaise: BigInt(input.amountPaise),
          paymentMode: input.paymentMode,
          referenceNo: input.referenceNo,
          notes: input.notes,
          createdByUserId: actor?.id ?? null,
          createdByName: actor?.name ?? '',
          allocations: {
            create: allocationRows,
          },
        },
        include: {
          customer: { select: { name: true } },
          supplier: { select: { name: true } },
          allocations: {
            include: {
              invoice: { select: { invoiceNumber: true } },
              purchase: { select: { purchaseNumber: true } },
            },
          },
        },
      });
      }),
    );

    return mapPayment(created, { redactSupplier: options?.redactSupplier });
  },

  async voidPayment(
    input: { id: number; reason: string },
    options?: { redactSupplier?: boolean },
  ): Promise<PaymentDTO> {
    const db = getDb();

    const voided = await withPgRetry(() =>
      db.$transaction(async (tx) => {
      await lockPaymentsForUpdate(tx, [input.id]);
      const payment = await tx.payment.findUnique({
        where: { id: input.id },
        include: { allocations: true },
      });
      if (!payment) {
        throw new AppServiceError('NOT_FOUND', 'Payment record not found');
      }
      if (payment.status !== 'ACTIVE') {
        throw new AppServiceError('INVALID_STATE', 'Payment has already been voided.');
      }

      await lockInvoicesForUpdate(
        tx,
        payment.allocations.map((a) => a.invoiceId ?? 0),
      );
      await lockPurchasesForUpdate(
        tx,
        payment.allocations.map((a) => a.purchaseId ?? 0),
      );

      for (const alloc of payment.allocations) {
        const amt = toPaiseNumber(alloc.allocatedPaise);
        if (alloc.invoiceId) {
          const inv = await tx.salesInvoice.findUniqueOrThrow({ where: { id: alloc.invoiceId } });
          const nextPaid = Math.max(0, toPaiseNumber(inv.paidPaise) - amt);
          const nextBal = toPaiseNumber(inv.grandTotalPaise) - nextPaid;
          await tx.salesInvoice.update({
            where: { id: inv.id },
            data: {
              paidPaise: BigInt(nextPaid),
              balancePaise: BigInt(nextBal),
              paymentStatus: nextPaid === 0 ? 'UNPAID' : nextBal === 0 ? 'PAID' : 'PARTIAL',
            },
          });
        }
        if (alloc.purchaseId) {
          const pur = await tx.purchase.findUniqueOrThrow({ where: { id: alloc.purchaseId } });
          const nextPaid = Math.max(0, toPaiseNumber(pur.paidPaise) - amt);
          const nextBal = toPaiseNumber(pur.grandTotalPaise) - nextPaid;
          await tx.purchase.update({
            where: { id: pur.id },
            data: {
              paidPaise: BigInt(nextPaid),
              balancePaise: BigInt(nextBal),
              paymentStatus: nextPaid === 0 ? 'UNPAID' : nextBal === 0 ? 'PAID' : 'PARTIAL',
            },
          });
        }
      }

      return tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'VOIDED',
          voidReason: input.reason,
          voidedAt: new Date(),
        },
        include: {
          customer: { select: { name: true } },
          supplier: { select: { name: true } },
          allocations: {
            include: {
              invoice: { select: { invoiceNumber: true } },
              purchase: { select: { purchaseNumber: true } },
            },
          },
        },
      });
      }),
    );

    return mapPayment(voided, { redactSupplier: options?.redactSupplier });
  },
};
