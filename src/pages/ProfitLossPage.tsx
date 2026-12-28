import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileSpreadsheet,
  IndianRupee,
  Percent,
  RefreshCw,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { ProfitLossProductRowDTO, ProfitLossReportDTO } from '@shared/types/api';
import { formatINR, paiseToDecimalString } from '@shared/utils/currency';
import { formatQty } from '@shared/utils/quantity';
import { ProfitLossCharts } from '../components/charts/ProfitLossCharts';
import { SearchInput } from '../components/common/SearchInput';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Select } from '../components/ui/Select';
import { SortableHeader, SortDirection } from '../components/ui/SortableHeader';
import { useToast } from '../hooks/useToast';
import { apiClient, unwrapApi } from '../lib/api';

function formatMarginPct(marginBps: number): string {
  return `${(marginBps / 100).toFixed(2)}%`;
}

export const ProfitLossPage: React.FC = () => {
  const toast = useToast();
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [scope, setScope] = useState<'month' | 'lifetime'>('month');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PROFIT' | 'LOSS'>('ALL');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'productName' | 'revenue' | 'cost' | 'profit' | 'margin'>('profit');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [report, setReport] = useState<ProfitLossReportDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadReport = useCallback(
    async (monthOverride?: string) => {
      setLoading(true);
      setError(null);
      try {
        const target = monthOverride !== undefined ? monthOverride : selectedMonth;
        const data = await unwrapApi(
          apiClient.reports.profitLoss(target ? { month: target } : undefined),
        );
        setReport(data);
        if (!target) {
          setSelectedMonth(data.selectedMonth);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load Profit & Loss stats';
        setError(msg);
        toast.error('Failed to load Profit & Loss', msg);
      } finally {
        setLoading(false);
      }
    },
    [selectedMonth, toast],
  );

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const activeSummary = report
    ? scope === 'month'
      ? report.monthSummary
      : report.lifetimeSummary
    : null;

  const filteredRows = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();

    const rows = report.productBreakdown.filter((r) => {
      const qty = scope === 'month' ? r.monthQtyMilli : r.lifetimeQtyMilli;
      if (qty <= 0) return false;
      const profit = scope === 'month' ? r.monthNetProfitPaise : r.lifetimeNetProfitPaise;
      if (statusFilter === 'PROFIT' && profit < 0) return false;
      if (statusFilter === 'LOSS' && profit >= 0) return false;
      if (!q) return true;
      return (
        r.productName.toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q) ||
        r.categoryName.toLowerCase().includes(q)
      );
    });

    const getVal = (row: ProfitLossProductRowDTO) => {
      switch (sortBy) {
        case 'productName':
          return row.productName.toLowerCase();
        case 'revenue':
          return scope === 'month' ? row.monthRevenueExclGstPaise : row.lifetimeRevenueExclGstPaise;
        case 'cost':
          return scope === 'month' ? row.monthPurchaseCostPaise : row.lifetimePurchaseCostPaise;
        case 'margin':
          return scope === 'month' ? row.monthMarginBps : row.lifetimeMarginBps;
        case 'profit':
        default:
          return scope === 'month' ? row.monthNetProfitPaise : row.lifetimeNetProfitPaise;
      }
    };

    return [...rows].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (va < vb) return sortDir === 'asc' ? -1 : 1;
      if (va > vb) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [report, scope, statusFilter, search, sortBy, sortDir]);

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'productName' ? 'asc' : 'desc');
    }
  };

  const handleExportCsv = async () => {
    if (!report || filteredRows.length === 0) return;
    setExporting(true);
    try {
      const headers = [
        'SKU',
        'Product Name',
        'Category',
        'Unit',
        'Qty Sold',
        'Net Sales (Excl. GST)',
        'Purchase Cost (COGS)',
        'Net Profit / Loss',
        'Margin %',
      ];
      const rows = filteredRows.map((r) => {
        const qty = scope === 'month' ? r.monthQtyMilli : r.lifetimeQtyMilli;
        const rev = scope === 'month' ? r.monthRevenueExclGstPaise : r.lifetimeRevenueExclGstPaise;
        const cost = scope === 'month' ? r.monthPurchaseCostPaise : r.lifetimePurchaseCostPaise;
        const prof = scope === 'month' ? r.monthNetProfitPaise : r.lifetimeNetProfitPaise;
        const margin = scope === 'month' ? r.monthMarginBps : r.lifetimeMarginBps;
        return [
          r.sku,
          r.productName,
          r.categoryName,
          r.unit,
          Number((qty / 1000).toFixed(3)),
          paiseToDecimalString(rev),
          paiseToDecimalString(cost),
          paiseToDecimalString(prof),
          (margin / 100).toFixed(2),
        ];
      });
      const label = scope === 'month' ? report.selectedMonth : 'lifetime';
      await unwrapApi(
        apiClient.reports.exportCsv({
          defaultFileName: `garuda-profit-loss-${label}.csv`,
          headers,
          rows,
        }),
      );
      toast.success('Profit & Loss CSV exported');
    } catch (err) {
      toast.error('CSV export failed', err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profit & Loss"
        subtitle="Admin-only product, monthly, and lifetime profit stats (sales excl. GST minus purchase cost)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="olive">Admin Only</Badge>
            <Button
              variant="secondary"
              icon={<FileSpreadsheet strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              onClick={() => void handleExportCsv()}
              loading={exporting}
              disabled={filteredRows.length === 0}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              icon={<RefreshCw strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              onClick={() => void loadReport()}
              loading={loading}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* Period Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-olive-border bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[8px] border border-olive-border bg-olive-bg p-0.5 text-[13px]">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`h-9 rounded-[6px] px-3.5 font-semibold transition-colors ${
                scope === 'month' ? 'bg-olive-primary text-white' : 'text-olive-muted hover:text-olive-ink'
              }`}
            >
              Selected Month
            </button>
            <button
              type="button"
              onClick={() => setScope('lifetime')}
              className={`h-9 rounded-[6px] px-3.5 font-semibold transition-colors ${
                scope === 'lifetime' ? 'bg-olive-primary text-white' : 'text-olive-muted hover:text-olive-ink'
              }`}
            >
              Lifetime Total
            </button>
          </div>

          {scope === 'month' && report && (
            <div className="w-44">
              <Select
                aria-label="Select Month"
                value={selectedMonth || report.selectedMonth}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedMonth(next);
                  void loadReport(next);
                }}
              >
                {report.availableMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    {ym}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        {report && (
          <div className="text-[12px] text-olive-muted tabular-nums">
            Lifetime Net Profit:{' '}
            <strong
              className={
                report.lifetimeSummary.netProfitPaise >= 0
                  ? 'text-olive-success'
                  : 'text-olive-danger'
              }
            >
              {formatINR(report.lifetimeSummary.netProfitPaise)}
            </strong>{' '}
            ({formatMarginPct(report.lifetimeSummary.marginBps)})
          </div>
        )}
      </div>

      {loading && !report ? (
        <LoadingState label="Calculating Profit & Loss stats..." />
      ) : error && !report ? (
        <ErrorState message={error} onRetry={() => void loadReport()} />
      ) : report && activeSummary ? (
        <>
          {activeSummary.missingCostLineCount > 0 && (
            <div className="flex items-center gap-2.5 rounded-[10px] border border-[#EED9A4] bg-olive-warningBg px-4 py-2.5 text-[13px] text-olive-warning">
              <AlertTriangle strokeWidth={1.75} className="h-[18px] w-[18px] shrink-0" />
              <span>
                {activeSummary.missingCostLineCount} sold line item(s) had ₹0 purchase cost recorded at
                billing time; update product purchase prices for accurate future margins.
              </span>
            </div>
          )}

          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Net Sales (Excl. GST)
                </span>
                <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-olive-pale text-olive-primary">
                  <IndianRupee strokeWidth={1.75} className="h-[18px] w-[18px]" />
                </span>
              </div>
              <p className="mt-3 text-[26px] font-bold leading-none tabular-nums text-olive-dark">
                {formatINR(activeSummary.revenueExclGstPaise)}
              </p>
              <p className="mt-2 text-[12px] tabular-nums text-olive-muted">
                {activeSummary.invoiceCount} bills • GST {formatINR(activeSummary.gstCollectedPaise)}
              </p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Purchase Cost (COGS)
                </span>
                <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-olive-warningBg text-olive-warning">
                  <ShoppingBag strokeWidth={1.75} className="h-[18px] w-[18px]" />
                </span>
              </div>
              <p className="mt-3 text-[26px] font-bold leading-none tabular-nums text-olive-dark">
                {formatINR(activeSummary.purchaseCostPaise)}
              </p>
              <p className="mt-2 text-[12px] text-olive-muted">Cost of sold goods snapshot</p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  {activeSummary.netProfitPaise >= 0 ? 'Net Profit' : 'Net Loss'}
                </span>
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-[8px] ${
                    activeSummary.netProfitPaise >= 0
                      ? 'bg-[#E9F2E6] text-olive-success'
                      : 'bg-[#FBEEEC] text-olive-danger'
                  }`}
                >
                  {activeSummary.netProfitPaise >= 0 ? (
                    <TrendingUp strokeWidth={1.75} className="h-[18px] w-[18px]" />
                  ) : (
                    <TrendingDown strokeWidth={1.75} className="h-[18px] w-[18px]" />
                  )}
                </span>
              </div>
              <p
                className={`mt-3 text-[26px] font-bold leading-none tabular-nums ${
                  activeSummary.netProfitPaise >= 0 ? 'text-olive-success' : 'text-olive-danger'
                }`}
              >
                {formatINR(activeSummary.netProfitPaise)}
              </p>
              <p className="mt-2 text-[12px] text-olive-muted">
                {scope === 'month' ? `Month ${report.selectedMonth}` : 'All finalized sales'}
              </p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Profit Margin
                </span>
                <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-olive-pale text-olive-primary">
                  <Percent strokeWidth={1.75} className="h-[18px] w-[18px]" />
                </span>
              </div>
              <p
                className={`mt-3 text-[26px] font-bold leading-none tabular-nums ${
                  activeSummary.marginBps >= 0 ? 'text-olive-dark' : 'text-olive-danger'
                }`}
              >
                {formatMarginPct(activeSummary.marginBps)}
              </p>
              <p className="mt-2 text-[12px] text-olive-muted">
                {activeSummary.profitableProductCount} profit • {activeSummary.lossProductCount} loss SKUs
              </p>
            </div>
          </div>

          {/* Bar Chart & Pie Chart */}
          <ProfitLossCharts
            scope={scope}
            summary={activeSummary}
            monthlySeries={report.monthlySeries}
            productBreakdown={report.productBreakdown}
            categoryBreakdown={report.categoryBreakdown}
          />

          {/* Per-Product Profit & Loss Table */}
          <Card
            title="Product-Wise Profit & Loss"
            subtitle={`${filteredRows.length} products sold in ${scope === 'month' ? report.selectedMonth : 'lifetime'}`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-60">
                  <SearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder="Search product or SKU..."
                    aria-label="Search product profit rows"
                  />
                </div>
                <div className="w-40">
                  <Select
                    aria-label="Filter by profit or loss"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  >
                    <option value="ALL">All Products</option>
                    <option value="PROFIT">Profitable Only</option>
                    <option value="LOSS">Loss Only</option>
                  </Select>
                </div>
              </div>
            }
          >
            {filteredRows.length === 0 ? (
              <EmptyState
                icon={<TrendingUp strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title="No finalized product sales found"
                description="Finalize sales invoices in Sales & Billing to track per-product profit and loss."
              />
            ) : (
              <div className="max-h-[460px] overflow-auto">
                <table className="ui-table text-[13px]">
                  <thead>
                    <tr>
                      <SortableHeader
                        label="Product"
                        active={sortBy === 'productName'}
                        direction={sortDir}
                        onClick={() => toggleSort('productName')}
                      />
                      <th>Category</th>
                      <th className="text-right">Qty Sold</th>
                      <SortableHeader
                        label="Sales (Excl. GST)"
                        align="right"
                        active={sortBy === 'revenue'}
                        direction={sortDir}
                        onClick={() => toggleSort('revenue')}
                      />
                      <SortableHeader
                        label="Purchase Cost"
                        align="right"
                        active={sortBy === 'cost'}
                        direction={sortDir}
                        onClick={() => toggleSort('cost')}
                      />
                      <SortableHeader
                        label="Profit / Loss"
                        align="right"
                        active={sortBy === 'profit'}
                        direction={sortDir}
                        onClick={() => toggleSort('profit')}
                      />
                      <SortableHeader
                        label="Margin"
                        align="right"
                        active={sortBy === 'margin'}
                        direction={sortDir}
                        onClick={() => toggleSort('margin')}
                      />
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => {
                      const qty = scope === 'month' ? row.monthQtyMilli : row.lifetimeQtyMilli;
                      const rev =
                        scope === 'month' ? row.monthRevenueExclGstPaise : row.lifetimeRevenueExclGstPaise;
                      const cost =
                        scope === 'month' ? row.monthPurchaseCostPaise : row.lifetimePurchaseCostPaise;
                      const profit =
                        scope === 'month' ? row.monthNetProfitPaise : row.lifetimeNetProfitPaise;
                      const margin = scope === 'month' ? row.monthMarginBps : row.lifetimeMarginBps;

                      return (
                        <tr key={row.productId}>
                          <td className="max-w-[230px]">
                            <p className="truncate font-semibold text-olive-ink" title={row.productName}>
                              {row.productName}
                            </p>
                            <p className="font-mono text-[11px] text-olive-muted">{row.sku}</p>
                          </td>
                          <td className="text-olive-muted">{row.categoryName}</td>
                          <td className="whitespace-nowrap text-right tabular-nums">
                            {formatQty(qty, row.unit)}
                          </td>
                          <td className="whitespace-nowrap text-right font-medium tabular-nums text-olive-ink">
                            {formatINR(rev)}
                          </td>
                          <td className="whitespace-nowrap text-right tabular-nums text-olive-muted">
                            {formatINR(cost)}
                          </td>
                          <td
                            className={`whitespace-nowrap text-right font-bold tabular-nums ${
                              profit >= 0 ? 'text-olive-success' : 'text-olive-danger'
                            }`}
                          >
                            {formatINR(profit)}
                          </td>
                          <td
                            className={`whitespace-nowrap text-right font-semibold tabular-nums ${
                              margin >= 0 ? 'text-olive-dark' : 'text-olive-danger'
                            }`}
                          >
                            {formatMarginPct(margin)}
                          </td>
                          <td>
                            <Badge tone={profit >= 0 ? 'green' : 'red'}>
                              {profit >= 0 ? 'Profit' : 'Loss'}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
};
