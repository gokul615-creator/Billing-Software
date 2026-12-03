export const QTY_SCALE = 1000;

export function qtyToMilli(qty: number | string): number {
  const num = typeof qty === 'string' ? Number(qty.trim()) : qty;
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round((num + Number.EPSILON) * QTY_SCALE);
}

export function milliToQty(milli: number): number {
  return milli / QTY_SCALE;
}

export function formatQty(milli: number, unit?: string): string {
  const abs = Math.abs(Math.round(milli));
  const sign = milli < 0 ? '-' : '';
  const whole = Math.floor(abs / QTY_SCALE);
  const frac = abs % QTY_SCALE;

  let numStr: string;
  if (frac === 0) {
    numStr = `${sign}${whole}`;
  } else {
    const trimmedFrac = String(frac).padStart(3, '0').replace(/0+$/, '');
    numStr = `${sign}${whole}.${trimmedFrac}`;
  }

  return unit ? `${numStr} ${unit}` : numStr;
}
