import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  IndianRupee,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardSummaryDTO } from '@shared/types/api';
import { formatINR, paiseToRupees } from '@shared/utils/currency';
import { formatQty } from '@shared/utils/quantity';
import { NavKey } from '../components/layout/AppShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

interface DashboardPageProps {
  onNavigate: (nav: NavKey) => void;
  onQuickNewInvoice: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  onQuickNewInvoice,
}) => {
  const toast = useToast();
  const [data, setData] = useState<DashboardSummaryDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const summary = await unwrapApi(window.api.dashboard.getSummary());
      setData(summary);
    } catch (err) {
      toast.error('Failed to load dashboard', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  if (loading || !data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        Loading business overview...
      </div>
    );
  }

  const chartData = data.salesTrend.map((pt) => ({
    name: pt.label,
    Sales: Number(paiseToRupees(pt.salesPaise).toFixed(2)),
    Purchases: Number(paiseToRupees(pt.purchasesPaise).toFixed(2)),
    Expenses: Number(paiseToRupees(pt.expensesPaise).toFixed(2)),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Business Performance Dashboard</h2>
          <p className="text-xs text-slate-500">
            Real-time snapshot of sales, purchases, receivables, payables, and warehouse stock health.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={loadSummary}>
            Refresh
          </Button>
          <Button size="sm" onClick={onQuickNewInvoice}>
            Create GST Invoice
          </Button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Sales (Billed)</span>
            <span className="rounded-lg bg-brand-50 p-1.5 text-brand-600">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {formatINR(data.totalSalesPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Collected: <span className="font-medium text-emerald-700">{formatINR(data.totalCollectedPaise)}</span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Purchases</span>
            <span className="rounded-lg bg-slate-100 p-1.5 text-slate-700">
              <ShoppingBag className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {formatINR(data.totalPurchasesPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Expenses: <span className="font-medium text-slate-700">{formatINR(data.totalExpensesPaise)}</span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Customer Receivables</span>
            <span className="rounded-lg bg-amber-50 p-1.5 text-amber-600">
              <ArrowDownLeft className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-amber-700">
            {formatINR(data.customerOutstandingPaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Payables: <span className="font-medium text-rose-700">{formatINR(data.supplierOutstandingPaise)}</span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Inventory Valuation</span>
            <span className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600">
              <Boxes className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {formatINR(data.inventoryValuePaise)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {data.totalProducts} Active SKUs •{' '}
            <span className={data.lowStockCount > 0 ? 'font-semibold text-amber-600' : 'text-emerald-700'}>
              {data.lowStockCount} Low Stock
            </span>
          </p>
        </div>
      </div>

      {/* Period Sales Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <div>
            <p className="text-xs font-medium text-slate-500">Today&apos;s Sales</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
              {formatINR(data.todaySalesPaise)}
            </p>
          </div>
          <IndianRupee className="h-5 w-5 text-slate-300" />
        </div>
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <div>
            <p className="text-xs font-medium text-slate-500">Last 7 Days Sales</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
              {formatINR(data.weekSalesPaise)}
            </p>
          </div>
          <IndianRupee className="h-5 w-5 text-slate-300" />
        </div>
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <div>
            <p className="text-xs font-medium text-slate-500">This Month&apos;s Sales</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
              {formatINR(data.monthSalesPaise)}
            </p>
          </div>
          <ArrowUpRight className="h-5 w-5 text-emerald-400" />
        </div>
      </div>

      {/* Chart + Low Stock Alerts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="6-Month Trading Cashflow Trend"
          subtitle="Monthly Sales vs Purchases vs Operating Expenses (in ₹)"
        >
          <div className="h-72 w-full p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  formatter={(value) =>
                    `₹${Number(value ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                  }
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Sales" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Purchases" fill="#0f172a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Expenses" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title="Low-Stock Alerts"
          subtitle="Products at or below minimum threshold"
          actions={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('inventory')}>
              Inventory
            </Button>
          }
        >
          <div className="divide-y divide-slate-100">
            {data.lowStockProducts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                All active SKUs are above minimum stock levels.
              </div>
            ) : (
              data.lowStockProducts.map((p) => (
                <div key={p.id} className="flex items-center justify-between px-4 py-2.5">
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-slate-900">{p.name}</p>
                    <p className="font-mono text-[10px] text-slate-400">{p.sku}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                        p.stockMilli <= 0 ? 'text-rose-600' : 'text-amber-600'
                      }`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {formatQty(p.stockMilli, p.unit)}
                    </span>
                    <p className="text-[10px] text-slate-400">
                      Min: {formatQty(p.minStockMilli, p.unit)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Recent Transactions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card
          title="Recent Sales Invoices"
          actions={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('billing')}>
              View All
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Payment</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      No invoices yet
                    </td>
                  </tr>
                ) : (
                  data.recentInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-2.5 font-mono font-medium">{inv.invoiceNumber}</td>
                      <td className="px-4 py-2.5">{inv.customerName}</td>
                      <td className="px-4 py-2.5">
                        <Badge
                          tone={
                            inv.status === 'CANCELLED'
                              ? 'red'
                              : inv.paymentStatus === 'PAID'
                                ? 'green'
                                : 'amber'
                          }
                        >
                          {inv.status === 'CANCELLED' ? 'Cancelled' : inv.paymentStatus}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {formatINR(inv.grandTotalPaise)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title="Recent Purchases"
          actions={
            <Button variant="ghost" size="sm" onClick={() => onNavigate('purchases')}>
              View All
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Purchase #</th>
                  <th className="px-4 py-2.5">Supplier</th>
                  <th className="px-4 py-2.5">Payment</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      No purchases yet
                    </td>
                  </tr>
                ) : (
                  data.recentPurchases.map((pur) => (
                    <tr key={pur.id}>
                      <td className="px-4 py-2.5 font-mono font-medium">{pur.purchaseNumber}</td>
                      <td className="px-4 py-2.5">{pur.supplierName}</td>
                      <td className="px-4 py-2.5">
                        <Badge
                          tone={
                            pur.status === 'CANCELLED'
                              ? 'red'
                              : pur.paymentStatus === 'PAID'
                                ? 'green'
                                : 'amber'
                          }
                        >
                          {pur.status === 'CANCELLED' ? 'Cancelled' : pur.paymentStatus}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {formatINR(pur.grandTotalPaise)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
};
