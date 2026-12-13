import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  IndianRupee,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingBag,
  UserPlus,
} from 'lucide-react';
import { DashboardSummaryDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { formatQty } from '@shared/utils/quantity';
import { GarudaLogo } from '../components/common/GarudaLogo';
import { NavKey } from '../components/layout/AppShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

interface DashboardPageProps {
  onNavigate: (nav: NavKey) => void;
  onQuickNewInvoice: () => void;
  onQuickNewProduct: () => void;
  onQuickNewCustomer: () => void;
  onQuickNewPurchase: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  onQuickNewInvoice,
  onQuickNewProduct,
  onQuickNewCustomer,
  onQuickNewPurchase,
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
      <div className="flex h-64 items-center justify-center text-sm text-olive-muted">
        Loading daily summary...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-olive-border bg-white px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <GarudaLogo size="md" subtitle="Disposable Products, Packaging Materials & Baking Supplies" />
        </div>
        <Button
          variant="outline"
          size="sm"
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={loadSummary}
        >
          Refresh
        </Button>
      </div>

      {/* 4 Primary Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-[12px] border border-olive-border bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-olive-muted">Today&apos;s Sales</span>
            <span className="rounded-[8px] bg-olive-pale p-2 text-olive-primary">
              <IndianRupee className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold tabular-nums text-olive-dark">
            {formatINR(data.todaySalesPaise)}
          </p>
        </div>

        <div className="rounded-[12px] border border-olive-border bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-olive-muted">Total Products</span>
            <span className="rounded-[8px] bg-olive-pale p-2 text-olive-primary">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold tabular-nums text-olive-dark">
            {data.totalProducts}
          </p>
        </div>

        <div className="rounded-[12px] border border-olive-border bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-olive-muted">Low Stock Products</span>
            <span
              className={`rounded-[8px] p-2 ${
                data.lowStockCount > 0
                  ? 'bg-[#FCF5E8] text-olive-warning'
                  : 'bg-[#E9F2E6] text-olive-success'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`mt-2.5 text-2xl font-bold tabular-nums ${
              data.lowStockCount > 0 ? 'text-olive-warning' : 'text-olive-success'
            }`}
          >
            {data.lowStockCount}
          </p>
        </div>

        <div className="rounded-[12px] border border-olive-border bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-olive-muted">Pending Customer Payments</span>
            <span className="rounded-[8px] bg-[#FCF5E8] p-2 text-olive-warning">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-bold tabular-nums text-olive-dark">
            {formatINR(data.customerOutstandingPaise)}
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <Card title="Quick Actions">
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Button
            size="lg"
            icon={<Receipt className="h-4 w-4" />}
            onClick={onQuickNewInvoice}
            className="justify-start"
          >
            Create New Bill
          </Button>
          <Button
            variant="outline"
            size="lg"
            icon={<Plus className="h-4 w-4 text-olive-primary" />}
            onClick={onQuickNewProduct}
            className="justify-start"
          >
            Add Product
          </Button>
          <Button
            variant="outline"
            size="lg"
            icon={<UserPlus className="h-4 w-4 text-olive-primary" />}
            onClick={onQuickNewCustomer}
            className="justify-start"
          >
            Add Customer
          </Button>
          <Button
            variant="outline"
            size="lg"
            icon={<ShoppingBag className="h-4 w-4 text-olive-primary" />}
            onClick={onQuickNewPurchase}
            className="justify-start"
          >
            Record Purchase
          </Button>
        </div>
      </Card>

      {/* Recent Sales + Low Stock */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Recent Sales"
          actions={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('billing')}
              icon={<ArrowRight className="h-3.5 w-3.5" />}
            >
              View All
            </Button>
          }
        >
          {data.recentInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-olive-muted">
              No sales bills recorded yet. Click &ldquo;Create New Bill&rdquo; to get started.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-olive-border bg-olive-pale/70 font-semibold uppercase tracking-wide text-olive-muted">
                  <tr>
                    <th className="px-4 py-2.5">Invoice #</th>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Payment Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-border/60">
                  {data.recentInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-olive-pale/40">
                      <td className="px-4 py-2.5 font-mono font-semibold text-olive-dark">
                        {inv.invoiceNumber}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-olive-ink">{inv.customerName}</td>
                      <td className="px-4 py-2.5 text-olive-muted">
                        {inv.invoiceDate.slice(0, 10)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-olive-dark">
                        {formatINR(inv.grandTotalPaise)}
                      </td>
                      <td className="px-4 py-2.5">
                        {inv.status === 'CANCELLED' ? (
                          <Badge tone="red">Cancelled</Badge>
                        ) : inv.status === 'DRAFT' ? (
                          <Badge tone="slate">Draft</Badge>
                        ) : (
                          <Badge
                            tone={
                              inv.paymentStatus === 'PAID'
                                ? 'green'
                                : inv.paymentStatus === 'PARTIAL'
                                  ? 'amber'
                                  : 'red'
                            }
                          >
                            {inv.paymentStatus === 'PAID'
                              ? 'Paid'
                              : inv.paymentStatus === 'PARTIAL'
                                ? 'Partial'
                                : 'Unpaid'}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title="Low Stock"
          actions={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('stock')}
              icon={<ArrowRight className="h-3.5 w-3.5" />}
            >
              Stock
            </Button>
          }
        >
          <div className="divide-y divide-olive-border/60">
            {data.lowStockProducts.length === 0 ? (
              <div className="p-8 text-center text-xs text-olive-muted">
                All active products are sufficiently stocked.
              </div>
            ) : (
              data.lowStockProducts.map((p) => (
                <div key={p.id} className="flex items-center justify-between px-4 py-3">
                  <div className="min-w-0 pr-3">
                    <p className="truncate text-xs font-semibold text-olive-ink">{p.name}</p>
                    <p className="font-mono text-[11px] text-olive-muted">{p.sku}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className={`text-xs font-bold tabular-nums ${
                        p.stockMilli <= 0 ? 'text-olive-error' : 'text-olive-warning'
                      }`}
                    >
                      {formatQty(p.stockMilli, p.unit)}
                    </p>
                    <p className="text-[10px] text-olive-muted">
                      Min: {formatQty(p.minStockMilli, p.unit)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
