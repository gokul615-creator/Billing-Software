import { QTY_SCALE } from './quantity';

export type SupplyType = 'INTRA_STATE' | 'INTER_STATE';

export interface LineItemCalcInput {
  qtyMilli: number;
  unitPricePaise: number;
  discountBps?: number;
  discountPaise?: number;
  gstBps: number;
  supplyType: SupplyType;
}

export interface LineItemCalcResult {
  grossPaise: number;
  discountBps: number;
  discountPaise: number;
  taxablePaise: number;
  gstBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
}

export interface DocumentTotalsResult {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  rawGrandTotalPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
}

export function determineSupplyType(
  businessStateCode?: string | null,
  partyStateCode?: string | null,
): SupplyType {
  const bCode = businessStateCode?.trim();
  const pCode = partyStateCode?.trim();
  if (bCode && pCode && bCode !== pCode) {
    return 'INTER_STATE';
  }
  return 'INTRA_STATE';
}

export function formatGstRate(gstBps: number): string {
  const pct = gstBps / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

export function calculateLineItem(input: LineItemCalcInput): LineItemCalcResult {
  const qtyMilli = Math.max(0, Math.round(input.qtyMilli));
  const unitPricePaise = Math.max(0, Math.round(input.unitPricePaise));
  const gstBps = Math.max(0, Math.round(input.gstBps));

  const grossPaise = Math.round((qtyMilli * unitPricePaise) / QTY_SCALE);

  let discountBps = Math.max(0, Math.min(10000, Math.round(input.discountBps ?? 0)));
  let discountPaise = 0;

  if (input.discountPaise !== undefined && input.discountPaise > 0) {
    discountPaise = Math.min(grossPaise, Math.round(input.discountPaise));
    discountBps = grossPaise > 0 ? Math.round((discountPaise * 10000) / grossPaise) : 0;
  } else if (discountBps > 0) {
    discountPaise = Math.min(grossPaise, Math.round((grossPaise * discountBps) / 10000));
  }

  const taxablePaise = Math.max(0, grossPaise - discountPaise);
  const totalTaxPaise = Math.round((taxablePaise * gstBps) / 10000);

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (input.supplyType === 'INTER_STATE') {
    igstPaise = totalTaxPaise;
  } else {
    cgstPaise = Math.floor(totalTaxPaise / 2);
    sgstPaise = totalTaxPaise - cgstPaise;
  }

  const lineTotalPaise = taxablePaise + totalTaxPaise;

  return {
    grossPaise,
    discountBps,
    discountPaise,
    taxablePaise,
    gstBps,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalTaxPaise,
    lineTotalPaise,
  };
}

export function calculateLinesWithExtraDiscount(
  inputs: LineItemCalcInput[],
  extraDiscountPaise = 0,
): LineItemCalcResult[] {
  const baseLines = inputs.map((input) => calculateLineItem(input));
  const extra = Math.max(0, Math.round(extraDiscountPaise));
  if (extra === 0 || baseLines.length === 0) {
    return baseLines;
  }

  const totalTaxableBeforeExtra = baseLines.reduce((sum, l) => sum + l.taxablePaise, 0);
  if (totalTaxableBeforeExtra <= 0) {
    return baseLines;
  }

  const cappedExtra = Math.min(extra, totalTaxableBeforeExtra);
  let distributed = 0;

  // Allocate proportionally based on each line's taxable value
  const allocatedExtras = baseLines.map((line) => {
    const share = Math.floor((cappedExtra * line.taxablePaise) / totalTaxableBeforeExtra);
    distributed += share;
    return share;
  });

  // Assign any 1-paisa rounding remainder to the line with the largest remaining taxable capacity
  let remainder = cappedExtra - distributed;
  if (remainder > 0) {
    const sortedIndices = baseLines
      .map((l, idx) => ({ idx, cap: l.taxablePaise - allocatedExtras[idx] }))
      .sort((a, b) => b.cap - a.cap);
    for (const { idx, cap } of sortedIndices) {
      if (remainder <= 0) break;
      const add = Math.min(remainder, cap);
      allocatedExtras[idx] += add;
      remainder -= add;
    }
  }

  return inputs.map((input, idx) => {
    const base = baseLines[idx];
    return calculateLineItem({
      qtyMilli: input.qtyMilli,
      unitPricePaise: input.unitPricePaise,
      discountPaise: base.discountPaise + allocatedExtras[idx],
      gstBps: input.gstBps,
      supplyType: input.supplyType,
    });
  });
}

export function calculateDocumentTotals(
  lines: LineItemCalcResult[],
  enableRoundOff = true,
): DocumentTotalsResult {
  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxablePaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  let totalTaxPaise = 0;
  let rawGrandTotalPaise = 0;

  for (const line of lines) {
    subtotalPaise += line.grossPaise;
    discountPaise += line.discountPaise;
    taxablePaise += line.taxablePaise;
    cgstPaise += line.cgstPaise;
    sgstPaise += line.sgstPaise;
    igstPaise += line.igstPaise;
    totalTaxPaise += line.totalTaxPaise;
    rawGrandTotalPaise += line.lineTotalPaise;
  }

  let roundOffPaise = 0;
  let grandTotalPaise = rawGrandTotalPaise;

  if (enableRoundOff) {
    const roundedRupees = Math.round(rawGrandTotalPaise / 100) * 100;
    roundOffPaise = roundedRupees - rawGrandTotalPaise;
    grandTotalPaise = roundedRupees;
  }

  return {
    subtotalPaise,
    discountPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalTaxPaise,
    rawGrandTotalPaise,
    roundOffPaise,
    grandTotalPaise,
  };
}

export function getIndianFinancialYear(date = new Date(), startMonth = 4): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const fyStart = month >= startMonth ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  return `${fyStart}-${fyEndShort}`;
}

export function formatDocumentNumber(prefix: string, seq: number, date = new Date(), startMonth = 4): string {
  const fy = getIndianFinancialYear(date, startMonth);
  const cleanPrefix = prefix.trim().toUpperCase() || 'DOC';
  return `${cleanPrefix}/${fy}/${String(seq).padStart(4, '0')}`;
}
