/**
 * Converts a rupee amount (number or numeric string) into integer paise.
 * Avoids binary floating-point drift on decimal inputs.
 */
export function rupeesToPaise(input: number | string): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return 0;
    return Math.round((input + Number.EPSILON) * 100);
  }

  const trimmed = input.trim().replace(/,/g, '');
  if (!trimmed) return 0;
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  if (!/^\d*(\.\d*)?$/.test(unsigned)) return 0;

  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const thirdDigit = fracPart.length > 2 ? Number(fracPart[2]) : 0;

  let paise = Number(wholePart || '0') * 100 + Number(paddedFrac);
  if (thirdDigit >= 5) {
    paise += 1;
  }
  return negative ? -paise : paise;
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

export function paiseToDecimalString(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}${rupees}.${String(rem).padStart(2, '0')}`;
}

export function formatINR(
  paise: number,
  options: { showSymbol?: boolean; showDecimals?: boolean } = {},
): string {
  const { showSymbol = true, showDecimals = true } = options;
  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const isNegative = safePaise < 0;
  const absRupees = Math.abs(safePaise) / 100;

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(absRupees);

  const prefix = showSymbol ? '₹' : '';
  return isNegative ? `-${prefix}${formatted}` : `${prefix}${formatted}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function integerToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  const parts: string[] = [];

  const crore = Math.floor(num / 10_000_000);
  let rem = num % 10_000_000;
  const lakh = Math.floor(rem / 100_000);
  rem %= 100_000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  const hundred = Math.floor(rem / 100);
  const lastTwo = rem % 100;

  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`);
  if (lastTwo > 0) parts.push(twoDigitsToWords(lastTwo));

  return parts.join(' ').trim();
}

export function amountInWordsINR(paise: number): string {
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const rupeeWords = `${integerToIndianWords(rupees)} ${rupees === 1 ? 'Rupee' : 'Rupees'}`;
  if (remPaise === 0) {
    return `${rupeeWords} Only`;
  }
  const paiseWords = `${twoDigitsToWords(remPaise)} Paise`;
  return `${rupeeWords} and ${paiseWords} Only`;
}

export function toPaiseNumber(val: bigint | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  return typeof val === 'bigint' ? Number(val) : Math.round(val);
}
