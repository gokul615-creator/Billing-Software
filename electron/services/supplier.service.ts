import { Supplier } from '@prisma/client';
import { getStateNameByCode } from '../../shared/constants/gst';
import { SupplierDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { AppServiceError } from '../../shared/errors';

interface SupplierAggregates {
  totalPurchasesPaise: number;
  totalPaidPaise: number;
  purchaseCount: number;
}

function mapSupplier(row: Supplier, agg: SupplierAggregates): SupplierDTO {
  const opening = toPaiseNumber(row.openingBalancePaise);
  const outstandingPaise = opening + agg.totalPurchasesPaise - agg.totalPaidPaise;
  return {
    id: row.id,
    name: row.name,
    contactPerson: row.contactPerson,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    address: row.address,
    city: row.city,
    stateName: row.stateName,
    stateCode: row.stateCode,
    pincode: row.pincode,
    openingBalancePaise: opening,
    notes: row.notes,
    isActive: row.isActive,
    totalPurchasesPaise: agg.totalPurchasesPaise,
    totalPaidPaise: agg.totalPaidPaise,
    outstandingPaise,
    purchaseCount: agg.purchaseCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const supplierService = {
  async list(search?: string): Promise<SupplierDTO[]> {
    const db = getDb();
    const q = search?.trim();
    const suppliers = await db.supplier.findMany({
      where: q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
              { gstin: { contains: q, mode: 'insensitive' } },
              { city: { contains: q, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    const [purchaseAggs, paymentAggs] = await Promise.all([
      db.purchase.groupBy({
        by: ['supplierId'],
        where: { status: 'RECEIVED' },
        _sum: { grandTotalPaise: true },
        _count: { id: true },
      }),
      db.payment.groupBy({
        by: ['supplierId'],
        where: { partyType: 'SUPPLIER', status: 'ACTIVE', supplierId: { not: null } },
        _sum: { amountPaise: true },
      }),
    ]);

    const purMap = new Map<number, { total: number; count: number }>();
    for (const row of purchaseAggs) {
      purMap.set(row.supplierId, {
        total: toPaiseNumber(row._sum.grandTotalPaise),
        count: row._count.id,
      });
    }

    const payMap = new Map<number, number>();
    for (const row of paymentAggs) {
      if (row.supplierId !== null) {
        payMap.set(row.supplierId, toPaiseNumber(row._sum.amountPaise));
      }
    }

    return suppliers.map((s) => {
      const pur = purMap.get(s.id);
      return mapSupplier(s, {
        totalPurchasesPaise: pur?.total ?? 0,
        totalPaidPaise: payMap.get(s.id) ?? 0,
        purchaseCount: pur?.count ?? 0,
      });
    });
  },

  async getById(id: number): Promise<SupplierDTO> {
    const db = getDb();
    const supplier = await db.supplier.findUnique({ where: { id } });
    if (!supplier) {
      throw new AppServiceError('NOT_FOUND', 'Supplier not found');
    }

    const [purAgg, payAgg] = await Promise.all([
      db.purchase.aggregate({
        where: { supplierId: id, status: 'RECEIVED' },
        _sum: { grandTotalPaise: true },
        _count: { id: true },
      }),
      db.payment.aggregate({
        where: { supplierId: id, partyType: 'SUPPLIER', status: 'ACTIVE' },
        _sum: { amountPaise: true },
      }),
    ]);

    return mapSupplier(supplier, {
      totalPurchasesPaise: toPaiseNumber(purAgg._sum.grandTotalPaise),
      totalPaidPaise: toPaiseNumber(payAgg._sum.amountPaise),
      purchaseCount: purAgg._count.id,
    });
  },

  async create(input: {
    name: string;
    contactPerson: string;
    phone: string;
    email: string;
    gstin: string;
    address: string;
    city: string;
    stateName: string;
    stateCode: string;
    pincode: string;
    openingBalancePaise: number;
    notes: string;
  }): Promise<SupplierDTO> {
    const db = getDb();
    const stateName = input.stateName || getStateNameByCode(input.stateCode);
    const created = await db.supplier.create({
      data: {
        name: input.name,
        contactPerson: input.contactPerson,
        phone: input.phone,
        email: input.email,
        gstin: input.gstin,
        address: input.address,
        city: input.city,
        stateName,
        stateCode: input.stateCode,
        pincode: input.pincode,
        openingBalancePaise: BigInt(input.openingBalancePaise),
        notes: input.notes,
      },
    });
    return mapSupplier(created, { totalPurchasesPaise: 0, totalPaidPaise: 0, purchaseCount: 0 });
  },

  async update(input: {
    id: number;
    name: string;
    contactPerson: string;
    phone: string;
    email: string;
    gstin: string;
    address: string;
    city: string;
    stateName: string;
    stateCode: string;
    pincode: string;
    openingBalancePaise: number;
    notes: string;
    isActive?: boolean;
  }): Promise<SupplierDTO> {
    const db = getDb();
    const existing = await db.supplier.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Supplier not found');
    }

    const stateName = input.stateName || getStateNameByCode(input.stateCode);
    await db.supplier.update({
      where: { id: input.id },
      data: {
        name: input.name,
        contactPerson: input.contactPerson,
        phone: input.phone,
        email: input.email,
        gstin: input.gstin,
        address: input.address,
        city: input.city,
        stateName,
        stateCode: input.stateCode,
        pincode: input.pincode,
        openingBalancePaise: BigInt(input.openingBalancePaise),
        notes: input.notes,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    return this.getById(input.id);
  },

  async toggleActive(id: number, isActive: boolean): Promise<SupplierDTO> {
    const db = getDb();
    await db.supplier.update({ where: { id }, data: { isActive } });
    return this.getById(id);
  },

  async delete(id: number): Promise<{ deleted: boolean }> {
    const db = getDb();
    const existing = await db.supplier.findUnique({ where: { id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Supplier not found');
    }

    const [purchaseCount, paymentCount] = await Promise.all([
      db.purchase.count({ where: { supplierId: id } }),
      db.payment.count({ where: { supplierId: id } }),
    ]);

    if (purchaseCount > 0 || paymentCount > 0) {
      throw new AppServiceError(
        'HAS_TRANSACTIONS',
        'This supplier has existing purchases or payments and cannot be deleted. Deactivate instead.',
      );
    }

    await db.supplier.delete({ where: { id } });
    return { deleted: true };
  },
};
