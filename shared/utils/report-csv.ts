import type {
  CustomerDTO,
  GstReportDTO,
  PurchaseReportDTO,
  SalesReportDTO,
  StockReportDTO,
} from '../types/api';
import { paiseToDecimalString } from './currency';
import { formatGstRate } from './gst';
import { formatDateDDMMYYYY } from './ist-date';
import { formatQty } from './quantity';

export type CsvReportTab =
  | 'dailySales'
  | 'monthlySales'
  | 'purchases'
  | 'currentStock'
  | 'lowStock'
  | 'customerOutstanding'
  | 'gst';

export function formatReportPeriodLabel(
  period: string,
  tab: 'dailySales' | 'monthlySales',
): string {
  if (tab === 'dailySales') {
    return formatDateDDMMYYYY(period);
  }
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(period.trim());
  if (monthMatch) {
    return `${monthMatch[2]}/${monthMatch[1]}`;
  }
  return period;
}

export function buildReportCsvPayload(params: {
  tab: CsvReportTab;
  salesReport?: SalesReportDTO | null;
  purchaseReport?: PurchaseReportDTO | null;
  stockReport?: StockReportDTO | null;
  gstReport?: GstReportDTO | null;
  customers?: CustomerDTO[];
}): { headers: string[]; rows: Array<Array<string | number>> } {
  const { tab, salesReport, purchaseReport, stockReport, gstReport, customers = [] } = params;

  if ((tab === 'dailySales' || tab === 'monthlySales') && salesReport) {
    return {
      headers: [
        'Period',
        'Invoices',
        'Retail (INR)',
        'Wholesale (INR)',
        'Taxable (INR)',
        'GST (INR)',
        'Total (INR)',
      ],
      rows: salesReport.periodBreakdown.map((r) => [
        formatReportPeriodLabel(r.period, tab),
        r.invoiceCount,
        paiseToDecimalString(r.retailTotalPaise),
        paiseToDecimalString(r.wholesaleTotalPaise),
        paiseToDecimalString(r.taxablePaise),
        paiseToDecimalString(r.taxPaise),
        paiseToDecimalString(r.grandTotalPaise),
      ]),
    };
  }

  if (tab === 'purchases' && purchaseReport) {
    return {
      headers: [
        'Purchase #',
        'Date',
        'Taxable (INR)',
        'GST (INR)',
        'Total (INR)',
        'Balance (INR)',
      ],
      rows: purchaseReport.purchases.map((p) => [
        p.purchaseNumber,
        formatDateDDMMYYYY(p.purchaseDate),
        paiseToDecimalString(p.taxablePaise),
        paiseToDecimalString(p.totalTaxPaise),
        paiseToDecimalString(p.grandTotalPaise),
        paiseToDecimalString(p.balancePaise),
      ]),
    };
  }

  if (tab === 'currentStock' && stockReport) {
    return {
      headers: ['Code', 'Product', 'Category', 'Available Qty', 'Unit', 'Min Stock', 'Status'],
      rows: stockReport.items.map((item) => [
        item.sku,
        item.name,
        item.categoryName,
        formatQty(item.stockMilli),
        item.unit,
        formatQty(item.minStockMilli),
        item.status,
      ]),
    };
  }

  if (tab === 'lowStock' && stockReport) {
    const lowStockItems = stockReport.items.filter(
      (i) => i.status === 'LOW' || i.status === 'OUT',
    );
    return {
      headers: ['Code', 'Product', 'Available Qty', 'Unit', 'Min Stock', 'Status'],
      rows: lowStockItems.map((item) => [
        item.sku,
        item.name,
        formatQty(item.stockMilli),
        item.unit,
        formatQty(item.minStockMilli),
        item.status,
      ]),
    };
  }

  if (tab === 'customerOutstanding') {
    return {
      headers: ['Customer', 'Mobile', 'Total Sales (INR)', 'Paid (INR)', 'Outstanding (INR)'],
      rows: customers.map((c) => [
        c.name,
        c.phone,
        paiseToDecimalString(c.totalSalesPaise),
        paiseToDecimalString(c.totalPaidPaise),
        paiseToDecimalString(c.outstandingPaise),
      ]),
    };
  }

  if (tab === 'gst' && gstReport) {
    return {
      headers: [
        'GST Rate',
        'Taxable Value (INR)',
        'CGST (INR)',
        'SGST (INR)',
        'IGST (INR)',
        'Total GST (INR)',
      ],
      rows: gstReport.rateWiseOutward.map((r) => [
        formatGstRate(r.gstBps),
        paiseToDecimalString(r.taxablePaise),
        paiseToDecimalString(r.cgstPaise),
        paiseToDecimalString(r.sgstPaise),
        paiseToDecimalString(r.igstPaise),
        paiseToDecimalString(r.totalTaxPaise),
      ]),
    };
  }

  return { headers: [], rows: [] };
}
