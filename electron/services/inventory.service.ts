import { ProductDTO, StockMovementDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { lockProductsForUpdate, withPgRetry } from '../database/concurrency';
import { AppServiceError } from '../../shared/errors';
import { mapProduct } from './product.service';

export const inventoryService = {
  async adjustStock(input: {
    productId: number;
    direction: 'IN' | 'OUT';
    qtyMilli: number;
    unitCostPaise?: number;
    reason?: string;
  }): Promise<ProductDTO> {
    const db = getDb();
    const trimmedReason = (input.reason ?? '').trim();
    const effectiveReason =
      trimmedReason || (input.direction === 'IN' ? 'Stock added' : 'Stock removed');

    const updated = await withPgRetry(() =>
      db.$transaction(async (tx) => {
      await lockProductsForUpdate(tx, [input.productId]);
      const [product, settings] = await Promise.all([
        tx.product.findUnique({ where: { id: input.productId } }),
        tx.businessSettings.findUnique({ where: { id: 1 } }),
      ]);
      if (!product) {
        throw new AppServiceError('NOT_FOUND', 'Product not found');
      }

      const delta = input.direction === 'IN' ? input.qtyMilli : -input.qtyMilli;
      const afterMilli = product.stockMilli + delta;

      if (!settings?.allowNegativeStock && afterMilli < 0) {
        throw new AppServiceError(
          'INSUFFICIENT_STOCK',
          `Cannot reduce stock below zero for "${product.name}". Available: ${product.stockMilli / 1000} ${product.unit}`,
        );
      }

      const nextProduct = await tx.product.update({
        where: { id: product.id },
        data: { stockMilli: afterMilli },
        include: { category: { select: { name: true } } },
      });

      await tx.stockMovement.create({
        data: {
          productId: product.id,
          movementType: input.direction === 'IN' ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT',
          qtyChangeMilli: delta,
          beforeMilli: product.stockMilli,
          afterMilli,
          unitCostPaise: BigInt(input.unitCostPaise ?? toPaiseNumber(product.purchasePricePaise)),
          referenceType: 'MANUAL',
          referenceId: product.id,
          referenceNumber: product.sku,
          reason: effectiveReason,
        },
      });

      return nextProduct;
      }),
    );

    return mapProduct(updated);
  },

  async listMovements(filter?: { productId?: number; limit?: number }): Promise<StockMovementDTO[]> {
    const db = getDb();
    const rows = await db.stockMovement.findMany({
      where: filter?.productId ? { productId: filter.productId } : undefined,
      include: {
        product: { select: { name: true, sku: true, unit: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: filter?.limit ?? 200,
    });

    return rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      productName: r.product.name,
      sku: r.product.sku,
      unit: r.product.unit,
      movementType: r.movementType,
      qtyChangeMilli: r.qtyChangeMilli,
      beforeMilli: r.beforeMilli,
      afterMilli: r.afterMilli,
      unitCostPaise: toPaiseNumber(r.unitCostPaise),
      referenceType: r.referenceType,
      referenceId: r.referenceId,
      referenceNumber: r.referenceNumber,
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
    }));
  },
};
