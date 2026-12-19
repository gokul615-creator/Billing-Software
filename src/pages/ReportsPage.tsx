import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, FileDown, FileSpreadsheet } from 'lucide-react';
import {
  CustomerDTO,
  GstReportDTO,
  PurchaseReportDTO,
  SalesReportDTO,
  StockReportDTO,
} from '@shared/types/api';
import { formatINR, paiseToDecimalString } from '@shared/utils/currency';
import { formatGstRate } from '@shared/utils/gst';
import { formatQty } from '@shared/utils/quantity';
import { StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { DateInput } from '../components/ui/DateInput';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Select } from '../components/ui/Select';
import { useToast } from '../hooks/useToast';
import { formatDateDDMMYYYY, formatLocalDateInput, unwrapApi } from '../lib/api';

type ReportTab =
  | 'dailySales'
  | 'monthlySales'
  | 'purchases'
  | 'currentStock'
  | 'lowStock'
  | 'customerOutstanding'
  | 'gst';

function defaultMonthRange() {
  const now = new Date();
  const from = formatLocalDateInput(new Date(now.getFullYear(), now.getMonth(), 1));
  const to = formatLocalDateInput(now);
  return { from, to };
}

function formatReportPeriod(period: string, tab: ReportTab): string {
  if (tab === 'dailySales') {
    return formatDateDDMMYYYY(period);
  }
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(period.trim());
  if (monthMatch) {
    return `${monthMatch[2]}/${monthMatch[1]}`;
  }
  return period;
}

export const ReportsPage: React.FC = () => {
  const toast = useToast();
  const initialRange = defaultMonthRange();

  const [tab, setTab] = useState<ReportTab>('dailySales');
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [salesReport, setSalesReport] = useState<SalesReportDTO | null>(null);
  const [purchaseReport, setPurchaseReport] = useState<PurchaseReportDTO | null>(null);
  const [stockReport, setStockReport] = useState<StockReportDTO | null>(null);
  const [gstReport, setGstReport] = useState<GstReportDTO | null>(null);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      if (tab === 'dailySales') {
        setSalesReport(
          await unwrapApi(window.api.reports.sales({ fromDate, toDate, groupBy: 'DAY' })),
        );
      } else if (tab === 'monthlySales') {
        setSalesReport(
          await unwrapApi(window.api.reports.sales({ fromDate, toDate, groupBy: 'MONTH' })),
        );
      } else if (tab === 'purchases') {
        setPurchaseReport(
          await unwrapApi(window.api.reports.purchases({ fromDate, toDate, groupBy: 'DAY' })),
        );
      } else if (tab === 'currentStock' || tab === 'lowStock') {
        setStockReport(await unwrapApi(window.api.reports.stock()));
      } else if (tab === 'customerOutstanding') {
        const c = await unwrapApi(window.api.customers.list());
        setCustomers(c.filter((x) => x.outstandingPaise > 0));
      } else if (tab === 'gst') {
        setGstReport(
          await unwrapApi(window.api.reports.gst({ fromDate, toDate, groupBy: 'DAY' })),
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate report';
      setLoadError(msg);
      toast.error('Failed to generate report', msg);
    } finally {
      setLoading(false);
    }
  }, [tab, fromDate, toDate, toast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const lowStockItems = stockReport
    ? stockReport.items.filter((i) => i.status === 'LOW' || i.status === 'OUT')
    : [];

  const handleExportCsv = async () => {
    try {
      const defaultFileName = `garuda-packs-${tab}-${toDate}.csv`;
      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];

      if ((tab === 'dailySales' || tab === 'monthlySales') && salesReport) {
        headers = [
          'Period',
          'Invoices',
          'Retail (INR)',
          'Wholesale (INR)',
          'Taxable (INR)',
          'GST (INR)',
          'Total (INR)',
        ];
        rows = salesReport.periodBreakdown.map((r) => [
          formatReportPeriod(r.period, tab),
          r.invoiceCount,
          paiseToDecimalString(r.retailTotalPaise),
          paiseToDecimalString(r.wholesaleTotalPaise),
          paiseToDecimalString(r.taxablePaise),
          paiseToDecimalString(r.taxPaise),
          paiseToDecimalString(r.grandTotalPaise),
        ]);
      } else if (tab === 'purchases' && purchaseReport) {
        headers = [
          'Purchase #',
          'Date',
          'Taxable (INR)',
          'GST (INR)',
          'Total (INR)',
          'Balance (INR)',
        ];
        rows = purchaseReport.purchases.map((p) => [
          p.purchaseNumber,
          formatDateDDMMYYYY(p.purchaseDate),
          paiseToDecimalString(p.taxablePaise),
          paiseToDecimalString(p.totalTaxPaise),
          paiseToDecimalString(p.grandTotalPaise),
          paiseToDecimalString(p.balancePaise),
        ]);
      } else if (tab === 'currentStock' && stockReport) {
        headers = ['Code', 'Product', 'Category', 'Available Qty', 'Unit', 'Min Stock', 'Status'];
        rows = stockReport.items.map((item) => [
          item.sku,
          item.name,
          item.categoryName,
          formatQty(item.stockMilli),
          item.unit,
          formatQty(item.minStockMilli),
          item.status,
        ]);
      } else if (tab === 'lowStock' && stockReport) {
        headers = ['Code', 'Product', 'Available Qty', 'Unit', 'Min Stock', 'Status'];
        rows = lowStockItems.map((item) => [
          item.sku,
          item.name,
          formatQty(item.stockMilli),
          item.unit,
          formatQty(item.minStockMilli),
          item.status,
        ]);
      } else if (tab === 'customerOutstanding') {
        headers = ['Customer', 'Mobile', 'Total Sales (INR)', 'Paid (INR)', 'Outstanding (INR)'];
        rows = customers.map((c) => [
          c.name,
          c.phone,
          paiseToDecimalString(c.totalSalesPaise),
          paiseToDecimalString(c.totalPaidPaise),
          paiseToDecimalString(c.outstandingPaise),
        ]);
      } else if (tab === 'gst' && gstReport) {
        headers = [
          'GST Rate',
          'Taxable Value (INR)',
          'CGST (INR)',
          'SGST (INR)',
          'IGST (INR)',
          'Total GST (INR)',
        ];
        rows = gstReport.rateWiseOutward.map((r) => [
          formatGstRate(r.gstBps),
          paiseToDecimalString(r.taxablePaise),
          paiseToDecimalString(r.cgstPaise),
          paiseToDecimalString(r.sgstPaise),
          paiseToDecimalString(r.igstPaise),
          paiseToDecimalString(r.totalTaxPaise),
        ]);
      }

      if (headers.length === 0) return;
      const res = await unwrapApi(
        window.api.reports.exportCsv({ defaultFileName, headers, rows }),
      );
      if (res.filePath) {
        toast.success('CSV exported', res.filePath);
      }
    } catch (err) {
      toast.error('CSV export failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleExportPdf = async () => {
    try {
      const titleMap: Record<ReportTab, string> = {
        dailySales: 'Daily Sales Report',
        monthlySales: 'Monthly Sales Report',
        purchases: 'Purchase Report',
        currentStock: 'Current Stock Report',
        lowStock: 'Low Stock Report',
        customerOutstanding: 'Customer Outstanding Report',
        gst: 'Basic GST Summary',
      };

      const bodyHtml = document.getElementById('report-printable-area')?.innerHTML ?? '';
      const html = `<!doctype html><html><head><meta charset="UTF-8"/><style>
        body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11px; color: #283226; padding: 14px; }
        h1 { font-size: 16px; margin: 0 0 2px 0; color: #34452A; }
        p.sub { color: #5F665A; margin: 0 0 14px 0; font-size: 10px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th, td { border: 1px solid #E4E8DC; padding: 5px 7px; font-size: 10px; text-align: left; }
        th { background: #F3F6EC; color: #34452A; }
        tfoot td { background: #E9EEDC; font-weight: 700; color: #283226; }
        .text-right { text-align: right; }
        .grid { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
        .grid > div { border: 1px solid #E4E8DC; padding: 8px 12px; border-radius: 6px; min-width: 140px; background: #F8F9F4; }
      </style></head><body>
      <h1>GARUDA PACKS — ${titleMap[tab]}</h1>
      <p class="sub">Period: ${formatDateDDMMYYYY(fromDate)} to ${formatDateDDMMYYYY(toDate)}</p>
      ${bodyHtml}
      </body></html>`;

      const res = await unwrapApi(
        window.api.reports.exportPdf({
          defaultFileName: `garuda-packs-${tab}-${toDate}.pdf`,
          title: `Export ${titleMap[tab]}`,
          html,
        }),
      );
      if (res.filePath) {
        toast.success('PDF exported', res.filePath);
      }
    } catch (err) {
      toast.error('PDF export failed', err instanceof Error ? err.message : undefined);
    }
  };

  const TABS: Array<{ key: ReportTab; label: string }> = [
    { key: 'dailySales', label: 'Daily Sales Report' },
    { key: 'monthlySales', label: 'Monthly Sales Report' },
    { key: 'purchases', label: 'Purchase Report' },
    { key: 'currentStock', label: 'Current Stock Report' },
    { key: 'lowStock', label: 'Low Stock Report' },
    { key: 'customerOutstanding', label: 'Customer Outstanding Report' },
    { key: 'gst', label: 'Basic GST Summary' },
  ];

  const showDateFilter =
    tab === 'dailySales' || tab === 'monthlySales' || tab === 'purchases' || tab === 'gst';

  const totalPurchaseTaxable =
    purchaseReport?.purchases.reduce((s, p) => s + p.taxablePaise, 0) ?? 0;
  const totalPurchaseTax =
    purchaseReport?.purchases.reduce((s, p) => s + p.totalTaxPaise, 0) ?? 0;
  const totalPurchaseGrand =
    purchaseReport?.purchases.reduce((s, p) => s + p.grandTotalPaise, 0) ?? 0;
  const totalPurchaseBal =
    purchaseReport?.purchases.reduce((s, p) => s + p.balancePaise, 0) ?? 0;

  const totalOutstandingBilled = customers.reduce((s, c) => s + c.totalSalesPaise, 0);
  const totalOutstandingPaid = customers.reduce((s, c) => s + c.totalPaidPaise, 0);
  const totalOutstandingBal = customers.reduce((s, c) => s + c.outstandingPaise, 0);

  const totalGstRateTaxable =
    gstReport?.rateWiseOutward.reduce((s, r) => s + r.taxablePaise, 0) ?? 0;
  const totalGstRateCgst = gstReport?.rateWiseOutward.reduce((s, r) => s + r.cgstPaise, 0) ?? 0;
  const totalGstRateSgst = gstReport?.rateWiseOutward.reduce((s, r) => s + r.sgstPaise, 0) ?? 0;
  const totalGstRateIgst = gstReport?.rateWiseOutward.reduce((s, r) => s + r.igstPaise, 0) ?? 0;
  const totalGstRateTotal =
    gstReport?.rateWiseOutward.reduce((s, r) => s + r.totalTaxPaise, 0) ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        subtitle="Essential daily sales, monthly sales, purchases, stock, customer dues, and GST summaries."
      />

      {/* Unified Selector, Date Range & Export Bar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-64">
              <Select
                label="Report Type"
                value={tab}
                onChange={(e) => setTab(e.target.value as ReportTab)}
              >
                {TABS.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </div>

            {showDateFilter && (
              <>
                <DateInput
                  label="From Date"
                  value={fromDate}
                  onChange={setFromDate}
                  className="w-[168px]"
                />
                <DateInput
                  label="To Date"
                  value={toDate}
                  onChange={setToDate}
                  className="w-[168px]"
                />
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              icon={<FileSpreadsheet strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              onClick={() => void handleExportCsv()}
            >
              Export CSV
            </Button>
            <Button
              icon={<FileDown strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              onClick={() => void handleExportPdf()}
            >
              Export PDF
            </Button>
          </div>
        </div>
      </Card>

      <div id="report-printable-area" className="space-y-5">
        {loading ? (
          <LoadingState label="Generating report..." />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={() => void loadReport()} />
        ) : (tab === 'dailySales' || tab === 'monthlySales') && salesReport ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Invoices
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {salesReport.summary.invoiceCount}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Taxable Sales
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(salesReport.summary.taxablePaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Total GST
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(salesReport.summary.totalTaxPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Total Sales
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-primary">
                  {formatINR(salesReport.summary.grandTotalPaise)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-success">
                    Retail Sales
                  </p>
                  <span className="text-[12px] tabular-nums text-olive-muted">
                    {salesReport.priceTypeSplit.retail.invoiceCount} bills
                  </span>
                </div>
                <p className="mt-2 text-[20px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(salesReport.priceTypeSplit.retail.grandTotalPaise)}
                </p>
                <p className="mt-1.5 text-[12px] tabular-nums text-olive-muted">
                  Taxable {formatINR(salesReport.priceTypeSplit.retail.taxablePaise)} • GST{' '}
                  {formatINR(salesReport.priceTypeSplit.retail.totalTaxPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-primary">
                    Wholesale Sales
                  </p>
                  <span className="text-[12px] tabular-nums text-olive-muted">
                    {salesReport.priceTypeSplit.wholesale.invoiceCount} bills
                  </span>
                </div>
                <p className="mt-2 text-[20px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(salesReport.priceTypeSplit.wholesale.grandTotalPaise)}
                </p>
                <p className="mt-1.5 text-[12px] tabular-nums text-olive-muted">
                  Taxable {formatINR(salesReport.priceTypeSplit.wholesale.taxablePaise)} • GST{' '}
                  {formatINR(salesReport.priceTypeSplit.wholesale.totalTaxPaise)}
                </p>
              </div>
            </div>

            <Card title={tab === 'dailySales' ? 'Daily Sales Summary' : 'Monthly Sales Summary'}>
              {salesReport.periodBreakdown.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  title="No sales in selected date range"
                  description="Widen the From/To dates above to include older finalized bills."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="ui-table text-[13px]">
                    <thead>
                      <tr>
                        <th>Period</th>
                        <th className="text-right">Invoices</th>
                        <th className="text-right">Retail</th>
                        <th className="text-right">Wholesale</th>
                        <th className="text-right">Taxable</th>
                        <th className="text-right">GST</th>
                        <th className="text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {salesReport.periodBreakdown.map((r) => (
                        <tr key={r.period}>
                          <td className="font-mono font-semibold text-olive-dark">
                            {formatReportPeriod(r.period, tab)}
                          </td>
                          <td className="text-right tabular-nums">{r.invoiceCount}</td>
                          <td className="text-right tabular-nums text-olive-muted">
                            {formatINR(r.retailTotalPaise)}{' '}
                            <span className="text-[11px]">({r.retailCount})</span>
                          </td>
                          <td className="text-right tabular-nums text-olive-muted">
                            {formatINR(r.wholesaleTotalPaise)}{' '}
                            <span className="text-[11px]">({r.wholesaleCount})</span>
                          </td>
                          <td className="text-right tabular-nums">
                            {formatINR(r.taxablePaise)}
                          </td>
                          <td className="text-right tabular-nums">{formatINR(r.taxPaise)}</td>
                          <td className="text-right font-semibold tabular-nums text-olive-dark">
                            {formatINR(r.grandTotalPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-olive-border bg-olive-pale font-bold text-olive-dark">
                        <td className="px-4 py-3">Total</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {salesReport.summary.invoiceCount}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(salesReport.priceTypeSplit.retail.grandTotalPaise)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(salesReport.priceTypeSplit.wholesale.grandTotalPaise)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(salesReport.summary.taxablePaise)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(salesReport.summary.totalTaxPaise)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-olive-primary">
                          {formatINR(salesReport.summary.grandTotalPaise)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>
          </>
        ) : tab === 'purchases' && purchaseReport ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Purchase Bills
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {purchaseReport.summary.purchaseCount}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Taxable Purchases
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(purchaseReport.summary.taxablePaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Input GST
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(purchaseReport.summary.totalTaxPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Total Purchased
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-primary">
                  {formatINR(purchaseReport.summary.grandTotalPaise)}
                </p>
              </div>
            </div>

            <Card title="Purchase Report">
              {purchaseReport.purchases.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  title="No purchases in selected date range"
                  description="Adjust the date range above to inspect purchase bills."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="ui-table text-[13px]">
                    <thead>
                      <tr>
                        <th>Purchase #</th>
                        <th>Date</th>
                        <th className="text-right">Taxable</th>
                        <th className="text-right">GST</th>
                        <th className="text-right">Total</th>
                        <th className="text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchaseReport.purchases.map((p) => (
                        <tr key={p.id}>
                          <td className="font-mono font-semibold text-olive-dark">
                            {p.purchaseNumber}
                          </td>
                          <td className="whitespace-nowrap tabular-nums text-olive-muted">
                            {formatDateDDMMYYYY(p.purchaseDate)}
                          </td>
                          <td className="text-right tabular-nums">{formatINR(p.taxablePaise)}</td>
                          <td className="text-right tabular-nums">{formatINR(p.totalTaxPaise)}</td>
                          <td className="text-right font-semibold tabular-nums">
                            {formatINR(p.grandTotalPaise)}
                          </td>
                          <td className="text-right font-semibold tabular-nums text-olive-warning">
                            {formatINR(p.balancePaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-olive-border bg-olive-pale font-bold text-olive-dark">
                        <td className="px-4 py-3" colSpan={2}>
                          Total ({purchaseReport.purchases.length} bills)
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(totalPurchaseTaxable)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(totalPurchaseTax)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(totalPurchaseGrand)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-olive-warning">
                          {formatINR(totalPurchaseBal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>
          </>
        ) : tab === 'currentStock' && stockReport ? (
          <Card title={`Current Stock Report (${stockReport.totalSkus} Products)`}>
            {stockReport.items.length === 0 ? (
              <EmptyState
                icon={<BarChart3 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title="No active products in inventory"
                description="Add products in the Products page to track stock valuation."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="ui-table text-[13px]">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Code</th>
                      <th>Category</th>
                      <th className="text-right">Available Qty</th>
                      <th className="text-right">Min Stock</th>
                      <th className="text-right">Stock Value (Cost)</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stockReport.items.map((item) => (
                      <tr key={item.productId}>
                        <td className="font-medium text-olive-ink">{item.name}</td>
                        <td className="font-mono text-[12px] text-olive-muted">{item.sku}</td>
                        <td className="text-olive-muted">{item.categoryName}</td>
                        <td className="text-right font-semibold tabular-nums">
                          {formatQty(item.stockMilli, item.unit)}
                        </td>
                        <td className="text-right tabular-nums text-olive-muted">
                          {formatQty(item.minStockMilli, item.unit)}
                        </td>
                        <td className="text-right tabular-nums">
                          {formatINR(item.costValuationPaise)}
                        </td>
                        <td>
                          <StatusBadge
                            status={
                              item.status === 'OUT'
                                ? 'OUT_OF_STOCK'
                                : item.status === 'LOW'
                                  ? 'LOW_STOCK'
                                  : 'IN_STOCK'
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-olive-border bg-olive-pale font-bold text-olive-dark">
                      <td className="px-4 py-3" colSpan={5}>
                        Total Inventory Cost Valuation ({stockReport.items.length} SKUs)
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-olive-primary">
                        {formatINR(
                          stockReport.items.reduce((s, i) => s + i.costValuationPaise, 0),
                        )}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        ) : tab === 'lowStock' && stockReport ? (
          <Card title={`Low Stock Report (${lowStockItems.length} Items)`}>
            {lowStockItems.length === 0 ? (
              <EmptyState
                icon={<BarChart3 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title="No low-stock products right now"
                description="Every active product is above its configured minimum alert threshold."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="ui-table text-[13px]">
                  <thead>
                    <tr>
                      <th>Product Name</th>
                      <th>Code</th>
                      <th className="text-right">Available Qty</th>
                      <th className="text-right">Minimum Stock</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lowStockItems.map((item) => (
                      <tr key={item.productId}>
                        <td className="font-medium text-olive-ink">{item.name}</td>
                        <td className="font-mono text-[12px] text-olive-muted">{item.sku}</td>
                        <td className="text-right font-semibold tabular-nums text-olive-danger">
                          {formatQty(item.stockMilli, item.unit)}
                        </td>
                        <td className="text-right tabular-nums text-olive-muted">
                          {formatQty(item.minStockMilli, item.unit)}
                        </td>
                        <td>
                          <StatusBadge
                            status={item.status === 'OUT' ? 'OUT_OF_STOCK' : 'LOW_STOCK'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ) : tab === 'customerOutstanding' ? (
          <Card title={`Customer Outstanding Report (${customers.length} Pending)`}>
            {customers.length === 0 ? (
              <EmptyState
                icon={<BarChart3 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title="No pending customer balances"
                description="All active customer accounts have zero pending dues."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="ui-table text-[13px]">
                  <thead>
                    <tr>
                      <th>Customer Name</th>
                      <th>Mobile</th>
                      <th className="text-right">Total Billed</th>
                      <th className="text-right">Received</th>
                      <th className="text-right">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <td className="font-medium text-olive-ink">{c.name}</td>
                        <td className="tabular-nums text-olive-muted">{c.phone || '—'}</td>
                        <td className="text-right tabular-nums">{formatINR(c.totalSalesPaise)}</td>
                        <td className="text-right tabular-nums text-olive-success">
                          {formatINR(c.totalPaidPaise)}
                        </td>
                        <td className="text-right font-bold tabular-nums text-olive-warning">
                          {formatINR(c.outstandingPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-olive-border bg-olive-pale font-bold text-olive-dark">
                      <td className="px-4 py-3" colSpan={2}>
                        Total Receivables ({customers.length} customers)
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatINR(totalOutstandingBilled)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-olive-success">
                        {formatINR(totalOutstandingPaid)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-olive-warning">
                        {formatINR(totalOutstandingBal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        ) : tab === 'gst' && gstReport ? (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Outward Tax (Sales GST)
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(gstReport.outwardSupplies.totalTaxPaise)}
                </p>
                <p className="mt-2 text-[12px] tabular-nums text-olive-muted">
                  CGST {formatINR(gstReport.outwardSupplies.cgstPaise)} | SGST{' '}
                  {formatINR(gstReport.outwardSupplies.sgstPaise)} | IGST{' '}
                  {formatINR(gstReport.outwardSupplies.igstPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Inward Tax (Purchase GST)
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-success">
                  {formatINR(gstReport.inwardSupplies.totalTaxPaise)}
                </p>
                <p className="mt-2 text-[12px] tabular-nums text-olive-muted">
                  Taxable Purchases: {formatINR(gstReport.inwardSupplies.taxablePaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Net GST Payable
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-primary">
                  {formatINR(gstReport.netGstLiabilityPaise)}
                </p>
                <p className="mt-2 text-[12px] text-olive-muted">Outward minus Inward credit</p>
              </div>
            </div>

            <Card title="Sales GST Breakdown by Rate">
              <div className="overflow-x-auto">
                <table className="ui-table text-[13px]">
                  <thead>
                    <tr>
                      <th>GST Rate</th>
                      <th className="text-right">Taxable</th>
                      <th className="text-right">CGST</th>
                      <th className="text-right">SGST</th>
                      <th className="text-right">IGST</th>
                      <th className="text-right">Total Tax</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gstReport.rateWiseOutward.map((r) => (
                      <tr key={r.gstBps}>
                        <td className="font-semibold text-olive-ink">{formatGstRate(r.gstBps)}</td>
                        <td className="text-right tabular-nums">{formatINR(r.taxablePaise)}</td>
                        <td className="text-right tabular-nums">{formatINR(r.cgstPaise)}</td>
                        <td className="text-right tabular-nums">{formatINR(r.sgstPaise)}</td>
                        <td className="text-right tabular-nums">{formatINR(r.igstPaise)}</td>
                        <td className="text-right font-semibold tabular-nums text-olive-dark">
                          {formatINR(r.totalTaxPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-olive-border bg-olive-pale font-bold text-olive-dark">
                      <td className="px-4 py-3">Total Outward Tax</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatINR(totalGstRateTaxable)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatINR(totalGstRateCgst)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatINR(totalGstRateSgst)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatINR(totalGstRateIgst)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-olive-primary">
                        {formatINR(totalGstRateTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  );
};
