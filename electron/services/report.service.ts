import { dialog } from 'electron';
import fs from 'node:fs';
import {
  GstReportDTO,
  ProfitLossReportDTO,
  PurchaseReportDTO,
  SalesReportDTO,
  StockReportDTO,
} from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import { getDb } from '../database/client';
import { invoiceService } from './invoice.service';
import { productService } from './product.service';
import { purchaseService } from './purchase.service';

function dateRangeBounds(fromDate: string, toDate: string) {
  return {
    gte: new Date(`${fromDate.slice(0, 10)}T00:00:00.000Z`),
    lte: new Date(`${toDate.slice(0, 10)}T23:59:59.999Z`),
  };
}

function formatPeriodKey(iso: string, groupBy: 'DAY' | 'MONTH' | 'YEAR'): string {
  if (groupBy === 'YEAR') return iso.slice(0, 4);
  if (groupBy === 'MONTH') return iso.slice(0, 7);
  return iso.slice(0, 10);
}

function escapeCsvCell(val: string | number): string {
  const s = String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const reportService = {
  async sales(input: {
    fromDate: string;
    toDate: string;
    groupBy: 'DAY' | 'MONTH' | 'YEAR';
  }): Promise<SalesReportDTO> {
    const allInvoices = await invoiceService.list({
      status: 'FINALIZED',
      fromDate: input.fromDate,
      toDate: input.toDate,
    });

    const summary = {
      invoiceCount: allInvoices.length,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      grandTotalPaise: 0,
      paidPaise: 0,
      balancePaise: 0,
    };

    const periodMap = new Map<
      string,
      { period: string; invoiceCount: number; taxablePaise: number; taxPaise: number; grandTotalPaise: number }
    >();
    const productMap = new Map<
      number,
      {
        productId: number;
        productName: string;
        sku: string;
        unit: string;
        qtyMilli: number;
        taxablePaise: number;
        taxPaise: number;
        totalPaise: number;
      }
    >();

    for (const inv of allInvoices) {
      summary.taxablePaise += inv.taxablePaise;
      summary.cgstPaise += inv.cgstPaise;
      summary.sgstPaise += inv.sgstPaise;
      summary.igstPaise += inv.igstPaise;
      summary.totalTaxPaise += inv.totalTaxPaise;
      summary.grandTotalPaise += inv.grandTotalPaise;
      summary.paidPaise += inv.paidPaise;
      summary.balancePaise += inv.balancePaise;

      const pKey = formatPeriodKey(inv.invoiceDate, input.groupBy);
      const periodRow = periodMap.get(pKey) ?? {
        period: pKey,
        invoiceCount: 0,
        taxablePaise: 0,
        taxPaise: 0,
        grandTotalPaise: 0,
      };
      periodRow.invoiceCount += 1;
      periodRow.taxablePaise += inv.taxablePaise;
      periodRow.taxPaise += inv.totalTaxPaise;
      periodRow.grandTotalPaise += inv.grandTotalPaise;
      periodMap.set(pKey, periodRow);

      for (const item of inv.items) {
        const prodRow = productMap.get(item.productId) ?? {
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          unit: item.unit,
          qtyMilli: 0,
          taxablePaise: 0,
          taxPaise: 0,
          totalPaise: 0,
        };
        prodRow.qtyMilli += item.qtyMilli;
        prodRow.taxablePaise += item.taxablePaise;
        prodRow.taxPaise += item.totalTaxPaise;
        prodRow.totalPaise += item.lineTotalPaise;
        productMap.set(item.productId, prodRow);
      }
    }

    return {
      summary,
      periodBreakdown: Array.from(periodMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
      productWise: Array.from(productMap.values()).sort((a, b) => b.totalPaise - a.totalPaise),
      invoices: allInvoices,
    };
  },

  async purchases(input: { fromDate: string; toDate: string }): Promise<PurchaseReportDTO> {
    const purchases = await purchaseService.list({
      status: 'RECEIVED',
      fromDate: input.fromDate,
      toDate: input.toDate,
    });

    const summary = purchases.reduce(
      (acc, p) => {
        acc.purchaseCount += 1;
        acc.taxablePaise += p.taxablePaise;
        acc.cgstPaise += p.cgstPaise;
        acc.sgstPaise += p.sgstPaise;
        acc.igstPaise += p.igstPaise;
        acc.totalTaxPaise += p.totalTaxPaise;
        acc.grandTotalPaise += p.grandTotalPaise;
        acc.paidPaise += p.paidPaise;
        acc.balancePaise += p.balancePaise;
        return acc;
      },
      {
        purchaseCount: 0,
        taxablePaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: 0,
        paidPaise: 0,
        balancePaise: 0,
      },
    );

    return { summary, purchases };
  },

  async stock(): Promise<StockReportDTO> {
    const products = await productService.list({ activeOnly: true });
    let lowStockSkus = 0;
    let outOfStockSkus = 0;
    let totalCostValuationPaise = 0;
    let totalSellingValuationPaise = 0;

    const items = products.map((p) => {
      const status: 'OK' | 'LOW' | 'OUT' =
        p.stockMilli <= 0 ? 'OUT' : p.stockMilli <= p.minStockMilli ? 'LOW' : 'OK';
      if (status === 'OUT') outOfStockSkus++;
      else if (status === 'LOW') lowStockSkus++;

      const costValuationPaise = Math.round((p.stockMilli * p.purchasePricePaise) / 1000);
      const sellingValuationPaise = Math.round((p.stockMilli * p.sellingPricePaise) / 1000);
      totalCostValuationPaise += costValuationPaise;
      totalSellingValuationPaise += sellingValuationPaise;

      return {
        productId: p.id,
        name: p.name,
        sku: p.sku,
        hsnCode: p.hsnCode,
        categoryName: p.categoryName ?? 'Uncategorized',
        unit: p.unit,
        stockMilli: p.stockMilli,
        minStockMilli: p.minStockMilli,
        purchasePricePaise: p.purchasePricePaise,
        sellingPricePaise: p.sellingPricePaise,
        costValuationPaise,
        sellingValuationPaise,
        status,
      };
    });

    return {
      totalSkus: items.length,
      lowStockSkus,
      outOfStockSkus,
      totalCostValuationPaise,
      totalSellingValuationPaise,
      items,
    };
  },

  async gst(input: { fromDate: string; toDate: string }): Promise<GstReportDTO> {
    const [invoices, purchases] = await Promise.all([
      invoiceService.list({ status: 'FINALIZED', fromDate: input.fromDate, toDate: input.toDate }),
      purchaseService.list({ status: 'RECEIVED', fromDate: input.fromDate, toDate: input.toDate }),
    ]);

    const outwardSupplies = {
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      invoiceTotalPaise: 0,
    };
    const rateMap = new Map<
      number,
      { gstBps: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalTaxPaise: number }
    >();
    const hsnMap = new Map<
      string,
      { hsnCode: string; unit: string; qtyMilli: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalTaxPaise: number }
    >();

    for (const inv of invoices) {
      outwardSupplies.taxablePaise += inv.taxablePaise;
      outwardSupplies.cgstPaise += inv.cgstPaise;
      outwardSupplies.sgstPaise += inv.sgstPaise;
      outwardSupplies.igstPaise += inv.igstPaise;
      outwardSupplies.totalTaxPaise += inv.totalTaxPaise;
      outwardSupplies.invoiceTotalPaise += inv.grandTotalPaise;

      for (const item of inv.items) {
        const rateRow = rateMap.get(item.gstBps) ?? {
          gstBps: item.gstBps,
          taxablePaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalTaxPaise: 0,
        };
        rateRow.taxablePaise += item.taxablePaise;
        rateRow.cgstPaise += item.cgstPaise;
        rateRow.sgstPaise += item.sgstPaise;
        rateRow.igstPaise += item.igstPaise;
        rateRow.totalTaxPaise += item.totalTaxPaise;
        rateMap.set(item.gstBps, rateRow);

        const hsnKey = `${item.hsnCode || 'UNSPECIFIED'}|${item.unit}`;
        const hsnRow = hsnMap.get(hsnKey) ?? {
          hsnCode: item.hsnCode || 'UNSPECIFIED',
          unit: item.unit,
          qtyMilli: 0,
          taxablePaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalTaxPaise: 0,
        };
        hsnRow.qtyMilli += item.qtyMilli;
        hsnRow.taxablePaise += item.taxablePaise;
        hsnRow.cgstPaise += item.cgstPaise;
        hsnRow.sgstPaise += item.sgstPaise;
        hsnRow.igstPaise += item.igstPaise;
        hsnRow.totalTaxPaise += item.totalTaxPaise;
        hsnMap.set(hsnKey, hsnRow);
      }
    }

    const inwardSupplies = purchases.reduce(
      (acc, p) => {
        acc.taxablePaise += p.taxablePaise;
        acc.cgstPaise += p.cgstPaise;
        acc.sgstPaise += p.sgstPaise;
        acc.igstPaise += p.igstPaise;
        acc.totalTaxPaise += p.totalTaxPaise;
        acc.purchaseTotalPaise += p.grandTotalPaise;
        return acc;
      },
      {
        taxablePaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
        purchaseTotalPaise: 0,
      },
    );

    return {
      outwardSupplies,
      inwardSupplies,
      netGstLiabilityPaise: outwardSupplies.totalTaxPaise - inwardSupplies.totalTaxPaise,
      rateWiseOutward: Array.from(rateMap.values()).sort((a, b) => a.gstBps - b.gstBps),
      hsnSummary: Array.from(hsnMap.values()).sort((a, b) => a.hsnCode.localeCompare(b.hsnCode)),
    };
  },

  async profitLoss(input: { fromDate: string; toDate: string }): Promise<ProfitLossReportDTO> {
    const db = getDb();
    const bounds = dateRangeBounds(input.fromDate, input.toDate);

    const [invoices, expenses, customerPayments, supplierPayments] = await Promise.all([
      db.salesInvoice.findMany({
        where: { status: 'FINALIZED', invoiceDate: bounds },
        include: { items: true },
      }),
      db.expense.findMany({
        where: { status: 'ACTIVE', expenseDate: bounds },
      }),
      db.payment.aggregate({
        where: { partyType: 'CUSTOMER', status: 'ACTIVE', paymentDate: bounds },
        _sum: { amountPaise: true },
      }),
      db.payment.aggregate({
        where: { partyType: 'SUPPLIER', status: 'ACTIVE', paymentDate: bounds },
        _sum: { amountPaise: true },
      }),
    ]);

    let revenueExclTaxPaise = 0;
    let cogsPaise = 0;

    for (const inv of invoices) {
      revenueExclTaxPaise += toPaiseNumber(inv.taxablePaise);
      for (const item of inv.items) {
        cogsPaise += Math.round((item.qtyMilli * toPaiseNumber(item.costPricePaiseSnapshot)) / 1000);
      }
    }

    const grossProfitPaise = revenueExclTaxPaise - cogsPaise;
    const grossMarginPct =
      revenueExclTaxPaise > 0
        ? Number(((grossProfitPaise / revenueExclTaxPaise) * 100).toFixed(2))
        : 0;

    const expByCat = new Map<string, number>();
    let operatingExpensesPaise = 0;
    for (const exp of expenses) {
      const amt = toPaiseNumber(exp.totalPaise);
      operatingExpensesPaise += amt;
      expByCat.set(exp.category, (expByCat.get(exp.category) ?? 0) + amt);
    }

    const netProfitPaise = grossProfitPaise - operatingExpensesPaise;
    const netMarginPct =
      revenueExclTaxPaise > 0
        ? Number(((netProfitPaise / revenueExclTaxPaise) * 100).toFixed(2))
        : 0;

    return {
      revenueExclTaxPaise,
      cogsPaise,
      grossProfitPaise,
      grossMarginPct,
      operatingExpensesPaise,
      netProfitPaise,
      netMarginPct,
      cashReceivedPaise: toPaiseNumber(customerPayments._sum.amountPaise),
      cashPaidSuppliersPaise: toPaiseNumber(supplierPayments._sum.amountPaise),
      expensesByCategory: Array.from(expByCat.entries())
        .map(([category, totalPaise]) => ({ category, totalPaise }))
        .sort((a, b) => b.totalPaise - a.totalPaise),
    };
  },

  async exportCsv(input: {
    defaultFileName: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  }): Promise<{ filePath: string | null }> {
    const result = await dialog.showSaveDialog({
      title: 'Export Spreadsheet (CSV)',
      defaultPath: input.defaultFileName,
      filters: [{ name: 'CSV Spreadsheet', extensions: ['csv'] }],
    });

    if (result.canceled || !result.filePath) {
      return { filePath: null };
    }

    const lines = [
      input.headers.map(escapeCsvCell).join(','),
      ...input.rows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    // Prepend UTF-8 BOM so Microsoft Excel renders ₹ symbol cleanly
    fs.writeFileSync(result.filePath, '\uFEFF' + lines.join('\r\n'), 'utf8');
    return { filePath: result.filePath };
  },
};
