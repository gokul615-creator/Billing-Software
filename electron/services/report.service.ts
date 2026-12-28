import fs from 'node:fs';
import {
  GstReportDTO,
  ProfitLossCategorySliceDTO,
  ProfitLossMonthlyPointDTO,
  ProfitLossProductRowDTO,
  ProfitLossReportDTO,
  ProfitLossSummaryDTO,
  PurchaseReportDTO,
  SalesPriceSplitSummaryDTO,
  SalesReportDTO,
  StockReportDTO,
} from '../../shared/types/api';
import { buildCsvContent } from '../../shared/utils/csv';
import { formatIstPeriodKey } from '../../shared/utils/ist-date';
import { getDb } from '../database/client';
import { invoiceService } from './invoice.service';
import { productService } from './product.service';
import { purchaseService } from './purchase.service';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLabel(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return ym;
  const idx = Number(match[2]) - 1;
  return `${MONTH_NAMES[idx] ?? match[2]} ${match[1]}`;
}

function computeLineCostPaise(costPerUnitPaise: number, qtyMilli: number): number {
  if (costPerUnitPaise <= 0 || qtyMilli <= 0) return 0;
  return Number((BigInt(costPerUnitPaise) * BigInt(qtyMilli) + 500n) / 1000n);
}

function computeMarginBps(profitPaise: number, revenuePaise: number): number {
  if (revenuePaise <= 0) return 0;
  return Math.round((profitPaise * 10000) / revenuePaise);
}

function formatPeriodKey(iso: string, groupBy: 'DAY' | 'MONTH' | 'YEAR'): string {
  return formatIstPeriodKey(iso, groupBy);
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

    const emptySplit = (): SalesPriceSplitSummaryDTO => ({
      invoiceCount: 0,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      grandTotalPaise: 0,
      paidPaise: 0,
      balancePaise: 0,
    });

    const summary = emptySplit();
    const retailSplit = emptySplit();
    const wholesaleSplit = emptySplit();

    const periodMap = new Map<
      string,
      {
        period: string;
        invoiceCount: number;
        retailCount: number;
        wholesaleCount: number;
        retailTotalPaise: number;
        wholesaleTotalPaise: number;
        taxablePaise: number;
        taxPaise: number;
        grandTotalPaise: number;
      }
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
      summary.invoiceCount += 1;
      summary.taxablePaise += inv.taxablePaise;
      summary.cgstPaise += inv.cgstPaise;
      summary.sgstPaise += inv.sgstPaise;
      summary.igstPaise += inv.igstPaise;
      summary.totalTaxPaise += inv.totalTaxPaise;
      summary.grandTotalPaise += inv.grandTotalPaise;
      summary.paidPaise += inv.paidPaise;
      summary.balancePaise += inv.balancePaise;

      const splitBucket = inv.priceType === 'RETAIL' ? retailSplit : wholesaleSplit;
      splitBucket.invoiceCount += 1;
      splitBucket.taxablePaise += inv.taxablePaise;
      splitBucket.cgstPaise += inv.cgstPaise;
      splitBucket.sgstPaise += inv.sgstPaise;
      splitBucket.igstPaise += inv.igstPaise;
      splitBucket.totalTaxPaise += inv.totalTaxPaise;
      splitBucket.grandTotalPaise += inv.grandTotalPaise;
      splitBucket.paidPaise += inv.paidPaise;
      splitBucket.balancePaise += inv.balancePaise;

      const pKey = formatPeriodKey(inv.invoiceDate, input.groupBy);
      const periodRow = periodMap.get(pKey) ?? {
        period: pKey,
        invoiceCount: 0,
        retailCount: 0,
        wholesaleCount: 0,
        retailTotalPaise: 0,
        wholesaleTotalPaise: 0,
        taxablePaise: 0,
        taxPaise: 0,
        grandTotalPaise: 0,
      };
      periodRow.invoiceCount += 1;
      if (inv.priceType === 'RETAIL') {
        periodRow.retailCount += 1;
        periodRow.retailTotalPaise += inv.grandTotalPaise;
      } else {
        periodRow.wholesaleCount += 1;
        periodRow.wholesaleTotalPaise += inv.grandTotalPaise;
      }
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
      priceTypeSplit: {
        retail: retailSplit,
        wholesale: wholesaleSplit,
      },
      periodBreakdown: Array.from(periodMap.values()).sort((a, b) => a.period.localeCompare(b.period)),
      productWise: Array.from(productMap.values()).sort((a, b) => b.totalPaise - a.totalPaise),
      invoices: allInvoices,
    };
  },

  async purchases(
    input: { fromDate: string; toDate: string },
    options?: { redactSupplier?: boolean },
  ): Promise<PurchaseReportDTO> {
    const purchases = await purchaseService.list(
      {
        status: 'RECEIVED',
        fromDate: input.fromDate,
        toDate: input.toDate,
      },
      { redactSupplier: options?.redactSupplier ?? true },
    );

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

  async profitLoss(input?: { month?: string }): Promise<ProfitLossReportDTO> {
    const selectedMonth =
      input?.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(input.month.trim())
        ? input.month.trim()
        : formatPeriodKey(new Date().toISOString(), 'MONTH');

    const [allInvoices, productMetaRows] = await Promise.all([
      invoiceService.list({ status: 'FINALIZED' }),
      getDb().product.findMany({
        select: { id: true, category: { select: { name: true } } },
      }),
    ]);

    const categoryByProductId = new Map<number, string>();
    for (const p of productMetaRows) {
      categoryByProductId.set(p.id, p.category?.name || 'Uncategorized');
    }

    const emptySummary = (): ProfitLossSummaryDTO => ({
      invoiceCount: 0,
      soldQtyCount: 0,
      revenueExclGstPaise: 0,
      gstCollectedPaise: 0,
      grossInvoiceTotalPaise: 0,
      purchaseCostPaise: 0,
      netProfitPaise: 0,
      marginBps: 0,
      profitableProductCount: 0,
      lossProductCount: 0,
      missingCostLineCount: 0,
    });

    const monthSummary = emptySummary();
    const lifetimeSummary = emptySummary();

    const monthlyMap = new Map<
      string,
      {
        month: string;
        invoiceCount: number;
        revenueExclGstPaise: number;
        purchaseCostPaise: number;
      }
    >();

    const productMap = new Map<
      number,
      {
        productId: number;
        productName: string;
        sku: string;
        categoryName: string;
        unit: string;
        monthQtyMilli: number;
        monthRevenueExclGstPaise: number;
        monthPurchaseCostPaise: number;
        lifetimeQtyMilli: number;
        lifetimeRevenueExclGstPaise: number;
        lifetimePurchaseCostPaise: number;
        hasMissingCost: boolean;
      }
    >();

    const categoryMap = new Map<
      string,
      {
        categoryName: string;
        monthRevenueExclGstPaise: number;
        monthPurchaseCostPaise: number;
        lifetimeRevenueExclGstPaise: number;
        lifetimePurchaseCostPaise: number;
      }
    >();

    const monthSet = new Set<string>([selectedMonth]);

    for (const inv of allInvoices) {
      const invMonth = formatPeriodKey(inv.invoiceDate, 'MONTH');
      monthSet.add(invMonth);
      const isSelectedMonth = invMonth === selectedMonth;

      lifetimeSummary.invoiceCount += 1;
      lifetimeSummary.grossInvoiceTotalPaise += inv.grandTotalPaise;
      if (isSelectedMonth) {
        monthSummary.invoiceCount += 1;
        monthSummary.grossInvoiceTotalPaise += inv.grandTotalPaise;
      }

      const mBucket = monthlyMap.get(invMonth) ?? {
        month: invMonth,
        invoiceCount: 0,
        revenueExclGstPaise: 0,
        purchaseCostPaise: 0,
      };
      mBucket.invoiceCount += 1;

      for (const item of inv.items) {
        const lineRev = item.taxablePaise;
        const lineGst = item.totalTaxPaise;
        const lineCost = computeLineCostPaise(item.costPricePaiseSnapshot, item.qtyMilli);
        const missingCost = item.costPricePaiseSnapshot <= 0 && item.qtyMilli > 0;
        const catName = categoryByProductId.get(item.productId) || 'Uncategorized';

        lifetimeSummary.soldQtyCount += item.qtyMilli;
        lifetimeSummary.revenueExclGstPaise += lineRev;
        lifetimeSummary.gstCollectedPaise += lineGst;
        lifetimeSummary.purchaseCostPaise += lineCost;
        if (missingCost) lifetimeSummary.missingCostLineCount += 1;

        if (isSelectedMonth) {
          monthSummary.soldQtyCount += item.qtyMilli;
          monthSummary.revenueExclGstPaise += lineRev;
          monthSummary.gstCollectedPaise += lineGst;
          monthSummary.purchaseCostPaise += lineCost;
          if (missingCost) monthSummary.missingCostLineCount += 1;
        }

        mBucket.revenueExclGstPaise += lineRev;
        mBucket.purchaseCostPaise += lineCost;

        const pRow = productMap.get(item.productId) ?? {
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          categoryName: catName,
          unit: item.unit,
          monthQtyMilli: 0,
          monthRevenueExclGstPaise: 0,
          monthPurchaseCostPaise: 0,
          lifetimeQtyMilli: 0,
          lifetimeRevenueExclGstPaise: 0,
          lifetimePurchaseCostPaise: 0,
          hasMissingCost: false,
        };
        pRow.lifetimeQtyMilli += item.qtyMilli;
        pRow.lifetimeRevenueExclGstPaise += lineRev;
        pRow.lifetimePurchaseCostPaise += lineCost;
        if (missingCost) pRow.hasMissingCost = true;
        if (isSelectedMonth) {
          pRow.monthQtyMilli += item.qtyMilli;
          pRow.monthRevenueExclGstPaise += lineRev;
          pRow.monthPurchaseCostPaise += lineCost;
        }
        productMap.set(item.productId, pRow);

        const cRow = categoryMap.get(catName) ?? {
          categoryName: catName,
          monthRevenueExclGstPaise: 0,
          monthPurchaseCostPaise: 0,
          lifetimeRevenueExclGstPaise: 0,
          lifetimePurchaseCostPaise: 0,
        };
        cRow.lifetimeRevenueExclGstPaise += lineRev;
        cRow.lifetimePurchaseCostPaise += lineCost;
        if (isSelectedMonth) {
          cRow.monthRevenueExclGstPaise += lineRev;
          cRow.monthPurchaseCostPaise += lineCost;
        }
        categoryMap.set(catName, cRow);
      }

      monthlyMap.set(invMonth, mBucket);
    }

    const productBreakdown: ProfitLossProductRowDTO[] = Array.from(productMap.values())
      .map((p) => {
        const monthProfit = p.monthRevenueExclGstPaise - p.monthPurchaseCostPaise;
        const lifeProfit = p.lifetimeRevenueExclGstPaise - p.lifetimePurchaseCostPaise;
        if (p.monthQtyMilli > 0) {
          if (monthProfit >= 0) monthSummary.profitableProductCount += 1;
          else monthSummary.lossProductCount += 1;
        }
        if (p.lifetimeQtyMilli > 0) {
          if (lifeProfit >= 0) lifetimeSummary.profitableProductCount += 1;
          else lifetimeSummary.lossProductCount += 1;
        }
        return {
          productId: p.productId,
          productName: p.productName,
          sku: p.sku,
          categoryName: p.categoryName,
          unit: p.unit,
          monthQtyMilli: p.monthQtyMilli,
          monthRevenueExclGstPaise: p.monthRevenueExclGstPaise,
          monthPurchaseCostPaise: p.monthPurchaseCostPaise,
          monthNetProfitPaise: monthProfit,
          monthMarginBps: computeMarginBps(monthProfit, p.monthRevenueExclGstPaise),
          lifetimeQtyMilli: p.lifetimeQtyMilli,
          lifetimeRevenueExclGstPaise: p.lifetimeRevenueExclGstPaise,
          lifetimePurchaseCostPaise: p.lifetimePurchaseCostPaise,
          lifetimeNetProfitPaise: lifeProfit,
          lifetimeMarginBps: computeMarginBps(lifeProfit, p.lifetimeRevenueExclGstPaise),
          hasMissingCost: p.hasMissingCost,
        };
      })
      .sort((a, b) => b.lifetimeNetProfitPaise - a.lifetimeNetProfitPaise);

    monthSummary.netProfitPaise = monthSummary.revenueExclGstPaise - monthSummary.purchaseCostPaise;
    monthSummary.marginBps = computeMarginBps(
      monthSummary.netProfitPaise,
      monthSummary.revenueExclGstPaise,
    );
    lifetimeSummary.netProfitPaise =
      lifetimeSummary.revenueExclGstPaise - lifetimeSummary.purchaseCostPaise;
    lifetimeSummary.marginBps = computeMarginBps(
      lifetimeSummary.netProfitPaise,
      lifetimeSummary.revenueExclGstPaise,
    );

    const monthlySeries: ProfitLossMonthlyPointDTO[] = Array.from(monthlyMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => {
        const profit = m.revenueExclGstPaise - m.purchaseCostPaise;
        return {
          month: m.month,
          label: formatMonthLabel(m.month),
          invoiceCount: m.invoiceCount,
          revenueExclGstPaise: m.revenueExclGstPaise,
          purchaseCostPaise: m.purchaseCostPaise,
          netProfitPaise: profit,
          marginBps: computeMarginBps(profit, m.revenueExclGstPaise),
        };
      });

    const categoryBreakdown: ProfitLossCategorySliceDTO[] = Array.from(categoryMap.values())
      .map((c) => ({
        categoryName: c.categoryName,
        monthRevenueExclGstPaise: c.monthRevenueExclGstPaise,
        monthPurchaseCostPaise: c.monthPurchaseCostPaise,
        monthNetProfitPaise: c.monthRevenueExclGstPaise - c.monthPurchaseCostPaise,
        lifetimeRevenueExclGstPaise: c.lifetimeRevenueExclGstPaise,
        lifetimePurchaseCostPaise: c.lifetimePurchaseCostPaise,
        lifetimeNetProfitPaise: c.lifetimeRevenueExclGstPaise - c.lifetimePurchaseCostPaise,
      }))
      .sort((a, b) => b.lifetimeNetProfitPaise - a.lifetimeNetProfitPaise);

    const availableMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

    return {
      selectedMonth,
      availableMonths,
      monthSummary,
      lifetimeSummary,
      monthlySeries,
      productBreakdown,
      categoryBreakdown,
    };
  },

  async exportCsv(input: {
    defaultFileName: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  }): Promise<{ filePath: string | null }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { dialog } = require('electron') as typeof import('electron');
    const result = await dialog.showSaveDialog({
      title: 'Export Spreadsheet (CSV)',
      defaultPath: input.defaultFileName,
      filters: [{ name: 'CSV Spreadsheet', extensions: ['csv'] }],
    });

    if (result.canceled || !result.filePath) {
      return { filePath: null };
    }

    const csvText = buildCsvContent(input.headers, input.rows);
    // Written as UTF-8 with BOM so Microsoft Excel opens Tamil text and symbols cleanly
    fs.writeFileSync(result.filePath, csvText, 'utf8');
    return { filePath: result.filePath };
  },
};
