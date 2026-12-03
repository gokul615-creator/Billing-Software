import { describe, expect, it } from 'vitest';
import {
  amountInWordsINR,
  formatINR,
  paiseToDecimalString,
  rupeesToPaise,
} from '../shared/utils/currency';
import { formatQty, milliToQty, qtyToMilli } from '../shared/utils/quantity';
import {
  calculateDocumentTotals,
  calculateLineItem,
  calculateLinesWithExtraDiscount,
  determineSupplyType,
  formatDocumentNumber,
  getIndianFinancialYear,
} from '../shared/utils/gst';

describe('Currency & Quantity Utilities', () => {
  it('converts rupees to paise without floating-point drift', () => {
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(rupeesToPaise('1234.56')).toBe(123456);
    expect(rupeesToPaise('0.1')).toBe(10);
    expect(rupeesToPaise('100.005')).toBe(10001);
    expect(paiseToDecimalString(1999)).toBe('19.99');
  });

  it('formats INR with Indian numbering system', () => {
    expect(formatINR(12345678)).toBe('₹1,23,456.78');
    expect(formatINR(-50000)).toBe('-₹500.00');
  });

  it('converts paise to Indian words accurately', () => {
    expect(amountInWordsINR(500000)).toBe('Five Thousand Rupees Only');
    expect(amountInWordsINR(12345678)).toBe(
      'One Lakh Twenty Three Thousand Four Hundred Fifty Six Rupees and Seventy Eight Paise Only',
    );
  });

  it('handles milli-unit quantity conversions cleanly', () => {
    expect(qtyToMilli(2.5)).toBe(2500);
    expect(milliToQty(2500)).toBe(2.5);
    expect(formatQty(5000, 'PCS')).toBe('5 PCS');
    expect(formatQty(2500, 'KG')).toBe('2.5 KG');
  });
});

describe('GST Calculation Engine', () => {
  it('determines intra-state vs inter-state correctly', () => {
    expect(determineSupplyType('33', '33')).toBe('INTRA_STATE');
    expect(determineSupplyType('33', '27')).toBe('INTER_STATE');
    expect(determineSupplyType('33', '')).toBe('INTRA_STATE');
  });

  it('computes intra-state CGST + SGST with exact paise reconciliation', () => {
    const line = calculateLineItem({
      qtyMilli: 10000, // 10 units
      unitPricePaise: 15000, // ₹150.00
      discountBps: 1000, // 10%
      gstBps: 1800, // 18%
      supplyType: 'INTRA_STATE',
    });

    expect(line.grossPaise).toBe(150000);
    expect(line.discountPaise).toBe(15000);
    expect(line.taxablePaise).toBe(135000);
    expect(line.totalTaxPaise).toBe(24300);
    expect(line.cgstPaise).toBe(12150);
    expect(line.sgstPaise).toBe(12150);
    expect(line.igstPaise).toBe(0);
    expect(line.lineTotalPaise).toBe(159300);
  });

  it('computes inter-state IGST and odd-paise CGST/SGST split accurately', () => {
    const inter = calculateLineItem({
      qtyMilli: 2500, // 2.5 kg
      unitPricePaise: 10000, // ₹100.00
      gstBps: 500, // 5%
      supplyType: 'INTER_STATE',
    });
    expect(inter.taxablePaise).toBe(25000);
    expect(inter.igstPaise).toBe(1250);
    expect(inter.cgstPaise).toBe(0);
    expect(inter.lineTotalPaise).toBe(26250);

    // Odd paise split: 100 paise * 5% = 5 paise -> 2 + 3 = 5
    const oddIntra = calculateLineItem({
      qtyMilli: 1000,
      unitPricePaise: 100,
      gstBps: 500,
      supplyType: 'INTRA_STATE',
    });
    expect(oddIntra.cgstPaise + oddIntra.sgstPaise).toBe(oddIntra.totalTaxPaise);
    expect(oddIntra.taxablePaise + oddIntra.totalTaxPaise).toBe(oddIntra.lineTotalPaise);
  });

  it('computes document round-off and Indian financial year numbers', () => {
    const l1 = calculateLineItem({
      qtyMilli: 1000,
      unitPricePaise: 10030,
      gstBps: 1800,
      supplyType: 'INTRA_STATE',
    });
    const totals = calculateDocumentTotals([l1], true);
    expect(totals.rawGrandTotalPaise).toBe(11835);
    expect(totals.roundOffPaise).toBe(-35);
    expect(totals.grandTotalPaise).toBe(11800);

    expect(getIndianFinancialYear(new Date('2026-04-01'))).toBe('2026-27');
    expect(getIndianFinancialYear(new Date('2026-03-31'))).toBe('2025-26');
    expect(formatDocumentNumber('INV', 12, new Date('2026-12-01'))).toBe('INV/2026-27/0012');
  });

  it('distributes extra bill discount pre-tax while preserving exact accounting identity', () => {
    const lines = calculateLinesWithExtraDiscount(
      [
        { qtyMilli: 2000, unitPricePaise: 125000, gstBps: 1800, supplyType: 'INTER_STATE' },
        { qtyMilli: 1000, unitPricePaise: 50000, gstBps: 500, supplyType: 'INTER_STATE' },
      ],
      10000, // ₹100 extra bill discount
    );
    const totals = calculateDocumentTotals(lines, true);
    expect(totals.subtotalPaise - totals.discountPaise).toBe(totals.taxablePaise);
    expect(totals.taxablePaise + totals.totalTaxPaise + totals.roundOffPaise).toBe(
      totals.grandTotalPaise,
    );
  });
});
