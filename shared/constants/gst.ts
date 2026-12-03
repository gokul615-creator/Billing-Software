export interface IndianState {
  code: string;
  name: string;
}

export const INDIAN_STATES: IndianState[] = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
];

export const GST_RATE_SLABS = [
  { label: '0% (Exempt / Nil)', bps: 0 },
  { label: '0.25%', bps: 25 },
  { label: '3%', bps: 300 },
  { label: '5%', bps: 500 },
  { label: '12%', bps: 1200 },
  { label: '18%', bps: 1800 },
  { label: '28%', bps: 2800 },
] as const;

export const PRODUCT_UNITS = [
  'PCS',
  'BOX',
  'KG',
  'GM',
  'LTR',
  'ML',
  'MTR',
  'BAG',
  'DOZEN',
  'PACK',
  'SET',
  'ROLL',
  'TIN',
  'CARTON',
] as const;

export const PAYMENT_MODES = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer (NEFT/RTGS/IMPS)' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'CARD', label: 'Card' },
  { value: 'OTHER', label: 'Other' },
] as const;

export const EXPENSE_CATEGORIES = [
  { value: 'RENT', label: 'Shop / Warehouse Rent' },
  { value: 'ELECTRICITY', label: 'Electricity & Utilities' },
  { value: 'SALARY', label: 'Staff Salaries & Wages' },
  { value: 'TRANSPORT', label: 'Freight & Transport' },
  { value: 'PACKAGING', label: 'Packaging & Supplies' },
  { value: 'MAINTENANCE', label: 'Repairs & Maintenance' },
  { value: 'MARKETING', label: 'Marketing & Promotion' },
  { value: 'OFFICE', label: 'Office & Internet' },
  { value: 'TAXES', label: 'Fees, Licenses & Taxes' },
  { value: 'OTHER', label: 'Miscellaneous' },
] as const;

export type PaymentMode = (typeof PAYMENT_MODES)[number]['value'];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['value'];

export function getStateNameByCode(code?: string | null): string {
  if (!code) return '';
  return INDIAN_STATES.find((s) => s.code === code)?.name ?? '';
}

export function extractStateCodeFromGstin(gstin?: string | null): string | null {
  if (!gstin) return null;
  const trimmed = gstin.trim().toUpperCase();
  if (/^\d{2}/.test(trimmed)) {
    const code = trimmed.slice(0, 2);
    if (INDIAN_STATES.some((s) => s.code === code)) {
      return code;
    }
  }
  return null;
}
