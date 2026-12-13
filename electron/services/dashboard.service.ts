import { DashboardSummaryDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { customerService } from './customer.service';
import { invoiceService } from './invoice.service';
import { productService } from './product.service';

export const dashboardService = {
  async getSummary(): Promise<DashboardSummaryDTO> {
    const db = getDb();

    const now = new Date();
    const startOfToday = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0),
    );
    const endOfToday = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999),
    );

    const [todaySalesAgg, allProducts, customers, recentInvoices] = await Promise.all([
      db.salesInvoice.aggregate({
        where: {
          status: 'FINALIZED',
          invoiceDate: { gte: startOfToday, lte: endOfToday },
        },
        _sum: { grandTotalPaise: true },
      }),
      productService.list({ activeOnly: true }),
      customerService.list(),
      invoiceService.list(),
    ]);

    const lowStockProducts = allProducts
      .filter((p) => p.stockMilli <= p.minStockMilli)
      .sort((a, b) => a.stockMilli - b.stockMilli);

    const customerOutstandingPaise = customers.reduce(
      (sum, c) => sum + Math.max(0, c.outstandingPaise),
      0,
    );

    return {
      todaySalesPaise: toPaiseNumber(todaySalesAgg._sum.grandTotalPaise),
      totalProducts: allProducts.length,
      lowStockCount: lowStockProducts.length,
      customerOutstandingPaise,
      lowStockProducts: lowStockProducts.slice(0, 10),
      recentInvoices: recentInvoices.slice(0, 8),
    };
  },
};
