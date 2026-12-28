import { Prisma } from '@prisma/client';
import { PurchaseDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import {
  calculateDocumentTotals,
  calculateLinesWithExtraDiscount,
  determineSupplyType,
  formatDocumentNumber,
} from '../../shared/utils/gst';
import { getIstDayEnd, getIstDayStart } from '../../shared/utils/ist-date';
import { getDb } from '../database/client';
import {
  allocateNextSequence,
  lockProductsForUpdate,
  lockPurchasesForUpdate,
  withPgRetry,
} from '../database/concurrency';
import { AppServiceError } from '../../shared/errors';

type PurchaseWithItems = Prisma.PurchaseGetPayload<{
  include: { items: true };
}>;

function mapPurchase(row: PurchaseWithItems, redactSupplier = false): PurchaseDTO {
  return {
    id: row.id,
    purchaseNumber: row.purchaseNumber,
    supplierInvoiceNo: row.supplierInvoiceNo,
    purchaseDate: row.purchaseDate.toISOString(),
    dueDate: row.dueDate ? row.dueDate.toISOString() : null,
    status: row.status as PurchaseDTO['status'],
    paymentStatus: row.paymentStatus as PurchaseDTO['paymentStatus'],
    supplyType: row.supplyType as PurchaseDTO['supplyType'],
    supplierId: row.supplierId,
    supplierName: redactSupplier ? 'Internal Procurement' : row.supplierName,
    supplierGstin: redactSupplier ? '' : row.supplierGstin,
    supplierAddress: redactSupplier ? '' : row.supplierAddress,
    supplierStateCode: redactSupplier ? '' : row.supplierStateCode,
    subtotalPaise: toPaiseNumber(row.subtotalPaise),
    discountPaise: toPaiseNumber(row.discountPaise),
    taxablePaise: toPaiseNumber(row.taxablePaise),
    cgstPaise: toPaiseNumber(row.cgstPaise),
    sgstPaise: toPaiseNumber(row.sgstPaise),
    igstPaise: toPaiseNumber(row.igstPaise),
    totalTaxPaise: toPaiseNumber(row.totalTaxPaise),
    roundOffPaise: toPaiseNumber(row.roundOffPaise),
    grandTotalPaise: toPaiseNumber(row.grandTotalPaise),
    paidPaise: toPaiseNumber(row.paidPaise),
    balancePaise: toPaiseNumber(row.balancePaise),
    notes: row.notes,
    cancellationReason: row.cancellationReason,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    items: row.items.map((item) => ({
      id: item.id,
      purchaseId: item.purchaseId,
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      hsnCode: item.hsnCode,
      unit: item.unit,
      qtyMilli: item.qtyMilli,
      unitCostPaise: toPaiseNumber(item.unitCostPaise),
      discountPaise: toPaiseNumber(item.discountPaise),
      taxablePaise: toPaiseNumber(item.taxablePaise),
      gstBps: item.gstBps,
      cgstPaise: toPaiseNumber(item.cgstPaise),
      sgstPaise: toPaiseNumber(item.sgstPaise),
      igstPaise: toPaiseNumber(item.igstPaise),
      totalTaxPaise: toPaiseNumber(item.totalTaxPaise),
      lineTotalPaise: toPaiseNumber(item.lineTotalPaise),
    })),
    createdByName: row.createdByName || undefined,
    updatedByName: row.updatedByName || undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const purchaseService = {
  async list(
    filter?: {
      search?: string;
      supplierId?: number;
      status?: 'DRAFT' | 'RECEIVED' | 'CANCELLED';
      paymentStatus?: 'UNPAID' | 'PARTIAL' | 'PAID';
      fromDate?: string;
      toDate?: string;
    },
    options?: { redactSupplier?: boolean },
  ): Promise<PurchaseDTO[]> {
    const db = getDb();
    const search = filter?.search?.trim();
    const redact = options?.redactSupplier ?? false;

    const rows = await db.purchase.findMany({
      where: {
        ...(filter?.supplierId ? { supplierId: filter.supplierId } : {}),
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.paymentStatus ? { paymentStatus: filter.paymentStatus } : {}),
        ...(filter?.fromDate || filter?.toDate
          ? {
              purchaseDate: {
                ...(filter.fromDate ? { gte: getIstDayStart(filter.fromDate) } : {}),
                ...(filter.toDate ? { lte: getIstDayEnd(filter.toDate) } : {}),
              },
            }
          : {}),
        ...(search
          ? {
              OR: [
                { purchaseNumber: { contains: search, mode: 'insensitive' } },
                { supplierInvoiceNo: { contains: search, mode: 'insensitive' } },
                ...(!redact ? [{ supplierName: { contains: search, mode: 'insensitive' as const } }] : []),
              ],
            }
          : {}),
      },
      include: { items: true },
      orderBy: [{ purchaseDate: 'desc' }, { id: 'desc' }],
    });

    return rows.map((r) => mapPurchase(r, redact));
  },

  async getById(id: number, options?: { redactSupplier?: boolean }): Promise<PurchaseDTO> {
    const db = getDb();
    const row = await db.purchase.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!row) {
      throw new AppServiceError('NOT_FOUND', 'Purchase record not found');
    }
    return mapPurchase(row, options?.redactSupplier ?? false);
  },

  async save(
    input: {
      id?: number;
      expectedUpdatedAt?: string;
      supplierId?: number;
      supplierInvoiceNo: string;
      purchaseDate: string;
      dueDate?: string | null;
      supplyType?: 'INTRA_STATE' | 'INTER_STATE';
      finalize: boolean;
      extraDiscountPaise: number;
      notes: string;
      items: Array<{
        productId: number;
        qtyMilli: number;
        unitCostPaise: number;
        discountPaise: number;
        gstBps: number;
      }>;
      initialPayment?: {
        amountPaise: number;
        paymentMode: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'OTHER';
        referenceNo: string;
        notes: string;
      };
    },
    actor?: { id: number; name: string },
    options?: { redactSupplier?: boolean },
  ): Promise<PurchaseDTO> {
    const db = getDb();
    const purchaseDate = new Date(input.purchaseDate);
    const dueDate = input.dueDate ? new Date(input.dueDate) : null;

    const saved = await withPgRetry(() =>
      db.$transaction(async (tx) => {
      const settings = await tx.businessSettings.upsert({
        where: { id: 1 },
        update: {},
        create: { id: 1 },
      });

      let supplier = input.supplierId
        ? await tx.supplier.findUnique({ where: { id: input.supplierId } })
        : null;

      if (input.supplierId && !supplier) {
        throw new AppServiceError('NOT_FOUND', 'Selected supplier not found');
      }

      if (!supplier) {
        supplier =
          (await tx.supplier.findFirst({
            where: { name: 'Internal Stock Procurement' },
          })) ??
          (await tx.supplier.create({
            data: {
              name: 'Internal Stock Procurement',
              stateName: settings.stateName || 'Tamil Nadu',
              stateCode: settings.stateCode || '33',
              notes: 'System internal supplier anchor for privacy-protected purchases',
              isActive: false,
            },
          }));
      }

      if (input.id) {
        await lockPurchasesForUpdate(tx, [input.id]);
        const existing = await tx.purchase.findUnique({ where: { id: input.id } });
        if (!existing) {
          throw new AppServiceError('NOT_FOUND', 'Draft purchase not found');
        }
        if (existing.status !== 'DRAFT') {
          throw new AppServiceError(
            'IMMUTABLE_RECORD',
            'Received or cancelled purchases cannot be edited.',
          );
        }
        if (input.expectedUpdatedAt && existing.updatedAt.toISOString() !== input.expectedUpdatedAt) {
          throw new AppServiceError(
            'CONFLICT',
            'This draft purchase was modified or received by another user. Please reload and try again.',
          );
        }
      }

      const productIds = [...new Set(input.items.map((i) => i.productId))];
      await lockProductsForUpdate(tx, productIds);
      const products = await tx.product.findMany({ where: { id: { in: productIds } } });
      const productMap = new Map(products.map((p) => [p.id, p]));

      const supplyType =
        input.supplyType ?? determineSupplyType(settings.stateCode, supplier.stateCode);

      const lineInputs = input.items.map((line) => {
        const product = productMap.get(line.productId);
        if (!product) {
          throw new AppServiceError('NOT_FOUND', `Product ID ${line.productId} not found`);
        }
        return {
          line,
          product,
          calcInput: {
            qtyMilli: line.qtyMilli,
            unitPricePaise: line.unitCostPaise,
            discountPaise: line.discountPaise,
            gstBps: line.gstBps,
            supplyType,
          },
        };
      });

      const calcs = calculateLinesWithExtraDiscount(
        lineInputs.map((x) => x.calcInput),
        input.extraDiscountPaise,
      );
      const lineCalculations = lineInputs.map((x, idx) => ({
        line: x.line,
        product: x.product,
        calc: calcs[idx],
      }));

      const totals = calculateDocumentTotals(calcs, settings.enableRoundOff);

      let purchaseNumber: string;
      if (input.finalize) {
        const seq = await allocateNextSequence(tx, 'nextPurchaseNumber');
        purchaseNumber = formatDocumentNumber(
          settings.purchasePrefix,
          seq,
          purchaseDate,
          settings.financialYearStartMonth,
        );
      } else {
        purchaseNumber = input.id
          ? (await tx.purchase.findUniqueOrThrow({ where: { id: input.id } })).purchaseNumber
          : `DRAFT-PUR-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      }

      const initPayAmount = input.finalize ? (input.initialPayment?.amountPaise ?? 0) : 0;
      if (initPayAmount > totals.grandTotalPaise) {
        throw new AppServiceError(
          'INVALID_PAYMENT',
          'Initial payment cannot exceed the purchase grand total.',
        );
      }

      const balancePaise = totals.grandTotalPaise - initPayAmount;
      const paymentStatus =
        initPayAmount <= 0
          ? 'UNPAID'
          : balancePaise === 0
            ? 'PAID'
            : 'PARTIAL';

      const purchaseData = {
        purchaseNumber,
        supplierInvoiceNo: input.supplierInvoiceNo,
        purchaseDate,
        dueDate,
        status: input.finalize ? 'RECEIVED' : 'DRAFT',
        paymentStatus,
        supplyType,
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierGstin: supplier.gstin,
        supplierAddress: [supplier.address, supplier.city, supplier.pincode]
          .filter(Boolean)
          .join(', '),
        supplierStateCode: supplier.stateCode,
        subtotalPaise: BigInt(totals.subtotalPaise),
        discountPaise: BigInt(totals.discountPaise),
        taxablePaise: BigInt(totals.taxablePaise),
        cgstPaise: BigInt(totals.cgstPaise),
        sgstPaise: BigInt(totals.sgstPaise),
        igstPaise: BigInt(totals.igstPaise),
        totalTaxPaise: BigInt(totals.totalTaxPaise),
        roundOffPaise: BigInt(totals.roundOffPaise),
        grandTotalPaise: BigInt(totals.grandTotalPaise),
        paidPaise: BigInt(initPayAmount),
        balancePaise: BigInt(balancePaise),
        notes: input.notes,
      };

      const itemRows = lineCalculations.map(({ line, product, calc }) => ({
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        hsnCode: product.hsnCode,
        unit: product.unit,
        qtyMilli: line.qtyMilli,
        unitCostPaise: BigInt(line.unitCostPaise),
        discountPaise: BigInt(calc.discountPaise),
        taxablePaise: BigInt(calc.taxablePaise),
        gstBps: calc.gstBps,
        cgstPaise: BigInt(calc.cgstPaise),
        sgstPaise: BigInt(calc.sgstPaise),
        igstPaise: BigInt(calc.igstPaise),
        totalTaxPaise: BigInt(calc.totalTaxPaise),
        lineTotalPaise: BigInt(calc.lineTotalPaise),
      }));

      let purchaseRecord: PurchaseWithItems;
      if (input.id) {
        await tx.purchaseItem.deleteMany({ where: { purchaseId: input.id } });
        purchaseRecord = await tx.purchase.update({
          where: { id: input.id },
          data: {
            ...purchaseData,
            ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
            items: { create: itemRows },
          },
          include: { items: true },
        });
      } else {
        purchaseRecord = await tx.purchase.create({
          data: {
            ...purchaseData,
            createdByUserId: actor?.id ?? null,
            updatedByUserId: actor?.id ?? null,
            createdByName: actor?.name ?? '',
            updatedByName: actor?.name ?? '',
            items: { create: itemRows },
          },
          include: { items: true },
        });
      }

      if (input.finalize) {
        // Increase stock atomically per line item
        for (const { line, product } of lineCalculations) {
          const freshProd = await tx.product.findUniqueOrThrow({ where: { id: product.id } });
          const afterMilli = freshProd.stockMilli + line.qtyMilli;
          await tx.product.update({
            where: { id: product.id },
            data: {
              stockMilli: afterMilli,
              purchasePricePaise: BigInt(line.unitCostPaise),
            },
          });
          await tx.stockMovement.create({
            data: {
              productId: product.id,
              movementType: 'PURCHASE_IN',
              qtyChangeMilli: line.qtyMilli,
              beforeMilli: freshProd.stockMilli,
              afterMilli,
              unitCostPaise: BigInt(line.unitCostPaise),
              referenceType: 'PURCHASE',
              referenceId: purchaseRecord.id,
              referenceNumber: purchaseRecord.purchaseNumber,
              reason: 'Stock received via purchase',
            },
          });
        }

        if (initPayAmount > 0 && input.initialPayment) {
          const paySeq = await allocateNextSequence(tx, 'nextPaymentNumber');
          const receiptNumber = formatDocumentNumber(
            settings.paymentPrefix,
            paySeq,
            purchaseDate,
            settings.financialYearStartMonth,
          );

          await tx.payment.create({
            data: {
              receiptNumber,
              partyType: 'SUPPLIER',
              direction: 'PAID',
              supplierId: supplier.id,
              paymentDate: purchaseDate,
              amountPaise: BigInt(initPayAmount),
              paymentMode: input.initialPayment.paymentMode,
              referenceNo: input.initialPayment.referenceNo,
              notes: input.initialPayment.notes || `Paid against ${purchaseRecord.purchaseNumber}`,
              createdByUserId: actor?.id ?? null,
              createdByName: actor?.name ?? '',
              allocations: {
                create: {
                  purchaseId: purchaseRecord.id,
                  allocatedPaise: BigInt(initPayAmount),
                },
              },
            },
          });
        }
      }

      return purchaseRecord;
      }),
    );

    return mapPurchase(saved, options?.redactSupplier ?? false);
  },

  async cancel(
    input: { id: number; reason: string },
    actor?: { id: number; name: string },
    options?: { redactSupplier?: boolean },
  ): Promise<PurchaseDTO> {
    const db = getDb();
    const updated = await withPgRetry(() =>
      db.$transaction(async (tx) => {
      await lockPurchasesForUpdate(tx, [input.id]);
      const purchase = await tx.purchase.findUnique({
        where: { id: input.id },
        include: { items: true },
      });
      if (!purchase) {
        throw new AppServiceError('NOT_FOUND', 'Purchase record not found');
      }
      if (purchase.status !== 'RECEIVED') {
        throw new AppServiceError(
          'INVALID_STATE',
          'Only received purchases can be cancelled.',
        );
      }

      if (toPaiseNumber(purchase.paidPaise) > 0) {
        throw new AppServiceError(
          'PAYMENTS_EXIST',
          'Void linked supplier payment(s) first before cancelling this purchase.',
        );
      }

      await lockProductsForUpdate(
        tx,
        purchase.items.map((item) => item.productId),
      );

      for (const item of purchase.items) {
        const prod = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        const afterMilli = prod.stockMilli - item.qtyMilli;
        if (afterMilli < 0) {
          throw new AppServiceError(
            'INSUFFICIENT_STOCK',
            `Cannot cancel purchase: stock for "${item.productName}" has already been sold (available ${prod.stockMilli / 1000} ${item.unit}, purchase qty ${item.qtyMilli / 1000}).`,
          );
        }
        await tx.product.update({
          where: { id: prod.id },
          data: { stockMilli: afterMilli },
        });
        await tx.stockMovement.create({
          data: {
            productId: prod.id,
            movementType: 'PURCHASE_CANCEL_OUT',
            qtyChangeMilli: -item.qtyMilli,
            beforeMilli: prod.stockMilli,
            afterMilli,
            unitCostPaise: item.unitCostPaise,
            referenceType: 'PURCHASE',
            referenceId: purchase.id,
            referenceNumber: purchase.purchaseNumber,
            reason: `Purchase cancelled: ${input.reason}`,
          },
        });
      }

      return tx.purchase.update({
        where: { id: purchase.id },
        data: {
          status: 'CANCELLED',
          cancellationReason: input.reason,
          cancelledAt: new Date(),
          ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
        },
        include: { items: true },
      });
      }),
    );

    return mapPurchase(updated, options?.redactSupplier ?? false);
  },

  async deleteDraft(id: number): Promise<{ deleted: boolean }> {
    const db = getDb();
    const purchase = await db.purchase.findUnique({ where: { id } });
    if (!purchase) {
      throw new AppServiceError('NOT_FOUND', 'Purchase not found');
    }
    if (purchase.status !== 'DRAFT') {
      throw new AppServiceError(
        'IMMUTABLE_RECORD',
        'Only draft purchases can be deleted. Use Cancel for received purchases.',
      );
    }
    await db.purchase.delete({ where: { id } });
    return { deleted: true };
  },
};
