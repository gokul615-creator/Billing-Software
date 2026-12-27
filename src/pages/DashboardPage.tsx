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
import { NavKey } from '../components/layout/AppShell';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { useToast } from '../hooks/useToast';
import { apiClient, formatDateDDMMYYYY, unwrapApi } from '../lib/api';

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
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const summary = await unwrapApi(apiClient.dashboard.getSummary());
      setData(summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load daily summary';
      setLoadError(msg);
      toast.error('Failed to load dashboard', msg);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Daily sales, stock health, and customer receivables for GARUDA PACKS."
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw strokeWidth={1.75} className="h-[18px] w-[18px]" />}
            onClick={() => void loadSummary()}
            loading={loading}
          >
            Refresh
          </Button>
        }
      />

      {loading && !data ? (
        <LoadingState label="Loading daily summary..." />
      ) : loadError && !data ? (
        <ErrorState message={loadError} onRetry={() => void loadSummary()} />
      ) : data ? (
        <>
          {/* 4 Primary KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Today&apos;s Sales
                </span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-olive-pale text-olive-primary">
                  <IndianRupee strokeWidth={1.75} className="h-[18px] w-[18px]" />
                </span>
              </div>
              <p className="mt-3 text-[28px] font-bold leading-none tabular-nums text-olive-dark">
                {formatINR(data.todaySalesPaise)}
              </p>
              <p className="mt-2 text-[12px] text-olive-muted">Finalized sales today</p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Total Products
                </span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-olive-pale text-olive-primary">
                  <Package strokeWidth={1.75} className="h-[18px] w-[18px]" />
                </span>
              </div>
              <p className="mt-3 text-[28px] font-bold leading-none tabular-nums text-olive-dark">
                {data.totalProducts}
              </p>
              <p className="mt-2 text-[12px] text-olive-muted">Active wholesale items</p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Low Stock Products
                </span>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] ${
                    data.lowStockCount > 0
                      ? 'bg-olive-warningBg text-olive-warning'
                      : 'bg-[#E9F2E6] text-olive-success'
                  }`}
                >
                  <AlertTriangle strokeWidth={1.75} className="h-[18px] w-[18px]" />
                </span>
              </div>
              <p
                className={`mt-3 text-[28px] font-bold leading-none tabular-nums ${
                  data.lowStockCount > 0 ? 'text-olive-warning' : 'text-olive-success'
                }`}
              >
                {data.lowStockCount}
              </p>
              <p className="mt-2 text-[12px] text-olive-muted">
                {data.lowStockCount > 0 ? 'Needs restocking soon' : 'All stock levels healthy'}
              </p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Pending Receivables
                </span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-olive-warningBg text-olive-warning">
                  <Clock strokeWidth={1.75} className="h-[18px] w-[18px]" />
                </span>
              </div>
              <p className="mt-3 text-[28px] font-bold leading-none tabular-nums text-olive-dark">
                {formatINR(data.customerOutstandingPaise)}
              </p>
              <p className="mt-2 text-[12px] text-olive-muted">Outstanding customer dues</p>
            </div>
          </div>

          {/* Quick Actions */}
          <Card title="Quick Actions" subtitle="Jump straight into daily billing and stock tasks">
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <Button
                icon={<Receipt strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                onClick={onQuickNewInvoice}
                className="justify-start"
              >
                Create New Bill
              </Button>
              <Button
                variant="secondary"
                icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />}
                onClick={onQuickNewProduct}
                className="justify-start"
              >
                Add Product
              </Button>
              <Button
                variant="secondary"
                icon={
                  <UserPlus strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />
                }
                onClick={onQuickNewCustomer}
                className="justify-start"
              >
                Add Customer
              </Button>
              <Button
                variant="secondary"
                icon={
                  <ShoppingBag
                    strokeWidth={1.75}
                    className="h-[18px] w-[18px] text-olive-primary"
                  />
                }
                onClick={onQuickNewPurchase}
                className="justify-start"
              >
                Record Purchase
              </Button>
            </div>
          </Card>

          {/* Recent Sales (wider) beside Low Stock */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card
              className="lg:col-span-2"
              title="Recent Sales"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate('billing')}
                  icon={<ArrowRight strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                >
                  View All
                </Button>
              }
            >
              {data.recentInvoices.length === 0 ? (
                <EmptyState
                  icon={<Receipt strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  title="No sales bills recorded yet"
                  description="Create your first wholesale GST invoice to see recent bills here."
                  action={<Button onClick={onQuickNewInvoice}>Create New Bill</Button>}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="ui-table text-[13px]">
                    <thead>
                      <tr>
                        <th>Invoice #</th>
                        <th>Customer</th>
                        <th>Date</th>
                        <th className="text-right">Amount</th>
                        <th>Payment Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="whitespace-nowrap font-mono text-[13px] font-semibold text-olive-dark">
                            {inv.invoiceNumber}
                          </td>
                          <td
                            className="max-w-[220px] truncate font-medium text-olive-ink"
                            title={inv.customerName}
                          >
                            {inv.customerName}
                          </td>
                          <td className="whitespace-nowrap tabular-nums text-olive-muted">
                            {formatDateDDMMYYYY(inv.invoiceDate)}
                          </td>
                          <td className="whitespace-nowrap text-right font-semibold tabular-nums text-olive-dark">
                            {formatINR(inv.grandTotalPaise)}
                          </td>
                          <td>
                            {inv.status === 'CANCELLED' ? (
                              <StatusBadge status="CANCELLED" />
                            ) : inv.status === 'DRAFT' ? (
                              <StatusBadge status="DRAFT" />
                            ) : (
                              <StatusBadge status={inv.paymentStatus} />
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
              title="Low Stock Alerts"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNavigate('stock')}
                  icon={<ArrowRight strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                >
                  Stock
                </Button>
              }
            >
              {data.lowStockProducts.length === 0 ? (
                <EmptyState
                  icon={<Package strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  title="Stock levels are healthy"
                  description="No active products are at or below their minimum stock threshold."
                />
              ) : (
                <div className="divide-y divide-olive-border">
                  {data.lowStockProducts.map((p) => {
                    const isOut = p.stockMilli <= 0;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-olive-pale/50"
                      >
                        <div className="min-w-0">
                          <p
                            className="truncate text-[14px] font-medium text-olive-ink"
                            title={p.name}
                          >
                            {p.name}
                          </p>
                          <p className="font-mono text-[12px] text-olive-muted">{p.sku}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <StatusBadge status={isOut ? 'OUT_OF_STOCK' : 'LOW_STOCK'} />
                          <p className="mt-1 text-[12px] font-semibold tabular-nums text-olive-ink">
                            {formatQty(p.stockMilli, p.unit)}
                            <span className="ml-1 font-normal text-olive-muted">
                              / Min {formatQty(p.minStockMilli, p.unit)}
                            </span>
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
};
