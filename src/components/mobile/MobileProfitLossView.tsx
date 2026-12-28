import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import { ProfitLossReportDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { formatQty } from '@shared/utils/quantity';
import { apiClient, unwrapApi } from '../../lib/api';
import { ProfitLossCharts } from '../charts/ProfitLossCharts';
import { SearchInput } from '../common/SearchInput';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';
import { Select } from '../ui/Select';

function formatMarginPct(marginBps: number): string {
  return `${(marginBps / 100).toFixed(2)}%`;
}

export const MobileProfitLossView: React.FC = () => {
  const [selectedMonth, setSelectedMonth] = useState('');
  const [scope, setScope] = useState<'month' | 'lifetime'>('month');
  const [search, setSearch] = useState('');
  const [report, setReport] = useState<ProfitLossReportDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
        if (!target) setSelectedMonth(data.selectedMonth);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load Profit & Loss stats');
      } finally {
        setLoading(false);
      }
    },
    [selectedMonth],
  );

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const activeSummary = report
    ? scope === 'month'
      ? report.monthSummary
      : report.lifetimeSummary
    : null;

  const filteredProducts = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.productBreakdown
      .filter((r) => {
        const qty = scope === 'month' ? r.monthQtyMilli : r.lifetimeQtyMilli;
        if (qty <= 0) return false;
        if (!q) return true;
        return (
          r.productName.toLowerCase().includes(q) ||
          r.sku.toLowerCase().includes(q) ||
          r.categoryName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const pa = scope === 'month' ? a.monthNetProfitPaise : a.lifetimeNetProfitPaise;
        const pb = scope === 'month' ? b.monthNetProfitPaise : b.lifetimeNetProfitPaise;
        return pb - pa;
      });
  }, [report, scope, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[20px] font-bold leading-tight text-olive-ink">Profit &amp; Loss</h1>
            <Badge tone="olive">Admin</Badge>
          </div>
          <p className="text-[12px] text-olive-muted">
            Net sales (excl. GST) minus purchase cost
          </p>
        </div>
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

      {/* Period Toggle */}
      <div className="space-y-2 rounded-[12px] border border-olive-border bg-white p-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setScope('month')}
            className={`min-h-[44px] flex-1 rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
              scope === 'month'
                ? 'border-olive-primary bg-olive-primary text-white'
                : 'border-olive-border bg-olive-bg text-olive-ink'
            }`}
          >
            Selected Month
          </button>
          <button
            type="button"
            onClick={() => setScope('lifetime')}
            className={`min-h-[44px] flex-1 rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
              scope === 'lifetime'
                ? 'border-olive-primary bg-olive-primary text-white'
                : 'border-olive-border bg-olive-bg text-olive-ink'
            }`}
          >
            Lifetime
          </button>
        </div>

        {scope === 'month' && report && (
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
                Month: {ym}
              </option>
            ))}
          </Select>
        )}
      </div>

      {loading && !report ? (
        <LoadingState label="Loading Profit & Loss..." />
      ) : error && !report ? (
        <ErrorState message={error} onRetry={() => void loadReport()} />
      ) : report && activeSummary ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">
                Net Sales
              </span>
              <p className="mt-1.5 text-[18px] font-bold tabular-nums text-olive-dark">
                {formatINR(activeSummary.revenueExclGstPaise)}
              </p>
              <p className="text-[11px] text-olive-muted">{activeSummary.invoiceCount} bills</p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">
                Purchase Cost
              </span>
              <p className="mt-1.5 text-[18px] font-bold tabular-nums text-olive-dark">
                {formatINR(activeSummary.purchaseCostPaise)}
              </p>
              <p className="text-[11px] text-olive-muted">COGS</p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">
                {activeSummary.netProfitPaise >= 0 ? 'Net Profit' : 'Net Loss'}
              </span>
              <p
                className={`mt-1.5 text-[18px] font-bold tabular-nums ${
                  activeSummary.netProfitPaise >= 0 ? 'text-olive-success' : 'text-olive-danger'
                }`}
              >
                {formatINR(activeSummary.netProfitPaise)}
              </p>
            </div>

            <div className="rounded-[12px] border border-olive-border bg-white p-3.5">
              <span className="text-[11px] font-semibold uppercase text-olive-muted">Margin</span>
              <p
                className={`mt-1.5 text-[18px] font-bold tabular-nums ${
                  activeSummary.marginBps >= 0 ? 'text-olive-dark' : 'text-olive-danger'
                }`}
              >
                {formatMarginPct(activeSummary.marginBps)}
              </p>
            </div>
          </div>

          <ProfitLossCharts
            scope={scope}
            summary={activeSummary}
            monthlySeries={report.monthlySeries}
            productBreakdown={report.productBreakdown}
            categoryBreakdown={report.categoryBreakdown}
            compact
          />

          <div className="space-y-2.5">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search product profit or loss..."
              aria-label="Search product P&L"
            />

            {filteredProducts.length === 0 ? (
              <EmptyState
                icon={<TrendingUp strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title="No product profit rows"
                description="Finalized bills appear here automatically."
              />
            ) : (
              filteredProducts.map((row) => {
                const qty = scope === 'month' ? row.monthQtyMilli : row.lifetimeQtyMilli;
                const rev =
                  scope === 'month' ? row.monthRevenueExclGstPaise : row.lifetimeRevenueExclGstPaise;
                const cost =
                  scope === 'month' ? row.monthPurchaseCostPaise : row.lifetimePurchaseCostPaise;
                const profit =
                  scope === 'month' ? row.monthNetProfitPaise : row.lifetimeNetProfitPaise;
                const margin = scope === 'month' ? row.monthMarginBps : row.lifetimeMarginBps;

                return (
                  <article
                    key={row.productId}
                    className="rounded-[12px] border border-olive-border bg-white p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate text-[14px] font-bold text-olive-ink">
                          {row.productName}
                        </h2>
                        <p className="text-[11px] text-olive-muted">
                          {row.sku} • {row.categoryName} • {formatQty(qty, row.unit)}
                        </p>
                      </div>
                      <Badge tone={profit >= 0 ? 'green' : 'red'}>
                        {profit >= 0 ? 'Profit' : 'Loss'}
                      </Badge>
                    </div>

                    <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-olive-border/70 pt-2 text-[12px]">
                      <div>
                        <span className="text-[10px] text-olive-muted">Sales</span>
                        <p className="font-semibold tabular-nums text-olive-ink">{formatINR(rev)}</p>
                      </div>
                      <div>
                        <span className="text-[10px] text-olive-muted">Cost</span>
                        <p className="font-semibold tabular-nums text-olive-muted">{formatINR(cost)}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-olive-muted">
                          {formatMarginPct(margin)}
                        </span>
                        <p
                          className={`font-bold tabular-nums ${
                            profit >= 0 ? 'text-olive-success' : 'text-olive-danger'
                          }`}
                        >
                          {formatINR(profit)}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};
