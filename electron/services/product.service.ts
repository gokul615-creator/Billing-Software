import { Prisma } from '@prisma/client';
import { BulkPriceUpdateResultDTO, ProductDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { GstMode } from '../../shared/utils/gst';
import {
  BulkPriceTarget,
  computeRupeeAdjustedCell,
  PriceAdjustmentDirection,
} from '../../shared/utils/product-import';
import { getDb } from '../database/client';
import { lockProductsForUpdate, withPgRetry } from '../database/concurrency';
import { AppServiceError } from '../../shared/errors';

type ProductWithCategory = Prisma.ProductGetPayload<{
  include: { category: { select: { name: true } } };
}>;

function normalizeGstMode(val?: string | null): GstMode {
  return val === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';
}

function resolveProductPrices(input: {
  sellingPricePaise?: number;
  wholesalePricePaise?: number | null;
  retailPricePaise?: number | null;
}) {
  const wholesale =
    input.wholesalePricePaise !== undefined
      ? input.wholesalePricePaise
      : input.sellingPricePaise !== undefined && input.sellingPricePaise > 0
        ? input.sellingPricePaise
        : null;
  const retail = input.retailPricePaise !== undefined ? input.retailPricePaise : null;
  const syncedSelling = wholesale ?? retail ?? input.sellingPricePaise ?? 0;
  return { wholesale, retail, syncedSelling };
}

export function mapProduct(row: ProductWithCategory): ProductDTO {
  const wholesalePricePaise =
    row.wholesalePricePaise !== null && row.wholesalePricePaise !== undefined
      ? toPaiseNumber(row.wholesalePricePaise)
      : null;
  const retailPricePaise =
    row.retailPricePaise !== null && row.retailPricePaise !== undefined
      ? toPaiseNumber(row.retailPricePaise)
      : null;

  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    barcode: row.barcode,
    hsnCode: row.hsnCode,
    description: row.description,
    categoryId: row.categoryId,
    categoryName: row.category?.name ?? null,
    unit: row.unit,
    purchasePricePaise: toPaiseNumber(row.purchasePricePaise),
    sellingPricePaise: toPaiseNumber(row.sellingPricePaise),
    wholesalePricePaise,
    wholesaleGstMode: normalizeGstMode(row.wholesaleGstMode),
    retailPricePaise,
    retailGstMode: normalizeGstMode(row.retailGstMode),
    retailPriceMissing: retailPricePaise === null || retailPricePaise <= 0,
    wholesalePriceMissing: wholesalePricePaise === null || wholesalePricePaise <= 0,
    mrpPaise: row.mrpPaise !== null ? toPaiseNumber(row.mrpPaise) : null,
    gstBps: row.gstBps,
    stockMilli: row.stockMilli,
    minStockMilli: row.minStockMilli,
    isActive: row.isActive,
    createdByName: row.createdByName || undefined,
    updatedByName: row.updatedByName || undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const productService = {
  async list(filter?: {
    search?: string;
    categoryId?: number;
    activeOnly?: boolean;
    lowStockOnly?: boolean;
    priceMissing?: 'ANY' | 'RETAIL' | 'WHOLESALE';
  }): Promise<ProductDTO[]> {
    const db = getDb();
    const search = filter?.search?.trim();

    const where: Prisma.ProductWhereInput = {
      ...(filter?.activeOnly ? { isActive: true } : {}),
      ...(filter?.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { sku: { contains: search, mode: 'insensitive' } },
              { hsnCode: { contains: search, mode: 'insensitive' } },
              { barcode: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const rows = await db.product.findMany({
      where,
      include: { category: { select: { name: true } } },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    let mapped = rows.map(mapProduct);
    if (filter?.lowStockOnly) {
      mapped = mapped.filter((p) => p.stockMilli <= p.minStockMilli);
    }
    if (filter?.priceMissing === 'RETAIL') {
      mapped = mapped.filter((p) => p.retailPriceMissing);
    } else if (filter?.priceMissing === 'WHOLESALE') {
      mapped = mapped.filter((p) => p.wholesalePriceMissing);
    } else if (filter?.priceMissing === 'ANY') {
      mapped = mapped.filter((p) => p.retailPriceMissing || p.wholesalePriceMissing);
    }
    return mapped;
  },

  async getById(id: number): Promise<ProductDTO> {
    const db = getDb();
    const row = await db.product.findUnique({
      where: { id },
      include: { category: { select: { name: true } } },
    });
    if (!row) {
      throw new AppServiceError('NOT_FOUND', 'Product not found');
    }
    return mapProduct(row);
  },

  async create(
    input: {
      name: string;
      sku: string;
      barcode: string;
      hsnCode: string;
      description: string;
      categoryId?: number | null;
      unit: string;
      purchasePricePaise: number;
      sellingPricePaise?: number;
      wholesalePricePaise?: number | null;
      wholesaleGstMode?: GstMode;
      retailPricePaise?: number | null;
      retailGstMode?: GstMode;
      mrpPaise?: number | null;
      gstBps: number;
      stockMilli: number;
      minStockMilli: number;
    },
    actor?: { id: number; name: string },
  ): Promise<ProductDTO> {
    const db = getDb();
    const { wholesale, retail, syncedSelling } = resolveProductPrices(input);

    const created = await db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          name: input.name,
          sku: input.sku.toUpperCase(),
          barcode: input.barcode,
          hsnCode: input.hsnCode,
          description: input.description,
          categoryId: input.categoryId ?? null,
          unit: input.unit.toUpperCase(),
          purchasePricePaise: BigInt(input.purchasePricePaise),
          sellingPricePaise: BigInt(syncedSelling),
          wholesalePricePaise: wholesale !== null ? BigInt(wholesale) : null,
          wholesaleGstMode: input.wholesaleGstMode ?? 'EXCLUSIVE',
          retailPricePaise: retail !== null ? BigInt(retail) : null,
          retailGstMode: input.retailGstMode ?? 'EXCLUSIVE',
          mrpPaise: input.mrpPaise !== null && input.mrpPaise !== undefined ? BigInt(input.mrpPaise) : null,
          gstBps: input.gstBps,
          stockMilli: input.stockMilli,
          minStockMilli: input.minStockMilli,
          createdByUserId: actor?.id ?? null,
          updatedByUserId: actor?.id ?? null,
          createdByName: actor?.name ?? '',
          updatedByName: actor?.name ?? '',
        },
        include: { category: { select: { name: true } } },
      });

      if (input.stockMilli > 0) {
        await tx.stockMovement.create({
          data: {
            productId: product.id,
            movementType: 'OPENING_STOCK',
            qtyChangeMilli: input.stockMilli,
            beforeMilli: 0,
            afterMilli: input.stockMilli,
            unitCostPaise: BigInt(input.purchasePricePaise),
            referenceType: 'OPENING',
            referenceId: product.id,
            referenceNumber: product.sku,
            reason: 'Initial opening stock on product creation',
          },
        });
      }

      return product;
    });

    return mapProduct(created);
  },

  async update(
    input: {
      id: number;
      name: string;
      sku: string;
      barcode: string;
      hsnCode: string;
      description: string;
      categoryId?: number | null;
      unit: string;
      purchasePricePaise: number;
      sellingPricePaise?: number;
      wholesalePricePaise?: number | null;
      wholesaleGstMode?: GstMode;
      retailPricePaise?: number | null;
      retailGstMode?: GstMode;
      mrpPaise?: number | null;
      gstBps: number;
      minStockMilli: number;
      isActive?: boolean;
    },
    actor?: { id: number; name: string },
  ): Promise<ProductDTO> {
    const db = getDb();
    const existing = await db.product.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Product not found');
    }

    const { wholesale, retail, syncedSelling } = resolveProductPrices(input);

    const updated = await db.product.update({
      where: { id: input.id },
      data: {
        name: input.name,
        sku: input.sku.toUpperCase(),
        barcode: input.barcode,
        hsnCode: input.hsnCode,
        description: input.description,
        categoryId: input.categoryId ?? null,
        unit: input.unit.toUpperCase(),
        purchasePricePaise: BigInt(input.purchasePricePaise),
        sellingPricePaise: BigInt(syncedSelling),
        wholesalePricePaise: wholesale !== null ? BigInt(wholesale) : null,
        wholesaleGstMode: input.wholesaleGstMode ?? normalizeGstMode(existing.wholesaleGstMode),
        retailPricePaise: retail !== null ? BigInt(retail) : null,
        retailGstMode: input.retailGstMode ?? normalizeGstMode(existing.retailGstMode),
        mrpPaise: input.mrpPaise !== null && input.mrpPaise !== undefined ? BigInt(input.mrpPaise) : null,
        gstBps: input.gstBps,
        minStockMilli: input.minStockMilli,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
      },
      include: { category: { select: { name: true } } },
    });

    return mapProduct(updated);
  },

  async applyRupeePriceChange(
    input: {
      productIds: number[];
      target: BulkPriceTarget;
      direction: PriceAdjustmentDirection;
      amountPaise: number;
    },
    actor?: { id: number; name: string },
  ): Promise<BulkPriceUpdateResultDTO> {
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new AppServiceError(
        'VALIDATION_ERROR',
        'Rupee adjustment amount must be a positive whole number of paise.',
      );
    }

    const db = getDb();
    const uniqueIds = [...new Set(input.productIds)];
    const applyWholesale = input.target === 'WHOLESALE' || input.target === 'BOTH';
    const applyRetail = input.target === 'RETAIL' || input.target === 'BOTH';

    return withPgRetry(() =>
      db.$transaction(async (tx) => {
      await lockProductsForUpdate(tx, uniqueIds);
      const products = await tx.product.findMany({
        where: { id: { in: uniqueIds } },
      });

      let updatedCount = 0;
      let skippedCount = 0;

      for (const prod of products) {
        const curWholesale =
          prod.wholesalePricePaise !== null ? toPaiseNumber(prod.wholesalePricePaise) : null;
        const curRetail =
          prod.retailPricePaise !== null ? toPaiseNumber(prod.retailPricePaise) : null;

        const nextWholesaleCell = computeRupeeAdjustedCell(
          curWholesale,
          applyWholesale,
          input.direction,
          input.amountPaise,
        );
        const nextRetailCell = computeRupeeAdjustedCell(
          curRetail,
          applyRetail,
          input.direction,
          input.amountPaise,
        );

        if (nextWholesaleCell.status === 'ERROR_NEGATIVE') {
          throw new AppServiceError(
            'INVALID_PRICE',
            `Wholesale price for "${prod.name}" (${prod.sku}) cannot fall below ₹0.00.`,
          );
        }
        if (nextRetailCell.status === 'ERROR_NEGATIVE') {
          throw new AppServiceError(
            'INVALID_PRICE',
            `Retail price for "${prod.name}" (${prod.sku}) cannot fall below ₹0.00.`,
          );
        }

        const touched =
          nextWholesaleCell.status === 'UPDATE' || nextRetailCell.status === 'UPDATE';
        if (!touched) {
          skippedCount++;
          continue;
        }

        const nextWholesale = nextWholesaleCell.newPaise;
        const nextRetail = nextRetailCell.newPaise;
        const syncedSelling = nextWholesale ?? nextRetail ?? toPaiseNumber(prod.sellingPricePaise);

        await tx.product.update({
          where: { id: prod.id },
          data: {
            wholesalePricePaise: nextWholesale !== null ? BigInt(nextWholesale) : null,
            retailPricePaise: nextRetail !== null ? BigInt(nextRetail) : null,
            sellingPricePaise: BigInt(syncedSelling),
            ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
          },
        });
        updatedCount++;
      }

      return { updatedCount, skippedCount };
      }),
    );
  },

  async toggleActive(id: number, isActive: boolean): Promise<ProductDTO> {
    const db = getDb();
    const updated = await db.product.update({
      where: { id },
      data: { isActive },
      include: { category: { select: { name: true } } },
    });
    return mapProduct(updated);
  },

  async delete(id: number): Promise<{ deleted: boolean }> {
    const db = getDb();
    const existing = await db.product.findUnique({ where: { id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Product not found');
    }

    const [salesCount, purchaseCount] = await Promise.all([
      db.salesInvoiceItem.count({ where: { productId: id } }),
      db.purchaseItem.count({ where: { productId: id } }),
    ]);

    if (salesCount > 0 || purchaseCount > 0) {
      throw new AppServiceError(
        'HAS_TRANSACTIONS',
        'This product has existing sales or purchase records and cannot be deleted. Deactivate it instead.',
      );
    }

    await db.$transaction(async (tx) => {
      await tx.stockMovement.deleteMany({ where: { productId: id } });
      await tx.product.delete({ where: { id } });
    });

    return { deleted: true };
  },
};
