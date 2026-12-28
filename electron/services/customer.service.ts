import { Customer } from '@prisma/client';
import { getStateNameByCode } from '../../shared/constants/gst';
import { CustomerDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { PriceType } from '../../shared/utils/gst';
import { getDb } from '../database/client';
import { AppServiceError } from '../../shared/errors';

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
    defaultPriceType: row.defaultPriceType === 'RETAIL' ? 'RETAIL' : 'WHOLESALE',
    notes: row.notes,
    isActive: row.isActive,
    totalSalesPaise: agg.totalSalesPaise,
    totalPaidPaise: agg.totalPaidPaise,
    outstandingPaise,
    invoiceCount: agg.invoiceCount,
    createdByName: row.createdByName || undefined,
    updatedByName: row.updatedByName || undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

export const customerService = {
  async list(
    filter?: string | { search?: string; defaultPriceType?: PriceType },
  ): Promise<CustomerDTO[]> {
    const db = getDb();
    const q = (typeof filter === 'string' ? filter : filter?.search)?.trim();
    const priceType = typeof filter === 'object' ? filter?.defaultPriceType : undefined;
    const customers = await db.customer.findMany({
      where: {
        ...(priceType ? { defaultPriceType: priceType } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
                { gstin: { contains: q, mode: 'insensitive' } },
                { city: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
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

  async create(
    input: {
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
      defaultPriceType?: PriceType;
      notes: string;
    },
    actor?: { id: number; name: string },
  ): Promise<CustomerDTO> {
    const db = getDb();

    // Prevent accidental duplicate customer records (by GSTIN, normalized phone, or exact name)
    const normalizedPhone = normalizePhoneDigits(input.phone);
    const normalizedGstin = input.gstin.trim().toUpperCase();
    const existingCustomers = await db.customer.findMany({
      select: { id: true, name: true, phone: true, gstin: true },
    });

    for (const existing of existingCustomers) {
      if (normalizedGstin && existing.gstin.trim().toUpperCase() === normalizedGstin) {
        throw new AppServiceError(
          'DUPLICATE_CUSTOMER',
          `A customer "${existing.name}" with GSTIN ${normalizedGstin} already exists.`,
        );
      }
      if (normalizedPhone.length >= 7 && normalizePhoneDigits(existing.phone) === normalizedPhone) {
        throw new AppServiceError(
          'DUPLICATE_CUSTOMER',
          `A customer "${existing.name}" with phone number ${input.phone.trim()} already exists.`,
        );
      }
      if (
        existing.name.trim().toLowerCase() === input.name.trim().toLowerCase() &&
        normalizePhoneDigits(existing.phone) === normalizedPhone
      ) {
        throw new AppServiceError(
          'DUPLICATE_CUSTOMER',
          `Customer "${existing.name}" already exists.`,
        );
      }
    }

    const stateName = input.stateName || getStateNameByCode(input.stateCode);
    const created = await db.customer.create({
      data: {
        name: input.name,
        contactPerson: input.contactPerson,
        phone: input.phone,
        email: input.email,
        gstin: normalizedGstin,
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
        defaultPriceType: input.defaultPriceType ?? 'WHOLESALE',
        notes: input.notes,
        createdByUserId: actor?.id ?? null,
        updatedByUserId: actor?.id ?? null,
        createdByName: actor?.name ?? '',
        updatedByName: actor?.name ?? '',
      },
    });
    return mapCustomer(created, { totalSalesPaise: 0, totalPaidPaise: 0, invoiceCount: 0 });
  },

  async update(
    input: {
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
      defaultPriceType?: PriceType;
      notes: string;
      isActive?: boolean;
    },
    actor?: { id: number; name: string },
  ): Promise<CustomerDTO> {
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
        ...(input.defaultPriceType ? { defaultPriceType: input.defaultPriceType } : {}),
        notes: input.notes,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
      },
    });
    return this.getById(input.id);
  },

  async toggleActive(id: number, isActive: boolean): Promise<CustomerDTO> {
    const db = getDb();
    await db.customer.update({ where: { id }, data: { isActive } });
    return this.getById(id);
  },

  async delete(id: number): Promise<{ deleted: boolean }> {
    const db = getDb();
    const existing = await db.customer.findUnique({ where: { id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Customer not found');
    }

    const [invoiceCount, paymentCount] = await Promise.all([
      db.salesInvoice.count({ where: { customerId: id } }),
      db.payment.count({ where: { customerId: id } }),
    ]);

    if (invoiceCount > 0 || paymentCount > 0) {
      throw new AppServiceError(
        'HAS_TRANSACTIONS',
        'This customer has existing invoices or payments and cannot be deleted. Deactivate instead.',
      );
    }

    await db.customer.delete({ where: { id } });
    return { deleted: true };
  },

  async ensureWalkInRetail(actor?: { id: number; name: string }): Promise<CustomerDTO> {
    const db = getDb();
    const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
    const stateCode = settings?.stateCode || '33';
    const stateName = settings?.stateName || getStateNameByCode(stateCode) || 'Tamil Nadu';

    const existing = await db.customer.findFirst({
      where: {
        isActive: true,
        defaultPriceType: 'RETAIL',
        gstin: '',
        OR: [
          { name: 'Walk-in Retail Customer' },
          { name: 'Walk-in / Retail' },
          { name: { contains: 'Walk-in', mode: 'insensitive' } },
        ],
      },
      orderBy: { id: 'asc' },
    });
    if (existing) {
      if (existing.stateCode !== stateCode || existing.stateName !== stateName) {
        await db.customer.update({
          where: { id: existing.id },
          data: { stateCode, stateName },
        });
      }
      return this.getById(existing.id);
    }

    const created = await db.customer.create({
      data: {
        name: 'Walk-in Retail Customer',
        phone: '',
        gstin: '',
        stateCode,
        stateName,
        defaultPriceType: 'RETAIL',
        notes: 'Walk-in retail customer (intra-state by business state, no GSTIN required).',
        isActive: true,
        createdByUserId: actor?.id ?? null,
        updatedByUserId: actor?.id ?? null,
        createdByName: actor?.name ?? '',
        updatedByName: actor?.name ?? '',
      },
    });
    return mapCustomer(created, { totalSalesPaise: 0, totalPaidPaise: 0, invoiceCount: 0 });
  },
};
