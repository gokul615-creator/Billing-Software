import { Customer } from '@prisma/client';
import { getStateNameByCode } from '../../shared/constants/gst';
import { CustomerDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { AppServiceError } from '../ipc/utils';

interface CustomerAggregates {
  totalSalesPaise: number;
  totalPaidPaise: number;
  invoiceCount: number;
}

function mapCustomer(row: Customer, agg: CustomerAggregates): CustomerDTO {
  const opening = toPaiseNumber(row.openingBalancePaise);
  const outstandingPaise = opening + agg.totalSalesPaise - agg.totalPaidPaise;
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
    creditLimitPaise: row.creditLimitPaise !== null ? toPaiseNumber(row.creditLimitPaise) : null,
    notes: row.notes,
    isActive: row.isActive,
    totalSalesPaise: agg.totalSalesPaise,
    totalPaidPaise: agg.totalPaidPaise,
    outstandingPaise,
    invoiceCount: agg.invoiceCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const customerService = {
  async list(search?: string): Promise<CustomerDTO[]> {
    const db = getDb();
    const q = search?.trim();
    const customers = await db.customer.findMany({
      where: q
        ? {
            OR: [
              { name: { contains: q } },
              { phone: { contains: q } },
              { gstin: { contains: q } },
              { city: { contains: q } },
            ],
          }
        : undefined,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    const [invoiceAggs, paymentAggs] = await Promise.all([
      db.salesInvoice.groupBy({
        by: ['customerId'],
        where: { status: 'FINALIZED' },
        _sum: { grandTotalPaise: true },
        _count: { id: true },
      }),
      db.payment.groupBy({
        by: ['customerId'],
        where: { partyType: 'CUSTOMER', status: 'ACTIVE', customerId: { not: null } },
        _sum: { amountPaise: true },
      }),
    ]);

    const invMap = new Map<number, { total: number; count: number }>();
    for (const row of invoiceAggs) {
      invMap.set(row.customerId, {
        total: toPaiseNumber(row._sum.grandTotalPaise),
        count: row._count.id,
      });
    }

    const payMap = new Map<number, number>();
    for (const row of paymentAggs) {
      if (row.customerId !== null) {
        payMap.set(row.customerId, toPaiseNumber(row._sum.amountPaise));
      }
    }

    return customers.map((c) => {
      const inv = invMap.get(c.id);
      return mapCustomer(c, {
        totalSalesPaise: inv?.total ?? 0,
        totalPaidPaise: payMap.get(c.id) ?? 0,
        invoiceCount: inv?.count ?? 0,
      });
    });
  },

  async getById(id: number): Promise<CustomerDTO> {
    const db = getDb();
    const customer = await db.customer.findUnique({ where: { id } });
    if (!customer) {
      throw new AppServiceError('NOT_FOUND', 'Customer not found');
    }

    const [invAgg, payAgg] = await Promise.all([
      db.salesInvoice.aggregate({
        where: { customerId: id, status: 'FINALIZED' },
        _sum: { grandTotalPaise: true },
        _count: { id: true },
      }),
      db.payment.aggregate({
        where: { customerId: id, partyType: 'CUSTOMER', status: 'ACTIVE' },
        _sum: { amountPaise: true },
      }),
    ]);

    return mapCustomer(customer, {
      totalSalesPaise: toPaiseNumber(invAgg._sum.grandTotalPaise),
      totalPaidPaise: toPaiseNumber(payAgg._sum.amountPaise),
      invoiceCount: invAgg._count.id,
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
    creditLimitPaise?: number | null;
    notes: string;
  }): Promise<CustomerDTO> {
    const db = getDb();
    const stateName = input.stateName || getStateNameByCode(input.stateCode);
    const created = await db.customer.create({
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
        creditLimitPaise:
          input.creditLimitPaise !== null && input.creditLimitPaise !== undefined
            ? BigInt(input.creditLimitPaise)
            : null,
        notes: input.notes,
      },
    });
    return mapCustomer(created, { totalSalesPaise: 0, totalPaidPaise: 0, invoiceCount: 0 });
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
    creditLimitPaise?: number | null;
    notes: string;
    isActive?: boolean;
  }): Promise<CustomerDTO> {
    const db = getDb();
    const existing = await db.customer.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Customer not found');
    }

    const stateName = input.stateName || getStateNameByCode(input.stateCode);
    await db.customer.update({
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
        creditLimitPaise:
          input.creditLimitPaise !== null && input.creditLimitPaise !== undefined
            ? BigInt(input.creditLimitPaise)
            : null,
        notes: input.notes,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    return this.getById(input.id);
  },

  async toggleActive(id: number, isActive: boolean): Promise<CustomerDTO> {
    const db = getDb();
    await db.customer.update({ where: { id }, data: { isActive } });
    return this.getById(id);
  },
};
