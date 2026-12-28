import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, FileSpreadsheet, RefreshCw } from 'lucide-react';
import {
  AuthUserDTO,
  GstReportDTO,
  PurchaseReportDTO,
  SalesReportDTO,
  StockReportDTO,
} from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { formatGstRate } from '@shared/utils/gst';
import { formatQty } from '@shared/utils/quantity';
import { buildReportCsvPayload, CsvReportTab, formatReportPeriodLabel } from '@shared/utils/report-csv';
import { apiClient, formatLocalDateInput, unwrapApi } from '../../lib/api';
import { StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { DateInput } from '../ui/DateInput';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';

type MobileReportTab = 'sales' | 'gst' | 'stock' | 'purchases';

interface MobileReportsViewProps {
  currentUser: AuthUserDTO;
}

export const MobileReportsView: React.FC<MobileReportsViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'ADMIN';
  const todayStr = formatLocalDateInput(new Date());
  const monthStartStr = formatLocalDateInput(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );

  const [tab, setTab] = useState<MobileReportTab>('sales');
  const [fromDate, setFromDate] = useState(monthStartStr);
  const [toDate, setToDate] = useState(todayStr);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [salesReport, setSalesReport] = useState<SalesReportDTO | null>(null);
  const [gstReport, setGstReport] = useState<GstReportDTO | null>(null);
  const [stockReport, setStockReport] = useState<StockReportDTO | null>(null);
  const [purchaseReport, setPurchaseReport] = useState<PurchaseReportDTO | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'sales') {
        setSalesReport(
          await unwrapApi(apiClient.reports.sales({ fromDate, toDate, groupBy: 'DAY' })),
        );
      } else if (tab === 'gst') {
        setGstReport(
          await unwrapApi(apiClient.reports.gst({ fromDate, toDate, groupBy: 'DAY' })),
        );
      } else if (tab === 'stock') {
        setStockReport(await unwrapApi(apiClient.reports.stock()));
      } else if (tab === 'purchases') {
        setPurchaseReport(
          await unwrapApi(apiClient.reports.purchases({ fromDate, toDate, groupBy: 'DAY' })),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load report');
    } finally {
      setLoading(false);
    }
  }, [tab, fromDate, toDate]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleDownloadCsv = async () => {
    const csvTabMap: Record<MobileReportTab, CsvReportTab> = {
      sales: 'dailySales',
      gst: 'gst',
      stock: 'currentStock',
      purchases: 'purchases',
    };
    const csvTab = csvTabMap[tab];
    const payload = buildReportCsvPayload({
      tab: csvTab,
      salesReport,
      gstReport,
      stockReport,
      purchaseReport,
    });
    if (payload.rows.length === 0) return;

    setExporting(true);
    try {
      await unwrapApi(
        apiClient.reports.exportCsv({
          defaultFileName: `garuda-${tab}-${fromDate}-to-${toDate}.csv`,
          headers: payload.headers,
          rows: payload.rows,
        }),
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold leading-tight text-olive-ink">Reports</h1>
          <p className="text-[12px] text-olive-muted">View-only sales, GST, stock, and purchase totals</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="min-h-[44px]"
            icon={<FileSpreadsheet strokeWidth={1.75} className="h-[18px] w-[18px]" />}
            loading={exporting}
            onClick={() => void handleDownloadCsv()}
          >
            CSV
          </Button>
          <Button
            variant="secondary"
            className="min-h-[44px]"
            icon={<RefreshCw strokeWidth={1.75} className="h-[18px] w-[18px]" />}
            loading={loading}
            onClick={() => void loadReport()}
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="grid grid-cols-4 gap-1.5 rounded-[10px] border border-olive-border bg-white p-1.5">
        {(
          [
            { key: 'sales', label: 'Sales' },
            { key: 'gst', label: 'GST' },
            { key: 'stock', label: 'Stock' },
            { key: 'purchases', label: 'Purchases' },
          ] as Array<{ key: MobileReportTab; label: string }>
        ).map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(item.key)}
              className={`min-h-[44px] rounded-[8px] px-2 text-[12px] font-semibold transition-colors ${
                active
                  ? 'bg-olive-primary text-white'
                  : 'text-olive-ink hover:bg-olive-pale'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Date Range (for date-scoped reports) */}
      {tab !== 'stock' && (
        <div className="space-y-2.5 rounded-[12px] border border-olive-border bg-white p-3">
          <div className="grid grid-cols-2 gap-2">
            <DateInput label="From Date" value={fromDate} onChange={setFromDate} />
            <DateInput label="To Date" value={toDate} onChange={setToDate} />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setFromDate(todayStr);
                setToDate(todayStr);
              }}
              className="min-h-[38px] flex-1 rounded-[8px] border border-olive-border bg-olive-bg px-3 text-[12px] font-semibold text-olive-ink hover:bg-olive-pale"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                setFromDate(monthStartStr);
                setToDate(todayStr);
              }}
              className="min-h-[38px] flex-1 rounded-[8px] border border-olive-border bg-olive-bg px-3 text-[12px] font-semibold text-olive-ink hover:bg-olive-pale"
            >
              This Month
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading report..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadReport()} />
      ) : tab === 'sales' && salesReport ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Total Sales</span>
              <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-dark">
                {formatINR(salesReport.summary.grandTotalPaise)}
              </p>
              <p className="text-[11px] text-olive-muted">
                {salesReport.summary.invoiceCount} invoices
              </p>
            </div>
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Balance Due</span>
              <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-warning">
                {formatINR(salesReport.summary.balancePaise)}
              </p>
              <p className="text-[11px] text-olive-muted">
                Paid {formatINR(salesReport.summary.paidPaise)}
              </p>
            </div>
            <div className="rounded-[12px] border border-olive-border bg-olive-pale/60 p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Wholesale</span>
              <p className="mt-1 text-[17px] font-bold tabular-nums text-olive-dark">
                {formatINR(salesReport.priceTypeSplit.wholesale.grandTotalPaise)}
              </p>
              <p className="text-[11px] text-olive-muted">
                {salesReport.priceTypeSplit.wholesale.invoiceCount} bills
              </p>
            </div>
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Retail</span>
              <p className="mt-1 text-[17px] font-bold tabular-nums text-olive-dark">
                {formatINR(salesReport.priceTypeSplit.retail.grandTotalPaise)}
              </p>
              <p className="text-[11px] text-olive-muted">
                {salesReport.priceTypeSplit.retail.invoiceCount} bills
              </p>
            </div>
          </div>

          <Card title="Daily Sales Breakdown">
            {salesReport.periodBreakdown.length === 0 ? (
              <p className="p-4 text-[13px] text-olive-muted">No sales in selected date range.</p>
            ) : (
              <div className="divide-y divide-olive-border/80">
                {salesReport.periodBreakdown.map((row) => (
                  <div key={row.period} className="flex items-center justify-between gap-2 px-4 py-2.5 text-[13px]">
                    <div>
                      <p className="font-semibold tabular-nums text-olive-ink">
                        {formatReportPeriodLabel(row.period, 'dailySales')}
                      </p>
                      <p className="text-[11px] text-olive-muted">
                        {row.invoiceCount} bills (W: {row.wholesaleCount}, R: {row.retailCount})
                      </p>
                    </div>
                    <p className="font-bold tabular-nums text-olive-dark">
                      {formatINR(row.grandTotalPaise)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : tab === 'gst' && gstReport ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Outward Tax (Sales)</span>
              <p className="mt-1 text-[18px] font-bold tabular-nums text-olive-dark">
                {formatINR(gstReport.outwardSupplies.totalTaxPaise)}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-olive-muted">
                Taxable: {formatINR(gstReport.outwardSupplies.taxablePaise)}
              </p>
            </div>
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Inward Tax (ITC)</span>
              <p className="mt-1 text-[18px] font-bold tabular-nums text-olive-success">
                {formatINR(gstReport.inwardSupplies.totalTaxPaise)}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-olive-muted">
                Taxable: {formatINR(gstReport.inwardSupplies.taxablePaise)}
              </p>
            </div>
            <div className="rounded-[12px] border border-olive-border bg-olive-pale/70 p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Net GST Liability</span>
              <p className="mt-1 text-[18px] font-bold tabular-nums text-olive-dark">
                {formatINR(gstReport.netGstLiabilityPaise)}
              </p>
            </div>
          </div>

          <Card title="Rate-wise Sales Tax">
            {gstReport.rateWiseOutward.length === 0 ? (
              <p className="p-4 text-[13px] text-olive-muted">No taxable sales in selected range.</p>
            ) : (
              <div className="divide-y divide-olive-border/80">
                {gstReport.rateWiseOutward.map((r) => (
                  <div key={r.gstBps} className="flex items-center justify-between gap-2 px-4 py-2.5 text-[13px]">
                    <div>
                      <p className="font-semibold text-olive-ink">GST {formatGstRate(r.gstBps)}</p>
                      <p className="text-[11px] tabular-nums text-olive-muted">
                        Taxable {formatINR(r.taxablePaise)}
                      </p>
                    </div>
                    <p className="font-bold tabular-nums text-olive-dark">{formatINR(r.totalTaxPaise)}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : tab === 'stock' && stockReport ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Total SKUs</span>
              <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-dark">
                {stockReport.totalSkus}
              </p>
              <p className="text-[11px] text-olive-muted">
                Low: {stockReport.lowStockSkus} • Out: {stockReport.outOfStockSkus}
              </p>
            </div>
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Selling Value</span>
              <p className="mt-1 text-[18px] font-bold tabular-nums text-olive-dark">
                {formatINR(stockReport.totalSellingValuationPaise)}
              </p>
              {isAdmin && (
                <p className="text-[11px] tabular-nums text-olive-muted">
                  Cost: {formatINR(stockReport.totalCostValuationPaise)}
                </p>
              )}
            </div>
          </div>

          <Card title="Stock Valuation Items">
            <div className="divide-y divide-olive-border/80">
              {stockReport.items.slice(0, 60).map((item) => (
                <div key={item.productId} className="flex items-center justify-between gap-2 px-4 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-olive-ink">{item.name}</p>
                    <p className="text-[11px] tabular-nums text-olive-muted">
                      {item.sku} • {formatQty(item.stockMilli, item.unit)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusBadge
                      status={
                        item.status === 'OUT'
                          ? 'OUT_OF_STOCK'
                          : item.status === 'LOW'
                            ? 'LOW_STOCK'
                            : 'IN_STOCK'
                      }
                    />
                    <p className="mt-0.5 text-[12px] font-bold tabular-nums text-olive-dark">
                      {formatINR(item.sellingValuationPaise)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : tab === 'purchases' && purchaseReport ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
            <span className="text-[11px] font-semibold uppercase text-olive-muted">Purchase Total</span>
            <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-dark">
              {formatINR(purchaseReport.summary.grandTotalPaise)}
            </p>
            <p className="text-[11px] text-olive-muted">
              {purchaseReport.summary.purchaseCount} purchase bills
            </p>
          </div>
          <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
            <span className="text-[11px] font-semibold uppercase text-olive-muted">Total GST Paid</span>
            <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-dark">
              {formatINR(purchaseReport.summary.totalTaxPaise)}
            </p>
            <p className="text-[11px] tabular-nums text-olive-muted">
              Taxable: {formatINR(purchaseReport.summary.taxablePaise)}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-[12px] border border-olive-border bg-white p-6 text-center text-[13px] text-olive-muted">
          <BarChart3 strokeWidth={1.75} className="mx-auto mb-2 h-6 w-6 text-olive-primary" />
          No report data available.
        </div>
      )}
    </div>
  );
};
