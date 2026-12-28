import { Prisma } from '@prisma/client';
import { hasPermission, UserRole } from '../../shared/constants/permissions';
import { SalesInvoiceDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import {
  calculateDocumentTotals,
  calculateLinesWithExtraDiscount,
  determineSupplyType,
  formatDocumentNumber,
  GstMode,
  PriceType,
} from '../../shared/utils/gst';
import { formatQty } from '../../shared/utils/quantity';
import { getIstDayEnd, getIstDayStart } from '../../shared/utils/ist-date';
import { getDb } from '../database/client';
import {
  allocateNextSequence,
  lockInvoicesForUpdate,
  lockProductsForUpdate,
  withPgRetry,
} from '../database/concurrency';
import { AppServiceError } from '../../shared/errors';

type InvoiceWithItems = Prisma.SalesInvoiceGetPayload<{
  include: { items: true };
}>;

export function mapInvoice(row: InvoiceWithItems): SalesInvoiceDTO {
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    invoiceDate: row.invoiceDate.toISOString(),
    dueDate: row.dueDate ? row.dueDate.toISOString() : null,
    status: row.status as SalesInvoiceDTO['status'],
    paymentStatus: row.paymentStatus as SalesInvoiceDTO['paymentStatus'],
    supplyType: row.supplyType as SalesInvoiceDTO['supplyType'],
    priceType: (row.priceType === 'RETAIL' ? 'RETAIL' : 'WHOLESALE') as PriceType,
    customerId: row.customerId,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerGstin: row.customerGstin,
    customerAddress: row.customerAddress,
    customerStateName: row.customerStateName,
    customerStateCode: row.customerStateCode,
    businessNameSnapshot: row.businessNameSnapshot,
    businessGstinSnapshot: row.businessGstinSnapshot,
    businessAddressSnapshot: row.businessAddressSnapshot,
    businessStateCodeSnapshot: row.businessStateCodeSnapshot,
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
    terms: row.terms,
    cancellationReason: row.cancellationReason,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    items: row.items.map((item) => ({
      id: item.id,
      invoiceId: item.invoiceId,
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      hsnCode: item.hsnCode,
      unit: item.unit,
      qtyMilli: item.qtyMilli,
      unitPricePaise: toPaiseNumber(item.unitPricePaise),
      priceTypeSnapshot: (item.priceTypeSnapshot === 'RETAIL' ? 'RETAIL' : 'WHOLESALE') as PriceType,
      gstModeSnapshot: (item.gstModeSnapshot === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE') as GstMode,
      listPricePaiseSnapshot:
        item.listPricePaiseSnapshot !== null && item.listPricePaiseSnapshot !== undefined
          ? toPaiseNumber(item.listPricePaiseSnapshot)
          : null,
      isPriceOverridden: item.isPriceOverridden,
      discountBps: item.discountBps,
      discountPaise: toPaiseNumber(item.discountPaise),
      taxablePaise: toPaiseNumber(item.taxablePaise),
      gstBps: item.gstBps,
      cgstPaise: toPaiseNumber(item.cgstPaise),
      sgstPaise: toPaiseNumber(item.sgstPaise),
      igstPaise: toPaiseNumber(item.igstPaise),
      totalTaxPaise: toPaiseNumber(item.totalTaxPaise),
      lineTotalPaise: toPaiseNumber(item.lineTotalPaise),
      costPricePaiseSnapshot: toPaiseNumber(item.costPricePaiseSnapshot),
    })),
    createdByName: row.createdByName || undefined,
    updatedByName: row.updatedByName || undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const invoiceService = {
  async list(filter?: {
    search?: string;
    customerId?: number;
    status?: 'DRAFT' | 'FINALIZED' | 'CANCELLED';
    paymentStatus?: 'UNPAID' | 'PARTIAL' | 'PAID';
    priceType?: PriceType;
    fromDate?: string;
    toDate?: string;
    limit?: number;
  }): Promise<SalesInvoiceDTO[]> {
    const db = getDb();
    const search = filter?.search?.trim();

    const rows = await db.salesInvoice.findMany({
      where: {
        ...(filter?.customerId ? { customerId: filter.customerId } : {}),
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.paymentStatus ? { paymentStatus: filter.paymentStatus } : {}),
        ...(filter?.priceType ? { priceType: filter.priceType } : {}),
        ...(filter?.fromDate || filter?.toDate
          ? {
              invoiceDate: {
                ...(filter.fromDate ? { gte: getIstDayStart(filter.fromDate) } : {}),
                ...(filter.toDate ? { lte: getIstDayEnd(filter.toDate) } : {}),
              },
            }
          : {}),
        ...(search
          ? {
              OR: [
                { invoiceNumber: { contains: search, mode: 'insensitive' } },
                { customerName: { contains: search, mode: 'insensitive' } },
                { customerGstin: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: { items: true },
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
      ...(filter?.limit ? { take: filter.limit } : {}),
    });

    return rows.map(mapInvoice);
  },

  async getById(id: number): Promise<SalesInvoiceDTO> {
    const db = getDb();
    const row = await db.salesInvoice.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!row) {
      throw new AppServiceError('NOT_FOUND', 'Sales invoice not found');
    }
    return mapInvoice(row);
  },

  async save(
    input: {
      id?: number;
      expectedUpdatedAt?: string;
      customerId: number;
      invoiceDate: string;
      dueDate?: string | null;
      supplyType?: 'INTRA_STATE' | 'INTER_STATE';
      priceType?: PriceType;
      finalize: boolean;
      extraDiscountPaise: number;
      notes: string;
      terms: string;
      items: Array<{
        productId: number;
        qtyMilli: number;
        unitPricePaise: number;
        gstModeSnapshot?: GstMode;
        isPriceOverridden?: boolean;
        discountBps: number;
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
    actor?: { id: number; name: string; role: UserRole },
  ): Promise<SalesInvoiceDTO> {
    if (actor && !hasPermission(actor.role, 'billing.applyDiscount')) {
      const hasExtraDiscount = (input.extraDiscountPaise ?? 0) > 0;
      const hasLineDiscount = input.items.some(
        (item) => (item.discountBps ?? 0) > 0 || (item.discountPaise ?? 0) > 0,
      );
      if (hasExtraDiscount || hasLineDiscount) {
        throw new AppServiceError(
          'FORBIDDEN',
          'Employees are not permitted to apply item or invoice discounts.',
        );
      }
    }

    const db = getDb();
    const invoiceDate = new Date(input.invoiceDate);
    const dueDate = input.dueDate ? new Date(input.dueDate) : null;

    const saved = await withPgRetry(() =>
      db.$transaction(async (tx) => {
      const settings = await tx.businessSettings.upsert({
        where: { id: 1 },
        update: {},
        create: { id: 1 },
      });

      const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
      if (!customer) {
        throw new AppServiceError('NOT_FOUND', 'Selected customer not found');
      }

      let existingDraft: InvoiceWithItems | null = null;
      if (input.id) {
        await lockInvoicesForUpdate(tx, [input.id]);
        existingDraft = await tx.salesInvoice.findUnique({
          where: { id: input.id },
          include: { items: true },
        });
        if (!existingDraft) {
          throw new AppServiceError('NOT_FOUND', 'Draft invoice not found');
        }
        if (existingDraft.status !== 'DRAFT') {
          throw new AppServiceError(
            'IMMUTABLE_RECORD',
            'Finalized or cancelled invoices cannot be edited.',
          );
        }
        if (
          input.expectedUpdatedAt &&
          existingDraft.updatedAt.toISOString() !== input.expectedUpdatedAt
        ) {
          throw new AppServiceError(
            'CONFLICT',
            'This draft invoice was modified or finalized by another user. Please reload and try again.',
          );
        }
      }

      const productIds = [...new Set(input.items.map((i) => i.productId))];
      await lockProductsForUpdate(tx, productIds);
      const products = await tx.product.findMany({ where: { id: { in: productIds } } });
      const productMap = new Map(products.map((p) => [p.id, p]));

      // Verify stock availability aggregated by product before finalizing (unless explicitly permitted)
      if (input.finalize && !settings.allowNegativeStock) {
        const requestedByProduct = new Map<number, number>();
        for (const item of input.items) {
          requestedByProduct.set(
            item.productId,
            (requestedByProduct.get(item.productId) ?? 0) + item.qtyMilli,
          );
        }
        for (const [prodId, reqMilli] of requestedByProduct.entries()) {
          const prod = productMap.get(prodId);
          if (!prod) {
            throw new AppServiceError('NOT_FOUND', `Product ID ${prodId} not found`);
          }
          if (prod.stockMilli < reqMilli) {
            throw new AppServiceError(
              'INSUFFICIENT_STOCK',
              `Insufficient stock for "${prod.name}". Available: ${formatQty(prod.stockMilli, prod.unit)}, Requested: ${formatQty(reqMilli, prod.unit)}.`,
            );
          }
        }
      }

      const supplyType =
        input.supplyType ?? determineSupplyType(settings.stateCode, customer.stateCode);
      const priceType: PriceType =
        input.priceType ??
        (customer.defaultPriceType === 'RETAIL' ? 'RETAIL' : 'WHOLESALE');
      const priceLabel = priceType === 'RETAIL' ? 'Retail' : 'Wholesale';
      const canOverridePrice =
        !actor || actor.role === 'ADMIN' || settings.allowEmployeePriceOverride;

      // Consume saved draft items safely by matching position/properties for Employee draft finalization checks
      const unusedDraftIndices = new Set<number>(
        existingDraft ? existingDraft.items.map((_, idx) => idx) : [],
      );
      if (existingDraft && !canOverridePrice && existingDraft.priceType !== priceType) {
        const draftHadOverride = existingDraft.items.some((d) => d.isPriceOverridden);
        if (draftHadOverride) {
          throw new AppServiceError(
            'FORBIDDEN',
            'Price type cannot be changed on an Admin-priced draft by an Employee.',
          );
        }
      }

      const lineInputs = input.items.map((line) => {
        const product = productMap.get(line.productId);
        if (!product) {
          throw new AppServiceError('NOT_FOUND', `Product ID ${line.productId} not found`);
        }

        const rawListPrice =
          priceType === 'RETAIL' ? product.retailPricePaise : product.wholesalePricePaise;
        const listGstMode: GstMode =
          (priceType === 'RETAIL' ? product.retailGstMode : product.wholesaleGstMode) === 'INCLUSIVE'
            ? 'INCLUSIVE'
            : 'EXCLUSIVE';
        const listPricePaise =
          rawListPrice !== null && rawListPrice !== undefined ? toPaiseNumber(rawListPrice) : null;

        // Check if this line matches an unchanged item from a saved draft
        let matchedDraftItem: InvoiceWithItems['items'][number] | null = null;
        if (existingDraft && existingDraft.priceType === priceType) {
          for (const dIdx of unusedDraftIndices) {
            const d = existingDraft.items[dIdx];
            const dMode: GstMode = d.gstModeSnapshot === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';
            if (
              d.productId === line.productId &&
              toPaiseNumber(d.unitPricePaise) === line.unitPricePaise &&
              dMode === (line.gstModeSnapshot ?? dMode) &&
              Boolean(line.isPriceOverridden) === d.isPriceOverridden
            ) {
              matchedDraftItem = d;
              unusedDraftIndices.delete(dIdx);
              break;
            }
          }
        }

        if (!matchedDraftItem && (listPricePaise === null || listPricePaise <= 0)) {
          throw new AppServiceError(
            'MISSING_PRICE',
            `Product "${product.name}" (${product.sku}) does not have a ${priceLabel} price set.`,
          );
        }

        const effectiveListSnapshot =
          matchedDraftItem?.listPricePaiseSnapshot !== null &&
          matchedDraftItem?.listPricePaiseSnapshot !== undefined
            ? toPaiseNumber(matchedDraftItem.listPricePaiseSnapshot)
            : listPricePaise;
        const effectiveGstMode: GstMode = matchedDraftItem
          ? matchedDraftItem.gstModeSnapshot === 'INCLUSIVE'
            ? 'INCLUSIVE'
            : 'EXCLUSIVE'
          : (line.gstModeSnapshot ?? listGstMode);

        const isPriceMatchesList = listPricePaise !== null && line.unitPricePaise === listPricePaise;
        const isModeMatchesList = effectiveGstMode === listGstMode;

        if (!canOverridePrice) {
          if (matchedDraftItem) {
            // Employee may finalize an Admin-saved draft only if every price & flag on the saved item is unchanged
          } else if (!isPriceMatchesList || !isModeMatchesList || line.isPriceOverridden) {
            throw new AppServiceError(
              'FORBIDDEN',
              'Employees are not permitted to override item prices.',
            );
          }
        }

        const resolvedOverridden = matchedDraftItem
          ? matchedDraftItem.isPriceOverridden
          : effectiveListSnapshot !== null
            ? line.unitPricePaise !== effectiveListSnapshot
            : true;

        return {
          line,
          product,
          priceTypeSnapshot: priceType,
          gstModeSnapshot: effectiveGstMode,
          listPricePaiseSnapshot: effectiveListSnapshot,
          isPriceOverridden: resolvedOverridden,
          calcInput: {
            qtyMilli: line.qtyMilli,
            unitPricePaise: line.unitPricePaise,
            discountBps: line.discountBps,
            discountPaise: line.discountPaise,
            gstBps: line.gstBps,
            gstMode: effectiveGstMode,
            supplyType,
          },
        };
      });

      if (existingDraft && !canOverridePrice) {
        for (const unconsumedIdx of unusedDraftIndices) {
          if (existingDraft.items[unconsumedIdx].isPriceOverridden) {
            throw new AppServiceError(
              'FORBIDDEN',
              'Employees cannot alter or remove Admin-priced lines on a saved draft.',
            );
          }
        }
      }

      const calcs = calculateLinesWithExtraDiscount(
        lineInputs.map((x) => x.calcInput),
        input.extraDiscountPaise,
      );
      const lineCalculations = lineInputs.map((x, idx) => ({
        ...x,
        calc: calcs[idx],
      }));

      const totals = calculateDocumentTotals(calcs, settings.enableRoundOff);

      let invoiceNumber: string;
      if (input.finalize) {
        const seq = await allocateNextSequence(tx, 'nextInvoiceNumber');
        invoiceNumber = formatDocumentNumber(
          settings.invoicePrefix,
          seq,
          invoiceDate,
          settings.financialYearStartMonth,
        );
      } else {
        invoiceNumber = input.id
          ? (await tx.salesInvoice.findUniqueOrThrow({ where: { id: input.id } })).invoiceNumber
          : `DRAFT-INV-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      }

      const initPayAmount = input.finalize ? (input.initialPayment?.amountPaise ?? 0) : 0;
      if (initPayAmount > totals.grandTotalPaise) {
        throw new AppServiceError(
          'INVALID_PAYMENT',
          'Payment received cannot exceed the invoice grand total.',
        );
      }

      const balancePaise = totals.grandTotalPaise - initPayAmount;
      const paymentStatus =
        initPayAmount <= 0
          ? 'UNPAID'
          : balancePaise === 0
            ? 'PAID'
            : 'PARTIAL';

      const invoiceData = {
        invoiceNumber,
        invoiceDate,
        dueDate,
        status: input.finalize ? 'FINALIZED' : 'DRAFT',
        paymentStatus,
        supplyType,
        priceType,
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        customerGstin: customer.gstin,
        customerAddress: [customer.address, customer.city, customer.pincode]
          .filter(Boolean)
          .join(', '),
        customerStateName: customer.stateName,
        customerStateCode: customer.stateCode,
        businessNameSnapshot: settings.businessName,
        businessGstinSnapshot: settings.gstin,
        businessAddressSnapshot: [settings.address, settings.city, settings.pincode]
          .filter(Boolean)
          .join(', '),
        businessStateCodeSnapshot: settings.stateCode,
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
        terms: input.terms || settings.defaultTerms,
      };

      const itemRows = lineCalculations.map(
        ({
          line,
          product,
          calc,
          priceTypeSnapshot,
          gstModeSnapshot,
          listPricePaiseSnapshot,
          isPriceOverridden,
        }) => ({
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          hsnCode: product.hsnCode,
          unit: product.unit,
          qtyMilli: line.qtyMilli,
          unitPricePaise: BigInt(line.unitPricePaise),
          priceTypeSnapshot,
          gstModeSnapshot,
          listPricePaiseSnapshot:
            listPricePaiseSnapshot !== null ? BigInt(listPricePaiseSnapshot) : null,
          isPriceOverridden,
          discountBps: calc.discountBps,
        discountPaise: BigInt(calc.discountPaise),
        taxablePaise: BigInt(calc.taxablePaise),
        gstBps: calc.gstBps,
        cgstPaise: BigInt(calc.cgstPaise),
        sgstPaise: BigInt(calc.sgstPaise),
        igstPaise: BigInt(calc.igstPaise),
        totalTaxPaise: BigInt(calc.totalTaxPaise),
        lineTotalPaise: BigInt(calc.lineTotalPaise),
        costPricePaiseSnapshot: product.purchasePricePaise,
      }));

      let invoiceRecord: InvoiceWithItems;
      if (input.id) {
        await tx.salesInvoiceItem.deleteMany({ where: { invoiceId: input.id } });
        invoiceRecord = await tx.salesInvoice.update({
          where: { id: input.id },
          data: {
            ...invoiceData,
            ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
            items: { create: itemRows },
          },
          include: { items: true },
        });
      } else {
        invoiceRecord = await tx.salesInvoice.create({
          data: {
            ...invoiceData,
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
        for (const { line, product } of lineCalculations) {
          const freshProd = await tx.product.findUniqueOrThrow({ where: { id: product.id } });
          const afterMilli = freshProd.stockMilli - line.qtyMilli;
          if (!settings.allowNegativeStock && afterMilli < 0) {
            throw new AppServiceError(
              'INSUFFICIENT_STOCK',
              `Stock changed concurrently for "${freshProd.name}".`,
            );
          }
          await tx.product.update({
            where: { id: product.id },
            data: { stockMilli: afterMilli },
          });
          await tx.stockMovement.create({
            data: {
              productId: product.id,
              movementType: 'SALE_OUT',
              qtyChangeMilli: -line.qtyMilli,
              beforeMilli: freshProd.stockMilli,
              afterMilli,
              unitCostPaise: freshProd.purchasePricePaise,
              referenceType: 'INVOICE',
              referenceId: invoiceRecord.id,
              referenceNumber: invoiceRecord.invoiceNumber,
              reason: `Sold to ${customer.name}`,
            },
          });
        }

        if (initPayAmount > 0 && input.initialPayment) {
          const paySeq = await allocateNextSequence(tx, 'nextPaymentNumber');
          const receiptNumber = formatDocumentNumber(
            settings.paymentPrefix,
            paySeq,
            invoiceDate,
            settings.financialYearStartMonth,
          );

          await tx.payment.create({
            data: {
              receiptNumber,
              partyType: 'CUSTOMER',
              direction: 'RECEIVED',
              customerId: customer.id,
              paymentDate: invoiceDate,
              amountPaise: BigInt(initPayAmount),
              paymentMode: input.initialPayment.paymentMode,
              referenceNo: input.initialPayment.referenceNo,
              notes:
                input.initialPayment.notes ||
                `Received against ${invoiceRecord.invoiceNumber}`,
              createdByUserId: actor?.id ?? null,
              createdByName: actor?.name ?? '',
              allocations: {
                create: {
                  invoiceId: invoiceRecord.id,
                  allocatedPaise: BigInt(initPayAmount),
                },
              },
            },
          });
        }
      }

      return invoiceRecord;
      }),
    );

    return mapInvoice(saved);
  },

  async cancel(
    input: { id: number; reason: string },
    actor?: { id: number; name: string },
  ): Promise<SalesInvoiceDTO> {
    const db = getDb();
    const updated = await withPgRetry(() =>
      db.$transaction(async (tx) => {
      await lockInvoicesForUpdate(tx, [input.id]);
      const invoice = await tx.salesInvoice.findUnique({
        where: { id: input.id },
        include: { items: true },
      });
      if (!invoice) {
        throw new AppServiceError('NOT_FOUND', 'Sales invoice not found');
      }
      if (invoice.status !== 'FINALIZED') {
        throw new AppServiceError('INVALID_STATE', 'Only finalized invoices can be cancelled.');
      }
      if (toPaiseNumber(invoice.paidPaise) > 0) {
        throw new AppServiceError(
          'PAYMENTS_EXIST',
          'Void linked customer payment receipt(s) first before cancelling this invoice.',
        );
      }

      await lockProductsForUpdate(
        tx,
        invoice.items.map((item) => item.productId),
      );

      for (const item of invoice.items) {
        const prod = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        const afterMilli = prod.stockMilli + item.qtyMilli;
        await tx.product.update({
          where: { id: prod.id },
          data: { stockMilli: afterMilli },
        });
        await tx.stockMovement.create({
          data: {
            productId: prod.id,
            movementType: 'SALE_CANCEL_IN',
            qtyChangeMilli: item.qtyMilli,
            beforeMilli: prod.stockMilli,
            afterMilli,
            unitCostPaise: item.costPricePaiseSnapshot,
            referenceType: 'INVOICE',
            referenceId: invoice.id,
            referenceNumber: invoice.invoiceNumber,
            reason: `Invoice cancelled: ${input.reason}`,
          },
        });
      }

      return tx.salesInvoice.update({
        where: { id: invoice.id },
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

    return mapInvoice(updated);
  },

  async deleteDraft(id: number): Promise<{ deleted: boolean }> {
    const db = getDb();
    const invoice = await db.salesInvoice.findUnique({ where: { id } });
    if (!invoice) {
      throw new AppServiceError('NOT_FOUND', 'Invoice not found');
    }
    if (invoice.status !== 'DRAFT') {
      throw new AppServiceError(
        'IMMUTABLE_RECORD',
        'Only draft invoices can be deleted. Use Cancel for finalized invoices.',
      );
    }
    await db.salesInvoice.delete({ where: { id } });
    return { deleted: true };
  },
};
