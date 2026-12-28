import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  IndianRupee,
  Package,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import { DashboardSummaryDTO, SalesInvoiceDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { formatGstRate } from '@shared/utils/gst';
import { formatQty } from '@shared/utils/quantity';
import { apiClient, formatDateDDMMYYYY, unwrapApi } from '../../lib/api';
import { Badge, StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';
import { Modal } from '../ui/Modal';
import { MobileNavKey } from './MobileAppShell';

interface MobileDashboardViewProps {
  onNavigate: (tab: MobileNavKey) => void;
}

export const MobileDashboardView: React.FC<MobileDashboardViewProps> = ({ onNavigate }) => {
  const [data, setData] = useState<DashboardSummaryDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<SalesInvoiceDTO | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const summary = await unwrapApi(apiClient.dashboard.getSummary());
      setData(summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard summary');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const openInvoiceDetail = async (id: number) => {
    setInvoiceLoading(true);
    try {
      const full = await unwrapApi(apiClient.invoices.getById(id));
      if (full) setSelectedInvoice(full);
    } catch {
      // Keep UI clean; toast/network banner surfaces connection failures
    } finally {
      setInvoiceLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold leading-tight text-olive-ink">Daily Overview</h1>
          <p className="text-[12px] text-olive-muted">
            Live wholesale summary (use Windows desktop app to create bills or edits)
          </p>
        </div>
        <Button
          variant="secondary"
          className="min-h-[44px]"
          icon={<RefreshCw strokeWidth={1.75} className="h-[18px] w-[18px]" />}
          loading={loading}
          onClick={() => void loadSummary()}
        >
          Refresh
        </Button>
      </div>

      {loading && !data ? (
        <LoadingState label="Loading live summary..." />
      ) : error && !data ? (
        <ErrorState message={error} onRetry={() => void loadSummary()} />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-olive-muted">
                <span>Today&apos;s Sales</span>
                <IndianRupee strokeWidth={1.75} className="h-4 w-4 text-olive-primary" aria-hidden="true" />
              </div>
              <p className="mt-2 text-[20px] font-bold leading-tight tabular-nums text-olive-dark">
                {formatINR(data.todaySalesPaise)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('receivables')}
              className="rounded-[12px] border border-olive-border bg-white p-3.5 text-left transition-colors hover:bg-olive-pale/40"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-olive-muted">
                <span>Pending Dues</span>
                <Clock strokeWidth={1.75} className="h-4 w-4 text-olive-warning" aria-hidden="true" />
              </div>
              <p className="mt-2 text-[20px] font-bold leading-tight tabular-nums text-olive-dark">
                {formatINR(data.customerOutstandingPaise)}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="rounded-[12px] border border-olive-border bg-white p-3.5 text-left transition-colors hover:bg-olive-pale/40"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-olive-muted">
                <span>Low Stock</span>
                <AlertTriangle
                  strokeWidth={1.75}
                  className={`h-4 w-4 ${data.lowStockCount > 0 ? 'text-olive-warning' : 'text-olive-success'}`}
                  aria-hidden="true"
                />
              </div>
              <p
                className={`mt-2 text-[20px] font-bold leading-tight tabular-nums ${
                  data.lowStockCount > 0 ? 'text-olive-warning' : 'text-olive-success'
                }`}
              >
                {data.lowStockCount}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="rounded-[12px] border border-olive-border bg-white p-3.5 text-left transition-colors hover:bg-olive-pale/40"
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-wide text-olive-muted">
                <span>Active Items</span>
                <Package strokeWidth={1.75} className="h-4 w-4 text-olive-primary" aria-hidden="true" />
              </div>
              <p className="mt-2 text-[20px] font-bold leading-tight tabular-nums text-olive-dark">
                {data.totalProducts}
              </p>
            </button>
          </div>

          <Card title="Recent Sales" subtitle="Tap an invoice to view details">
            {data.recentInvoices.length === 0 ? (
              <EmptyState
                icon={<Receipt strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title="No sales bills recorded yet"
                description="Finalized bills created on the Windows app will appear here live."
              />
            ) : (
              <div className="divide-y divide-olive-border/80">
                {data.recentInvoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    disabled={invoiceLoading}
                    onClick={() => void openInvoiceDetail(inv.id)}
                    className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-olive-pale/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[13px] font-bold text-olive-dark">
                          {inv.invoiceNumber}
                        </span>
                        <Badge tone={inv.priceType === 'RETAIL' ? 'blue' : 'slate'}>
                          {inv.priceType}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-[13px] text-olive-ink">{inv.customerName}</p>
                      <p className="text-[11px] tabular-nums text-olive-muted">
                        {formatDateDDMMYYYY(inv.invoiceDate)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[14px] font-bold tabular-nums text-olive-dark">
                        {formatINR(inv.grandTotalPaise)}
                      </p>
                      <div className="mt-1">
                        <StatusBadge status={inv.paymentStatus} />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Low Stock Alerts"
            subtitle={
              data.lowStockProducts.length > 0
                ? `${data.lowStockProducts.length} items at or below minimum stock`
                : 'No low stock items'
            }
          >
            {data.lowStockProducts.length === 0 ? (
              <EmptyState
                icon={<Package strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title="All stock levels healthy"
                description="Products falling below their alert threshold appear here."
              />
            ) : (
              <div className="divide-y divide-olive-border/80">
                {data.lowStockProducts.slice(0, 10).map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-olive-ink">{p.name}</p>
                      <p className="font-mono text-[11px] text-olive-muted">{p.sku}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={`text-[13px] font-bold tabular-nums ${
                          p.stockMilli <= 0 ? 'text-olive-danger' : 'text-olive-warning'
                        }`}
                      >
                        {formatQty(p.stockMilli, p.unit)}
                      </p>
                      <p className="text-[11px] tabular-nums text-olive-muted">
                        Min: {formatQty(p.minStockMilli, p.unit)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}

      <Modal
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={selectedInvoice ? `Invoice ${selectedInvoice.invoiceNumber}` : 'Invoice'}
        subtitle={
          selectedInvoice
            ? `${selectedInvoice.customerName} • ${formatDateDDMMYYYY(selectedInvoice.invoiceDate)} • ${selectedInvoice.priceType}`
            : undefined
        }
        maxWidthClass="max-w-lg"
        footer={
          <Button variant="secondary" onClick={() => setSelectedInvoice(null)}>
            Close
          </Button>
        }
      >
        {selectedInvoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 rounded-[10px] border border-olive-border bg-olive-pale/50 p-3 text-center">
              <div>
                <p className="text-[11px] text-olive-muted">Grand Total</p>
                <p className="text-[14px] font-bold tabular-nums text-olive-dark">
                  {formatINR(selectedInvoice.grandTotalPaise)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-olive-muted">Paid</p>
                <p className="text-[14px] font-bold tabular-nums text-olive-success">
                  {formatINR(selectedInvoice.paidPaise)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-olive-muted">Balance</p>
                <p className="text-[14px] font-bold tabular-nums text-olive-warning">
                  {formatINR(selectedInvoice.balancePaise)}
                </p>
              </div>
            </div>

            <div className="divide-y divide-olive-border rounded-[10px] border border-olive-border bg-white">
              {selectedInvoice.items.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-olive-ink">{item.productName}</p>
                    <p className="text-[11px] tabular-nums text-olive-muted">
                      {formatQty(item.qtyMilli, item.unit)} × {formatINR(item.unitPricePaise)} • GST{' '}
                      {formatGstRate(item.gstBps)}
                    </p>
                  </div>
                  <p className="shrink-0 font-bold tabular-nums text-olive-dark">
                    {formatINR(item.lineTotalPaise)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
