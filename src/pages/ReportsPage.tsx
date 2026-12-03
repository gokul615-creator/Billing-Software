import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import {
  CustomerDTO,
  GstReportDTO,
  ProfitLossReportDTO,
  PurchaseReportDTO,
  SalesReportDTO,
  StockReportDTO,
  SupplierDTO,
} from '@shared/types/api';
import { formatINR, paiseToDecimalString } from '@shared/utils/currency';
import { formatGstRate } from '@shared/utils/gst';
import { formatQty } from '@shared/utils/quantity';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

type ReportTab = 'sales' | 'purchases' | 'stock' | 'outstanding' | 'gst' | 'pnl';

function defaultMonthRange() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const to = now.toISOString().slice(0, 10);
  return { from, to };
}

export const ReportsPage: React.FC = () => {
  const toast = useToast();
  const initialRange = defaultMonthRange();

  const [tab, setTab] = useState<ReportTab>('sales');
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [groupBy, setGroupBy] = useState<'DAY' | 'MONTH' | 'YEAR'>('DAY');
  const [loading, setLoading] = useState(false);

  const [salesReport, setSalesReport] = useState<SalesReportDTO | null>(null);
  const [purchaseReport, setPurchaseReport] = useState<PurchaseReportDTO | null>(null);
  const [stockReport, setStockReport] = useState<StockReportDTO | null>(null);
  const [gstReport, setGstReport] = useState<GstReportDTO | null>(null);
  const [pnlReport, setPnlReport] = useState<ProfitLossReportDTO | null>(null);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'sales') {
        setSalesReport(await unwrapApi(window.api.reports.sales({ fromDate, toDate, groupBy })));
      } else if (tab === 'purchases') {
        setPurchaseReport(await unwrapApi(window.api.reports.purchases({ fromDate, toDate, groupBy })));
      } else if (tab === 'stock') {
        setStockReport(await unwrapApi(window.api.reports.stock()));
      } else if (tab === 'outstanding') {
        const [c, s] = await Promise.all([
          unwrapApi(window.api.customers.list()),
          unwrapApi(window.api.suppliers.list()),
        ]);
        setCustomers(c.filter((x) => x.outstandingPaise !== 0));
        setSuppliers(s.filter((x) => x.outstandingPaise !== 0));
      } else if (tab === 'gst') {
        setGstReport(await unwrapApi(window.api.reports.gst({ fromDate, toDate, groupBy })));
      } else if (tab === 'pnl') {
        setPnlReport(await unwrapApi(window.api.reports.profitLoss({ fromDate, toDate, groupBy })));
      }
    } catch (err) {
      toast.error('Failed to generate report', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [tab, fromDate, toDate, groupBy, toast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExportCsv = async () => {
    try {
      let defaultFileName = `report-${tab}-${fromDate}-to-${toDate}.csv`;
      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];

      if (tab === 'sales' && salesReport) {
        headers = ['Invoice #', 'Date', 'Customer', 'Taxable (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Grand Total (INR)', 'Paid (INR)', 'Balance (INR)'];
        rows = salesReport.invoices.map((i) => [
          i.invoiceNumber,
          i.invoiceDate.slice(0, 10),
          i.customerName,
          paiseToDecimalString(i.taxablePaise),
          paiseToDecimalString(i.cgstPaise),
          paiseToDecimalString(i.sgstPaise),
          paiseToDecimalString(i.igstPaise),
          paiseToDecimalString(i.grandTotalPaise),
          paiseToDecimalString(i.paidPaise),
          paiseToDecimalString(i.balancePaise),
        ]);
      } else if (tab === 'purchases' && purchaseReport) {
        headers = ['Purchase #', 'Date', 'Supplier', 'Supplier Bill #', 'Taxable (INR)', 'Total Tax (INR)', 'Grand Total (INR)', 'Balance (INR)'];
        rows = purchaseReport.purchases.map((p) => [
          p.purchaseNumber,
          p.purchaseDate.slice(0, 10),
          p.supplierName,
          p.supplierInvoiceNo,
          paiseToDecimalString(p.taxablePaise),
          paiseToDecimalString(p.totalTaxPaise),
          paiseToDecimalString(p.grandTotalPaise),
          paiseToDecimalString(p.balancePaise),
        ]);
      } else if (tab === 'stock' && stockReport) {
        defaultFileName = `stock-valuation-${toDate}.csv`;
        headers = ['SKU', 'Product', 'Category', 'HSN', 'Available Qty', 'Unit', 'Purchase Price', 'Selling Price', 'Cost Valuation (INR)', 'Status'];
        rows = stockReport.items.map((item) => [
          item.sku,
          item.name,
          item.categoryName,
          item.hsnCode,
          formatQty(item.stockMilli),
          item.unit,
          paiseToDecimalString(item.purchasePricePaise),
          paiseToDecimalString(item.sellingPricePaise),
          paiseToDecimalString(item.costValuationPaise),
          item.status,
        ]);
      } else if (tab === 'outstanding') {
        defaultFileName = `party-outstanding-${toDate}.csv`;
        headers = ['Party Type', 'Party Name', 'Phone', 'GSTIN', 'Total Billed/Purchased', 'Total Paid', 'Net Outstanding (INR)'];
        rows = [
          ...customers.map((c) => [
            'Customer Receivable',
            c.name,
            c.phone,
            c.gstin,
            paiseToDecimalString(c.totalSalesPaise),
            paiseToDecimalString(c.totalPaidPaise),
            paiseToDecimalString(c.outstandingPaise),
          ]),
          ...suppliers.map((s) => [
            'Supplier Payable',
            s.name,
            s.phone,
            s.gstin,
            paiseToDecimalString(s.totalPurchasesPaise),
            paiseToDecimalString(s.totalPaidPaise),
            paiseToDecimalString(s.outstandingPaise),
          ]),
        ];
      } else if (tab === 'gst' && gstReport) {
        headers = ['HSN Code', 'Unit', 'Qty', 'Taxable Value (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total Tax (INR)'];
        rows = gstReport.hsnSummary.map((h) => [
          h.hsnCode,
          h.unit,
          formatQty(h.qtyMilli),
          paiseToDecimalString(h.taxablePaise),
          paiseToDecimalString(h.cgstPaise),
          paiseToDecimalString(h.sgstPaise),
          paiseToDecimalString(h.igstPaise),
          paiseToDecimalString(h.totalTaxPaise),
        ]);
      } else if (tab === 'pnl' && pnlReport) {
        headers = ['Metric', 'Amount (INR)'];
        rows = [
          ['Sales Revenue (Excl. Tax)', paiseToDecimalString(pnlReport.revenueExclTaxPaise)],
          ['Cost of Goods Sold (COGS)', paiseToDecimalString(pnlReport.cogsPaise)],
          ['Gross Profit', paiseToDecimalString(pnlReport.grossProfitPaise)],
          ['Operating Expenses', paiseToDecimalString(pnlReport.operatingExpensesPaise)],
          ['Net Profit', paiseToDecimalString(pnlReport.netProfitPaise)],
          ['Cash Collected from Customers', paiseToDecimalString(pnlReport.cashReceivedPaise)],
          ['Cash Paid to Suppliers', paiseToDecimalString(pnlReport.cashPaidSuppliersPaise)],
        ];
      }

      if (headers.length === 0) return;
      const res = await unwrapApi(
        window.api.reports.exportCsv({ defaultFileName, headers, rows }),
      );
      if (res.filePath) {
        toast.success('CSV Exported', `Saved to ${res.filePath}`);
      }
    } catch (err) {
      toast.error('CSV export failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleExportPdf = async () => {
    try {
      const titleMap: Record<ReportTab, string> = {
        sales: 'Sales & Product Performance Report',
        purchases: 'Purchase Register Report',
        stock: 'Inventory & Stock Valuation Report',
        outstanding: 'Customer & Supplier Outstanding Report',
        gst: 'GST Summary & HSN Report',
        pnl: 'Profit & Loss Statement',
      };

      const bodyHtml = document.getElementById('report-printable-area')?.innerHTML ?? '';
      const html = `<!doctype html><html><head><meta charset="UTF-8"/><style>
        body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11px; color: #0f172a; padding: 14px; }
        h1 { font-size: 16px; margin: 0 0 4px 0; }
        p.sub { color: #64748b; margin: 0 0 14px 0; font-size: 10px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th, td { border: 1px solid #cbd5e1; padding: 5px 7px; font-size: 10px; text-align: left; }
        th { background: #f1f5f9; }
        .text-right { text-align: right; }
        .grid { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
        .grid > div { border: 1px solid #cbd5e1; padding: 8px 12px; border-radius: 4px; min-width: 140px; }
      </style></head><body>
      <h1>${titleMap[tab]}</h1>
      <p class="sub">Period: ${fromDate} to ${toDate}</p>
      ${bodyHtml}
      </body></html>`;

      const res = await unwrapApi(
        window.api.reports.exportPdf({
          defaultFileName: `${tab}-report-${toDate}.pdf`,
          title: `Export ${titleMap[tab]}`,
          html,
        }),
      );
      if (res.filePath) {
        toast.success('PDF Exported', `Saved to ${res.filePath}`);
      }
    } catch (err) {
      toast.error('PDF export failed', err instanceof Error ? err.message : undefined);
    }
  };

  const TABS: Array<{ key: ReportTab; label: string }> = [
    { key: 'sales', label: 'Sales & Product Report' },
    { key: 'purchases', label: 'Purchase Report' },
    { key: 'stock', label: 'Stock Valuation' },
    { key: 'outstanding', label: 'Outstanding Balances' },
    { key: 'gst', label: 'GST & HSN Summary' },
    { key: 'pnl', label: 'Profit & Loss' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Business Reports & GST Analytics</h2>
          <p className="text-xs text-slate-500">
            Analyze trading performance, tax summaries, stock valuation, and export CSV/PDF statements.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={handleExportCsv}>
            Export CSV
          </Button>
          <Button variant="outline" size="sm" icon={<FileDown className="h-4 w-4" />} onClick={handleExportPdf}>
            Export PDF
          </Button>
        </div>
      </div>

      {/* Tabs + Date Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-2">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.key
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== 'stock' && tab !== 'outstanding' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            />
            {tab === 'sales' && (
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as 'DAY' | 'MONTH' | 'YEAR')}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="DAY">Daily</option>
                <option value="MONTH">Monthly</option>
                <option value="YEAR">Annual</option>
              </select>
            )}
          </div>
        )}
      </div>

      <div id="report-printable-area" className="space-y-5">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Generating report...</div>
        ) : tab === 'sales' && salesReport ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Invoices</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{salesReport.summary.invoiceCount}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Taxable Sales</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(salesReport.summary.taxablePaise)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Total GST</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(salesReport.summary.totalTaxPaise)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Gross Billed</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-brand-700">
                  {formatINR(salesReport.summary.grandTotalPaise)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card title={`Sales Breakdown (${groupBy})`}>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Period</th>
                      <th className="px-4 py-2.5 text-right">Invoices</th>
                      <th className="px-4 py-2.5 text-right">Taxable</th>
                      <th className="px-4 py-2.5 text-right">GST</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesReport.periodBreakdown.map((r) => (
                      <tr key={r.period}>
                        <td className="px-4 py-2 font-mono">{r.period}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{r.invoiceCount}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(r.taxablePaise)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(r.taxPaise)}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums">
                          {formatINR(r.grandTotalPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>

              <Card title="Product-Wise Sales Performance">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-4 py-2.5 text-right">Qty Sold</th>
                      <th className="px-4 py-2.5 text-right">Taxable</th>
                      <th className="px-4 py-2.5 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesReport.productWise.map((p) => (
                      <tr key={p.productId}>
                        <td className="px-4 py-2 font-medium">{p.productName}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatQty(p.qtyMilli, p.unit)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(p.taxablePaise)}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums">
                          {formatINR(p.totalPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          </>
        ) : tab === 'purchases' && purchaseReport ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Purchase Bills</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{purchaseReport.summary.purchaseCount}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Taxable Purchases</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(purchaseReport.summary.taxablePaise)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Input GST</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(purchaseReport.summary.totalTaxPaise)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Total Purchased</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{formatINR(purchaseReport.summary.grandTotalPaise)}</p>
              </div>
            </div>
            <Card title="Received Purchases Register">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Purchase #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Supplier</th>
                    <th className="px-4 py-2.5 text-right">Taxable</th>
                    <th className="px-4 py-2.5 text-right">GST</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchaseReport.purchases.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2 font-mono">{p.purchaseNumber}</td>
                      <td className="px-4 py-2">{p.purchaseDate.slice(0, 10)}</td>
                      <td className="px-4 py-2 font-medium">{p.supplierName}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(p.taxablePaise)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(p.totalTaxPaise)}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatINR(p.grandTotalPaise)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-rose-700">{formatINR(p.balancePaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        ) : tab === 'stock' && stockReport ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Active SKUs</p>
                <p className="mt-1 text-xl font-bold tabular-nums">{stockReport.totalSkus}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Low / Out SKUs</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-amber-600">
                  {stockReport.lowStockSkus} / {stockReport.outOfStockSkus}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Stock Value (At Cost)</p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {formatINR(stockReport.totalCostValuationPaise)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Potential Sale Value</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">
                  {formatINR(stockReport.totalSellingValuationPaise)}
                </p>
              </div>
            </div>
            <Card title="Inventory Valuation Detail">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">SKU / Product</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5 text-right">Available</th>
                    <th className="px-4 py-2.5 text-right">Cost Rate</th>
                    <th className="px-4 py-2.5 text-right">Cost Value</th>
                    <th className="px-4 py-2.5 text-right">Sale Value</th>
                    <th className="px-4 py-2.5">Health</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockReport.items.map((item) => (
                    <tr key={item.productId}>
                      <td className="px-4 py-2">
                        <span className="font-medium">{item.name}</span>
                        <span className="ml-1.5 font-mono text-slate-400">{item.sku}</span>
                      </td>
                      <td className="px-4 py-2">{item.categoryName}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">
                        {formatQty(item.stockMilli, item.unit)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(item.purchasePricePaise)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(item.costValuationPaise)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(item.sellingValuationPaise)}</td>
                      <td className="px-4 py-2">
                        <Badge tone={item.status === 'OUT' ? 'red' : item.status === 'LOW' ? 'amber' : 'green'}>
                          {item.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        ) : tab === 'outstanding' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card title="Customer Receivables (Outstanding)">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5 text-right">Billed</th>
                    <th className="px-4 py-2.5 text-right">Received</th>
                    <th className="px-4 py-2.5 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2 font-medium">{c.name}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(c.totalSalesPaise)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(c.totalPaidPaise)}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-amber-700">
                        {formatINR(c.outstandingPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card title="Supplier Payables (Outstanding)">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Supplier</th>
                    <th className="px-4 py-2.5 text-right">Purchased</th>
                    <th className="px-4 py-2.5 text-right">Paid</th>
                    <th className="px-4 py-2.5 text-right">Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2 font-medium">{s.name}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(s.totalPurchasesPaise)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatINR(s.totalPaidPaise)}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-rose-700">
                        {formatINR(s.outstandingPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        ) : tab === 'gst' && gstReport ? (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Outward Tax (Sales GST)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                  {formatINR(gstReport.outwardSupplies.totalTaxPaise)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  CGST {formatINR(gstReport.outwardSupplies.cgstPaise)} | SGST {formatINR(gstReport.outwardSupplies.sgstPaise)} | IGST {formatINR(gstReport.outwardSupplies.igstPaise)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Inward Tax (Purchase ITC)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">
                  {formatINR(gstReport.inwardSupplies.totalTaxPaise)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Taxable Purchases: {formatINR(gstReport.inwardSupplies.taxablePaise)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Net GST Liability (Outward - Inward)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-brand-700">
                  {formatINR(gstReport.netGstLiabilityPaise)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card title="Outward Supplies by GST Slab">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Rate</th>
                      <th className="px-4 py-2.5 text-right">Taxable</th>
                      <th className="px-4 py-2.5 text-right">CGST</th>
                      <th className="px-4 py-2.5 text-right">SGST</th>
                      <th className="px-4 py-2.5 text-right">IGST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gstReport.rateWiseOutward.map((r) => (
                      <tr key={r.gstBps}>
                        <td className="px-4 py-2 font-semibold">{formatGstRate(r.gstBps)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(r.taxablePaise)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(r.cgstPaise)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(r.sgstPaise)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(r.igstPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>

              <Card title="HSN-Wise Outward Summary">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">HSN</th>
                      <th className="px-4 py-2.5 text-right">Qty</th>
                      <th className="px-4 py-2.5 text-right">Taxable</th>
                      <th className="px-4 py-2.5 text-right">Total GST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gstReport.hsnSummary.map((h, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2 font-mono">{h.hsnCode}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatQty(h.qtyMilli, h.unit)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{formatINR(h.taxablePaise)}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatINR(h.totalTaxPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          </>
        ) : tab === 'pnl' && pnlReport ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card title="Profit & Loss Statement (Accrual)">
              <div className="divide-y divide-slate-100 p-5 text-sm">
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-600">Sales Revenue (Excl. GST)</span>
                  <span className="font-semibold tabular-nums">{formatINR(pnlReport.revenueExclTaxPaise)}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-600">Less: Cost of Goods Sold (COGS)</span>
                  <span className="tabular-nums text-rose-700">-{formatINR(pnlReport.cogsPaise)}</span>
                </div>
                <div className="flex justify-between py-2.5 font-semibold">
                  <span>Gross Profit ({pnlReport.grossMarginPct}%)</span>
                  <span className="tabular-nums">{formatINR(pnlReport.grossProfitPaise)}</span>
                </div>
                <div className="flex justify-between py-2.5">
                  <span className="text-slate-600">Less: Operating Expenses</span>
                  <span className="tabular-nums text-rose-700">
                    -{formatINR(pnlReport.operatingExpensesPaise)}
                  </span>
                </div>
                <div className="flex justify-between pt-3 text-base font-bold">
                  <span>Net Profit ({pnlReport.netMarginPct}%)</span>
                  <span
                    className={`tabular-nums ${
                      pnlReport.netProfitPaise >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {formatINR(pnlReport.netProfitPaise)}
                  </span>
                </div>
              </div>
            </Card>

            <Card title="Operating Expenses Breakdown & Cashflow">
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs">
                  <div>
                    <p className="text-slate-500">Cash Received (Customers)</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-emerald-700">
                      {formatINR(pnlReport.cashReceivedPaise)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Cash Paid (Suppliers)</p>
                    <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                      {formatINR(pnlReport.cashPaidSuppliersPaise)}
                    </p>
                  </div>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2">Expense Category</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pnlReport.expensesByCategory.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="py-4 text-center text-slate-400">
                          No operating expenses in this period
                        </td>
                      </tr>
                    ) : (
                      pnlReport.expensesByCategory.map((e) => (
                        <tr key={e.category}>
                          <td className="py-2 font-medium">{e.category}</td>
                          <td className="py-2 text-right tabular-nums">{formatINR(e.totalPaise)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ) : null}
      </div>
    </div>
  );
};
