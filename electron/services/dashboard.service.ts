import { DashboardSummaryDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { customerService } from './customer.service';
import { invoiceService } from './invoice.service';
import { productService } from './product.service';
import { purchaseService } from './purchase.service';
import { supplierService } from './supplier.service';

function monthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: '2-digit',
  });
}

export const dashboardService = {
  async getSummary(): Promise<DashboardSummaryDTO> {
    const db = getDb();

    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0));
    const startOfWeek = new Date(startOfToday);
    startOfWeek.setUTCDate(startOfToday.getUTCDate() - 6);
    const startOfMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0));
    const sixMonthsAgo = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0));

    const [
      salesAgg,
      purchasesAgg,
      collectedAgg,
      expensesAgg,
      todaySalesAgg,
      weekSalesAgg,
      monthSalesAgg,
      allProducts,
      customers,
      suppliers,
      recentInvoices,
      recentPurchases,
      trendInvoices,
      trendPurchases,
      trendExpenses,
    ] = await Promise.all([
      db.salesInvoice.aggregate({
        where: { status: 'FINALIZED' },
        _sum: { grandTotalPaise: true },
      }),
      db.purchase.aggregate({
        where: { status: 'RECEIVED' },
        _sum: { grandTotalPaise: true },
      }),
      db.payment.aggregate({
        where: { partyType: 'CUSTOMER', status: 'ACTIVE' },
        _sum: { amountPaise: true },
      }),
      db.expense.aggregate({
        where: { status: 'ACTIVE' },
        _sum: { totalPaise: true },
      }),
      db.salesInvoice.aggregate({
        where: { status: 'FINALIZED', invoiceDate: { gte: startOfToday } },
        _sum: { grandTotalPaise: true },
      }),
      db.salesInvoice.aggregate({
        where: { status: 'FINALIZED', invoiceDate: { gte: startOfWeek } },
        _sum: { grandTotalPaise: true },
      }),
      db.salesInvoice.aggregate({
        where: { status: 'FINALIZED', invoiceDate: { gte: startOfMonth } },
        _sum: { grandTotalPaise: true },
      }),
      productService.list({ activeOnly: true }),
      customerService.list(),
      supplierService.list(),
      invoiceService.list(),
      purchaseService.list(),
      db.salesInvoice.findMany({
        where: { status: 'FINALIZED', invoiceDate: { gte: sixMonthsAgo } },
        select: { invoiceDate: true, grandTotalPaise: true },
      }),
      db.purchase.findMany({
        where: { status: 'RECEIVED', purchaseDate: { gte: sixMonthsAgo } },
        select: { purchaseDate: true, grandTotalPaise: true },
      }),
      db.expense.findMany({
        where: { status: 'ACTIVE', expenseDate: { gte: sixMonthsAgo } },
        select: { expenseDate: true, totalPaise: true },
      }),
    ]);

    const lowStockProducts = allProducts
      .filter((p) => p.stockMilli <= p.minStockMilli)
      .sort((a, b) => a.stockMilli - b.stockMilli);

    const inventoryValuePaise = allProducts.reduce(
      (sum, p) => sum + Math.round((p.stockMilli * p.purchasePricePaise) / 1000),
      0,
    );

    const customerOutstandingPaise = customers.reduce(
      (sum, c) => sum + Math.max(0, c.outstandingPaise),
      0,
    );
    const supplierOutstandingPaise = suppliers.reduce(
      (sum, s) => sum + Math.max(0, s.outstandingPaise),
      0,
    );

    // Build 6-month trend buckets
    const trendMap = new Map<
      string,
      { salesPaise: number; purchasesPaise: number; expensesPaise: number }
    >();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      trendMap.set(monthKey(d), { salesPaise: 0, purchasesPaise: 0, expensesPaise: 0 });
    }

    for (const inv of trendInvoices) {
      const b = trendMap.get(monthKey(inv.invoiceDate));
      if (b) b.salesPaise += toPaiseNumber(inv.grandTotalPaise);
    }
    for (const pur of trendPurchases) {
      const b = trendMap.get(monthKey(pur.purchaseDate));
      if (b) b.purchasesPaise += toPaiseNumber(pur.grandTotalPaise);
    }
    for (const exp of trendExpenses) {
      const b = trendMap.get(monthKey(exp.expenseDate));
      if (b) b.expensesPaise += toPaiseNumber(exp.totalPaise);
    }

    const salesTrend = Array.from(trendMap.entries()).map(([k, v]) => ({
      label: monthLabel(k),
      ...v,
    }));

    return {
      totalSalesPaise: toPaiseNumber(salesAgg._sum.grandTotalPaise),
      totalPurchasesPaise: toPaiseNumber(purchasesAgg._sum.grandTotalPaise),
      totalCollectedPaise: toPaiseNumber(collectedAgg._sum.amountPaise),
      totalExpensesPaise: toPaiseNumber(expensesAgg._sum.totalPaise),
      customerOutstandingPaise,
      supplierOutstandingPaise,
      totalProducts: allProducts.length,
      lowStockCount: lowStockProducts.length,
      inventoryValuePaise,
      todaySalesPaise: toPaiseNumber(todaySalesAgg._sum.grandTotalPaise),
      weekSalesPaise: toPaiseNumber(weekSalesAgg._sum.grandTotalPaise),
      monthSalesPaise: toPaiseNumber(monthSalesAgg._sum.grandTotalPaise),
      lowStockProducts: lowStockProducts.slice(0, 8),
      recentInvoices: recentInvoices.slice(0, 6),
      recentPurchases: recentPurchases.slice(0, 6),
      salesTrend,
    };
  },
};
