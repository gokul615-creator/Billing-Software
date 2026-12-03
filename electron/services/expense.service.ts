import { Expense } from '@prisma/client';
import { ExpenseDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { formatDocumentNumber } from '../../shared/utils/gst';
import { getDb } from '../database/client';
import { AppServiceError } from '../ipc/utils';

function mapExpense(row: Expense): ExpenseDTO {
  return {
    id: row.id,
    expenseNumber: row.expenseNumber,
    expenseDate: row.expenseDate.toISOString(),
    category: row.category,
    title: row.title,
    vendorName: row.vendorName,
    amountPaise: toPaiseNumber(row.amountPaise),
    gstPaise: toPaiseNumber(row.gstPaise),
    totalPaise: toPaiseNumber(row.totalPaise),
    paymentMode: row.paymentMode,
    referenceNo: row.referenceNo,
    notes: row.notes,
    status: row.status as ExpenseDTO['status'],
    voidReason: row.voidReason,
    createdAt: row.createdAt.toISOString(),
  };
}

export const expenseService = {
  async list(filter?: {
    category?: string;
    status?: 'ACTIVE' | 'VOIDED';
    fromDate?: string;
    toDate?: string;
    search?: string;
  }): Promise<ExpenseDTO[]> {
    const db = getDb();
    const search = filter?.search?.trim();

    const rows = await db.expense.findMany({
      where: {
        ...(filter?.category ? { category: filter.category } : {}),
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.fromDate || filter?.toDate
          ? {
              expenseDate: {
                ...(filter.fromDate ? { gte: new Date(`${filter.fromDate.slice(0, 10)}T00:00:00.000Z`) } : {}),
                ...(filter.toDate ? { lte: new Date(`${filter.toDate.slice(0, 10)}T23:59:59.999Z`) } : {}),
              },
            }
          : {}),
        ...(search
          ? {
              OR: [
                { expenseNumber: { contains: search } },
                { title: { contains: search } },
                { vendorName: { contains: search } },
              ],
            }
          : {}),
      },
      orderBy: [{ expenseDate: 'desc' }, { id: 'desc' }],
    });

    return rows.map(mapExpense);
  },

  async create(input: {
    expenseDate: string;
    category: string;
    title: string;
    vendorName: string;
    amountPaise: number;
    gstPaise: number;
    paymentMode: string;
    referenceNo: string;
    notes: string;
  }): Promise<ExpenseDTO> {
    const db = getDb();
    const expenseDate = new Date(input.expenseDate);
    const totalPaise = input.amountPaise + input.gstPaise;

    const created = await db.$transaction(async (tx) => {
      const settings = await tx.businessSettings.upsert({
        where: { id: 1 },
        update: {},
        create: { id: 1 },
      });
      const seq = settings.nextExpenseNumber;
      const expenseNumber = formatDocumentNumber(
        settings.expensePrefix,
        seq,
        expenseDate,
        settings.financialYearStartMonth,
      );
      await tx.businessSettings.update({
        where: { id: 1 },
        data: { nextExpenseNumber: seq + 1 },
      });

      return tx.expense.create({
        data: {
          expenseNumber,
          expenseDate,
          category: input.category,
          title: input.title,
          vendorName: input.vendorName,
          amountPaise: BigInt(input.amountPaise),
          gstPaise: BigInt(input.gstPaise),
          totalPaise: BigInt(totalPaise),
          paymentMode: input.paymentMode,
          referenceNo: input.referenceNo,
          notes: input.notes,
        },
      });
    });

    return mapExpense(created);
  },

  async voidExpense(input: { id: number; reason: string }): Promise<ExpenseDTO> {
    const db = getDb();
    const existing = await db.expense.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new AppServiceError('NOT_FOUND', 'Expense record not found');
    }
    if (existing.status !== 'ACTIVE') {
      throw new AppServiceError('INVALID_STATE', 'Expense has already been voided.');
    }

    const updated = await db.expense.update({
      where: { id: input.id },
      data: {
        status: 'VOIDED',
        voidReason: input.reason,
      },
    });
    return mapExpense(updated);
  },
};
