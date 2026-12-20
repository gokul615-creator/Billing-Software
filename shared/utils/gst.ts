import { getIstCalendarDate } from './ist-date';
import { QTY_SCALE } from './quantity';

export type SupplyType = 'INTRA_STATE' | 'INTER_STATE';
export type PriceType = 'RETAIL' | 'WHOLESALE';
export type GstMode = 'EXCLUSIVE' | 'INCLUSIVE';

export interface LineItemCalcInput {
  qtyMilli: number;
  unitPricePaise: number;
  discountBps?: number;
  discountPaise?: number;
  gstBps: number;
  gstMode?: GstMode;
  supplyType: SupplyType;
}

export interface LineItemCalcResult {
  grossPaise: number;
  discountBps: number;
  discountPaise: number;
  taxablePaise: number;
  gstBps: number;
  gstMode: GstMode;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
}

export interface DocumentTotalsResult {
  subtotalPaise: number;
  exclusiveSubtotalPaise: number;
  inclusiveSubtotalPaise: number;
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

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n || numerator <= 0n) return 0n;
  return (numerator + denominator / 2n) / denominator;
}

function toBigIntSafe(value: number): bigint {
  if (!Number.isFinite(value)) return 0n;
  return BigInt(Math.max(0, Math.round(value)));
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
  const qtyMilli = toBigIntSafe(input.qtyMilli);
  const unitPricePaise = toBigIntSafe(input.unitPricePaise);
  const gstBps = Math.max(0, Math.round(input.gstBps));
  const gstBpsBig = BigInt(gstBps);
  const gstMode: GstMode = input.gstMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

  const grossBig = divRoundHalfUp(qtyMilli * unitPricePaise, BigInt(QTY_SCALE));

  let discountBps = Math.max(0, Math.min(10000, Math.round(input.discountBps ?? 0)));
  let discountBig = 0n;

  if (input.discountPaise !== undefined && input.discountPaise > 0) {
    const reqDisc = toBigIntSafe(input.discountPaise);
    discountBig = reqDisc > grossBig ? grossBig : reqDisc;
    discountBps = grossBig > 0n ? Number(divRoundHalfUp(discountBig * 10000n, grossBig)) : 0;
  } else if (discountBps > 0) {
    const calcDisc = divRoundHalfUp(grossBig * BigInt(discountBps), 10000n);
    discountBig = calcDisc > grossBig ? grossBig : calcDisc;
  }

  const netAmountBig = grossBig > discountBig ? grossBig - discountBig : 0n;

  let taxableBig = 0n;
  let totalTaxBig = 0n;
  let lineTotalBig = 0n;

  if (gstMode === 'INCLUSIVE') {
    const denom = 10000n + gstBpsBig;
    taxableBig = divRoundHalfUp(netAmountBig * 10000n, denom);
    totalTaxBig = netAmountBig - taxableBig;
    lineTotalBig = netAmountBig;
  } else {
    taxableBig = netAmountBig;
    totalTaxBig = divRoundHalfUp(taxableBig * gstBpsBig, 10000n);
    lineTotalBig = taxableBig + totalTaxBig;
  }

  let cgstBig = 0n;
  let sgstBig = 0n;
  let igstBig = 0n;

  if (input.supplyType === 'INTER_STATE') {
    igstBig = totalTaxBig;
  } else {
    cgstBig = totalTaxBig / 2n;
    sgstBig = totalTaxBig - cgstBig;
  }

  return {
    grossPaise: Number(grossBig),
    discountBps,
    discountPaise: Number(discountBig),
    taxablePaise: Number(taxableBig),
    gstBps,
    gstMode,
    cgstPaise: Number(cgstBig),
    sgstPaise: Number(sgstBig),
    igstPaise: Number(igstBig),
    totalTaxPaise: Number(totalTaxBig),
    lineTotalPaise: Number(lineTotalBig),
  };
}

export function calculateLinesWithExtraDiscount(
  inputs: LineItemCalcInput[],
  extraDiscountPaise = 0,
): LineItemCalcResult[] {
  const baseLines = inputs.map((input) => calculateLineItem(input));
  const extraBig = toBigIntSafe(extraDiscountPaise);
  if (extraBig === 0n || baseLines.length === 0) {
    return baseLines;
  }

  // Discount capacity: pre-tax amount for EXCLUSIVE lines, inclusive payable amount for INCLUSIVE lines
  const capacities = baseLines.map((line) =>
    BigInt(line.gstMode === 'INCLUSIVE' ? line.lineTotalPaise : line.taxablePaise),
  );
  const totalCapacity = capacities.reduce((sum, cap) => sum + cap, 0n);
  if (totalCapacity <= 0n) {
    return baseLines;
  }

  const cappedExtra = extraBig > totalCapacity ? totalCapacity : extraBig;
  let distributed = 0n;

  const allocatedExtras = capacities.map((cap) => {
    const share = (cappedExtra * cap) / totalCapacity;
    distributed += share;
    return share;
  });

  let remainder = cappedExtra - distributed;
  if (remainder > 0n) {
    const sortedIndices = capacities
      .map((cap, idx) => ({ idx, remCap: cap - allocatedExtras[idx] }))
      .sort((a, b) => (b.remCap > a.remCap ? 1 : b.remCap < a.remCap ? -1 : 0));
    for (const { idx, remCap } of sortedIndices) {
      if (remainder <= 0n) break;
      const add = remainder < remCap ? remainder : remCap;
      allocatedExtras[idx] += add;
      remainder -= add;
    }
  }

  return inputs.map((input, idx) => {
    const base = baseLines[idx];
    return calculateLineItem({
      qtyMilli: input.qtyMilli,
      unitPricePaise: input.unitPricePaise,
      discountPaise: base.discountPaise + Number(allocatedExtras[idx]),
      gstBps: input.gstBps,
      gstMode: input.gstMode,
      supplyType: input.supplyType,
    });
  });
}

export function calculateDocumentTotals(
  lines: LineItemCalcResult[],
  enableRoundOff = true,
): DocumentTotalsResult {
  let subtotalBig = 0n;
  let exclusiveSubtotalBig = 0n;
  let inclusiveSubtotalBig = 0n;
  let discountBig = 0n;
  let taxableBig = 0n;
  let cgstBig = 0n;
  let sgstBig = 0n;
  let igstBig = 0n;
  let totalTaxBig = 0n;
  let rawGrandTotalBig = 0n;

  for (const line of lines) {
    const gross = toBigIntSafe(line.grossPaise);
    subtotalBig += gross;
    if (line.gstMode === 'INCLUSIVE') {
      inclusiveSubtotalBig += gross;
    } else {
      exclusiveSubtotalBig += gross;
    }
    discountBig += toBigIntSafe(line.discountPaise);
    taxableBig += toBigIntSafe(line.taxablePaise);
    cgstBig += toBigIntSafe(line.cgstPaise);
    sgstBig += toBigIntSafe(line.sgstPaise);
    igstBig += toBigIntSafe(line.igstPaise);
    totalTaxBig += toBigIntSafe(line.totalTaxPaise);
    rawGrandTotalBig += toBigIntSafe(line.lineTotalPaise);
  }

  let roundOffBig = 0n;
  let grandTotalBig = rawGrandTotalBig;

  if (enableRoundOff) {
    const roundedRupees = divRoundHalfUp(rawGrandTotalBig, 100n) * 100n;
    roundOffBig = roundedRupees - rawGrandTotalBig;
    grandTotalBig = roundedRupees;
  }

  return {
    subtotalPaise: Number(subtotalBig),
    exclusiveSubtotalPaise: Number(exclusiveSubtotalBig),
    inclusiveSubtotalPaise: Number(inclusiveSubtotalBig),
    discountPaise: Number(discountBig),
    taxablePaise: Number(taxableBig),
    cgstPaise: Number(cgstBig),
    sgstPaise: Number(sgstBig),
    igstPaise: Number(igstBig),
    totalTaxPaise: Number(totalTaxBig),
    rawGrandTotalPaise: Number(rawGrandTotalBig),
    roundOffPaise: Number(roundOffBig),
    grandTotalPaise: Number(grandTotalBig),
  };
}

export function getIndianFinancialYear(date = new Date(), startMonth = 4): string {
  const istDay = getIstCalendarDate(date);
  const [year, month] = istDay.split('-').map(Number);
  const fyStart = month >= startMonth ? year : year - 1;
  const fyEndShort = String((fyStart + 1) % 100).padStart(2, '0');
  return `${fyStart}-${fyEndShort}`;
}

export function formatDocumentNumber(prefix: string, seq: number, date = new Date(), startMonth = 4): string {
  const fy = getIndianFinancialYear(date, startMonth);
  const cleanPrefix = prefix.trim().toUpperCase() || 'DOC';
  return `${cleanPrefix}/${fy}/${String(seq).padStart(4, '0')}`;
}
