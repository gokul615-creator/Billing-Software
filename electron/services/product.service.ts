import { Prisma } from '@prisma/client';
import { ProductDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { AppServiceError } from '../ipc/utils';

type ProductWithCategory = Prisma.ProductGetPayload<{
  include: { category: { select: { name: true } } };
}>;

export function mapProduct(row: ProductWithCategory): ProductDTO {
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
  }): Promise<ProductDTO[]> {
    const db = getDb();
    const search = filter?.search?.trim();

    const where: Prisma.ProductWhereInput = {
      ...(filter?.activeOnly ? { isActive: true } : {}),
      ...(filter?.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { sku: { contains: search } },
              { hsnCode: { contains: search } },
              { barcode: { contains: search } },
            ],
          }
        : {}),
    };

    const rows = await db.product.findMany({
      where,
      include: { category: { select: { name: true } } },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    const mapped = rows.map(mapProduct);
    if (filter?.lowStockOnly) {
      return mapped.filter((p) => p.stockMilli <= p.minStockMilli);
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
      sellingPricePaise: number;
      mrpPaise?: number | null;
      gstBps: number;
      stockMilli: number;
      minStockMilli: number;
    },
    actor?: { id: number; name: string },
  ): Promise<ProductDTO> {
    const db = getDb();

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
          sellingPricePaise: BigInt(input.sellingPricePaise),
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
      sellingPricePaise: number;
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
        sellingPricePaise: BigInt(input.sellingPricePaise),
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
