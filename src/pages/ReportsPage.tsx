import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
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
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useToast } from '../hooks/useToast';
import { formatLocalDateInput, unwrapApi } from '../lib/api';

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

export const ReportsPage: React.FC = () => {
  const toast = useToast();
  const initialRange = defaultMonthRange();

  const [tab, setTab] = useState<ReportTab>('dailySales');
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [loading, setLoading] = useState(false);

  const [salesReport, setSalesReport] = useState<SalesReportDTO | null>(null);
  const [purchaseReport, setPurchaseReport] = useState<PurchaseReportDTO | null>(null);
  const [stockReport, setStockReport] = useState<StockReportDTO | null>(null);
  const [gstReport, setGstReport] = useState<GstReportDTO | null>(null);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);

  const loadReport = useCallback(async () => {
    setLoading(true);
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
      toast.error('Failed to generate report', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [tab, fromDate, toDate, toast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const lowStockItems = stockReport
    ? stockReport.items.filter((i) => i.status === 'LOW' || i.status === 'OUT')
    : [];

  const handleExportCsv = async () => {
    try {
      let defaultFileName = `garuda-packs-${tab}-${toDate}.csv`;
      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];

      if ((tab === 'dailySales' || tab === 'monthlySales') && salesReport) {
        headers = ['Period', 'Invoices', 'Taxable (INR)', 'GST (INR)', 'Total (INR)'];
        rows = salesReport.periodBreakdown.map((r) => [
          r.period,
          r.invoiceCount,
          paiseToDecimalString(r.taxablePaise),
          paiseToDecimalString(r.taxPaise),
          paiseToDecimalString(r.grandTotalPaise),
        ]);
      } else if (tab === 'purchases' && purchaseReport) {
        headers = ['Purchase #', 'Date', 'Taxable (INR)', 'GST (INR)', 'Total (INR)', 'Balance (INR)'];
        rows = purchaseReport.purchases.map((p) => [
          p.purchaseNumber,
          p.purchaseDate.slice(0, 10),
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
        headers = ['GST Rate', 'Taxable Value (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total GST (INR)'];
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
        p.sub { color: #73796D; margin: 0 0 14px 0; font-size: 10px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th, td { border: 1px solid #E4E8DC; padding: 5px 7px; font-size: 10px; text-align: left; }
        th { background: #F3F6EC; color: #34452A; }
        .text-right { text-align: right; }
        .grid { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
        .grid > div { border: 1px solid #E4E8DC; padding: 8px 12px; border-radius: 6px; min-width: 140px; background: #F8F9F4; }
      </style></head><body>
      <h1>GARUDA PACKS — ${titleMap[tab]}</h1>
      <p class="sub">Period: ${fromDate} to ${toDate}</p>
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
    { key: 'dailySales', label: 'Daily Sales' },
    { key: 'monthlySales', label: 'Monthly Sales' },
    { key: 'purchases', label: 'Purchase Report' },
    { key: 'currentStock', label: 'Current Stock' },
    { key: 'lowStock', label: 'Low Stock' },
    { key: 'customerOutstanding', label: 'Customer Outstanding' },
    { key: 'gst', label: 'Basic GST Summary' },
  ];

  const showDateFilter =
    tab === 'dailySales' || tab === 'monthlySales' || tab === 'purchases' || tab === 'gst';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-olive-dark">Reports</h2>
          <p className="text-xs text-olive-muted">
            Essential sales, purchase, stock, outstanding, and GST reports with CSV &amp; PDF export.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            icon={<FileSpreadsheet className="h-4 w-4" />}
            onClick={handleExportCsv}
          >
            Export CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            icon={<FileDown className="h-4 w-4" />}
            onClick={handleExportPdf}
          >
            Export PDF
          </Button>
        </div>
      </div>

      {/* Report Selector + Date Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-olive-border pb-3">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.key
                  ? 'bg-olive-primary text-white shadow-sm'
                  : 'border border-olive-border bg-white text-olive-muted hover:bg-olive-pale hover:text-olive-dark'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {showDateFilter && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 rounded-[8px] border border-olive-border bg-white px-2.5 text-xs"
            />
            <span className="text-xs text-olive-muted">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 rounded-[8px] border border-olive-border bg-white px-2.5 text-xs"
            />
          </div>
        )}
      </div>

      <div id="report-printable-area" className="space-y-5">
        {loading ? (
          <div className="py-12 text-center text-sm text-olive-muted">Loading report...</div>
        ) : (tab === 'dailySales' || tab === 'monthlySales') && salesReport ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Invoices</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-dark">
                  {salesReport.summary.invoiceCount}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Taxable Sales</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-dark">
                  {formatINR(salesReport.summary.taxablePaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Total GST</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-dark">
                  {formatINR(salesReport.summary.totalTaxPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Total Sales</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-primary">
                  {formatINR(salesReport.summary.grandTotalPaise)}
                </p>
              </div>
            </div>

            <Card
              title={tab === 'dailySales' ? 'Daily Sales Summary' : 'Monthly Sales Summary'}
            >
              <table className="w-full text-left text-xs">
                <thead className="border-b border-olive-border bg-olive-pale/70 text-olive-muted">
                  <tr>
                    <th className="px-4 py-2.5">Period</th>
                    <th className="px-4 py-2.5 text-right">Invoices</th>
                    <th className="px-4 py-2.5 text-right">Taxable</th>
                    <th className="px-4 py-2.5 text-right">GST</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-border/60">
                  {salesReport.periodBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-olive-muted">
                        No sales in selected date range.
                      </td>
                    </tr>
                  ) : (
                    salesReport.periodBreakdown.map((r) => (
                      <tr key={r.period}>
                        <td className="px-4 py-2 font-mono text-olive-dark">{r.period}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{r.invoiceCount}</td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {formatINR(r.taxablePaise)}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {formatINR(r.taxPaise)}
                        </td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums text-olive-dark">
                          {formatINR(r.grandTotalPaise)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </Card>
          </>
        ) : tab === 'purchases' && purchaseReport ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Purchase Bills</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-dark">
                  {purchaseReport.summary.purchaseCount}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Taxable Purchases</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-dark">
                  {formatINR(purchaseReport.summary.taxablePaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Input GST</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-dark">
                  {formatINR(purchaseReport.summary.totalTaxPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Total Purchased</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-primary">
                  {formatINR(purchaseReport.summary.grandTotalPaise)}
                </p>
              </div>
            </div>
            <Card title="Purchase Report">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-olive-border bg-olive-pale/70 text-olive-muted">
                  <tr>
                    <th className="px-4 py-2.5">Purchase #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5 text-right">Taxable</th>
                    <th className="px-4 py-2.5 text-right">GST</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-border/60">
                  {purchaseReport.purchases.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2 font-mono">{p.purchaseNumber}</td>
                      <td className="px-4 py-2">{p.purchaseDate.slice(0, 10)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatINR(p.taxablePaise)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatINR(p.totalTaxPaise)}
                      </td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">
                        {formatINR(p.grandTotalPaise)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-olive-error">
                        {formatINR(p.balancePaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        ) : tab === 'currentStock' && stockReport ? (
          <Card title={`Current Stock Report (${stockReport.totalSkus} Products)`}>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-olive-muted">
                <tr>
                  <th className="px-4 py-2.5">Product</th>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Available Qty</th>
                  <th className="px-4 py-2.5 text-right">Min Stock</th>
                  <th className="px-4 py-2.5 text-right">Stock Value (Cost)</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {stockReport.items.map((item) => (
                  <tr key={item.productId}>
                    <td className="px-4 py-2 font-medium text-olive-ink">{item.name}</td>
                    <td className="px-4 py-2 font-mono text-olive-muted">{item.sku}</td>
                    <td className="px-4 py-2 text-olive-muted">{item.categoryName}</td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">
                      {formatQty(item.stockMilli, item.unit)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-olive-muted">
                      {formatQty(item.minStockMilli, item.unit)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatINR(item.costValuationPaise)}
                    </td>
                    <td className="px-4 py-2">
                      <Badge
                        tone={
                          item.status === 'OUT'
                            ? 'red'
                            : item.status === 'LOW'
                              ? 'amber'
                              : 'green'
                        }
                      >
                        {item.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : tab === 'lowStock' && stockReport ? (
          <Card title={`Low Stock Report (${lowStockItems.length} Items)`}>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-olive-muted">
                <tr>
                  <th className="px-4 py-2.5">Product Name</th>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5 text-right">Available Qty</th>
                  <th className="px-4 py-2.5 text-right">Minimum Stock</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {lowStockItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-olive-muted">
                      No low-stock products right now.
                    </td>
                  </tr>
                ) : (
                  lowStockItems.map((item) => (
                    <tr key={item.productId}>
                      <td className="px-4 py-2 font-medium text-olive-ink">{item.name}</td>
                      <td className="px-4 py-2 font-mono text-olive-muted">{item.sku}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-olive-error">
                        {formatQty(item.stockMilli, item.unit)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-olive-muted">
                        {formatQty(item.minStockMilli, item.unit)}
                      </td>
                      <td className="px-4 py-2">
                        <Badge tone={item.status === 'OUT' ? 'red' : 'amber'}>
                          {item.status === 'OUT' ? 'Out of Stock' : 'Low Stock'}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        ) : tab === 'customerOutstanding' ? (
          <Card title="Customer Outstanding Report">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-olive-muted">
                <tr>
                  <th className="px-4 py-2.5">Customer Name</th>
                  <th className="px-4 py-2.5">Mobile</th>
                  <th className="px-4 py-2.5 text-right">Total Billed</th>
                  <th className="px-4 py-2.5 text-right">Received</th>
                  <th className="px-4 py-2.5 text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {customers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-olive-muted">
                      No pending customer balances.
                    </td>
                  </tr>
                ) : (
                  customers.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2 font-medium text-olive-ink">{c.name}</td>
                      <td className="px-4 py-2 text-olive-muted">{c.phone || '—'}</td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatINR(c.totalSalesPaise)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-olive-success">
                        {formatINR(c.totalPaidPaise)}
                      </td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-olive-warning">
                        {formatINR(c.outstandingPaise)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        ) : tab === 'gst' && gstReport ? (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Outward Tax (Sales GST)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-dark">
                  {formatINR(gstReport.outwardSupplies.totalTaxPaise)}
                </p>
                <p className="mt-1 text-[11px] text-olive-muted">
                  CGST {formatINR(gstReport.outwardSupplies.cgstPaise)} | SGST{' '}
                  {formatINR(gstReport.outwardSupplies.sgstPaise)} | IGST{' '}
                  {formatINR(gstReport.outwardSupplies.igstPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Inward Tax (Purchase GST)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-success">
                  {formatINR(gstReport.inwardSupplies.totalTaxPaise)}
                </p>
                <p className="mt-1 text-[11px] text-olive-muted">
                  Taxable Purchases: {formatINR(gstReport.inwardSupplies.taxablePaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-white p-4">
                <p className="text-xs text-olive-muted">Net GST Payable</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-olive-primary">
                  {formatINR(gstReport.netGstLiabilityPaise)}
                </p>
              </div>
            </div>

            <Card title="Sales GST Breakdown by Rate">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-olive-border bg-olive-pale/70 text-olive-muted">
                  <tr>
                    <th className="px-4 py-2.5">GST Rate</th>
                    <th className="px-4 py-2.5 text-right">Taxable</th>
                    <th className="px-4 py-2.5 text-right">CGST</th>
                    <th className="px-4 py-2.5 text-right">SGST</th>
                    <th className="px-4 py-2.5 text-right">IGST</th>
                    <th className="px-4 py-2.5 text-right">Total Tax</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-border/60">
                  {gstReport.rateWiseOutward.map((r) => (
                    <tr key={r.gstBps}>
                      <td className="px-4 py-2 font-semibold">{formatGstRate(r.gstBps)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatINR(r.taxablePaise)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatINR(r.cgstPaise)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatINR(r.sgstPaise)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {formatINR(r.igstPaise)}
                      </td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">
                        {formatINR(r.totalTaxPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  );
};
