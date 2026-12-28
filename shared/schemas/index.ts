import { z } from 'zod';
import { GST_RATE_SLABS } from '../constants/gst';
import { ALLOWED_IMPORT_GST_PERCENTS, isForbiddenCategoryName } from '../utils/product-import';

export const idSchema = z.number().int().positive();
export const paiseSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const signedPaiseSchema = z.number().int().min(-9_000_000_000_000).max(9_000_000_000_000);
export const qtyMilliSchema = z.number().int().positive().max(1_000_000_000);
export const nonNegativeQtyMilliSchema = z.number().int().nonnegative().max(1_000_000_000);
export const gstBpsSchema = z.number().int().min(0).max(5000);
export const discountBpsSchema = z.number().int().min(0).max(10000);
export const priceTypeSchema = z.enum(['RETAIL', 'WHOLESALE']);
export const gstModeSchema = z.enum(['EXCLUSIVE', 'INCLUSIVE']);

export const phoneSchema = z
  .string()
  .trim()
  .refine(
    (v) => v === '' || /^[0-9+\-\s()]{7,20}$/.test(v),
    'Enter a valid phone number (7–20 digits)',
  )
  .optional()
  .default('');

export const emailSchema = z
  .string()
  .trim()
  .refine(
    (v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    'Enter a valid email address',
  )
  .optional()
  .default('');

export const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine(
    (v) => v === '' || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(v),
    'Invalid 15-character GSTIN format (e.g. 33ABCDE1234F1Z5)',
  )
  .optional()
  .default('');

export const stateCodeSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{2}$/.test(v), 'State code must be a 2-digit GST code')
  .optional()
  .default('');

export const isoDateSchema = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date format');

// Business Settings
export const businessSettingsUpdateSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required').max(150),
  legalName: z.string().trim().max(150).optional().default(''),
  tagline: z.string().trim().max(200).optional().default(''),
  gstin: gstinSchema,
  pan: z.string().trim().toUpperCase().max(10).optional().default(''),
  stateName: z.string().trim().max(80).optional().default(''),
  stateCode: stateCodeSchema,
  address: z.string().trim().max(400).optional().default(''),
  city: z.string().trim().max(80).optional().default(''),
  pincode: z.string().trim().max(12).optional().default(''),
  phone: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
  website: z.string().trim().max(150).optional().default(''),
  logoDataUrl: z.string().max(600_000).optional().default(''),
  bankName: z.string().trim().max(100).optional().default(''),
  bankAccountNumber: z.string().trim().max(40).optional().default(''),
  bankIfsc: z.string().trim().toUpperCase().max(20).optional().default(''),
  bankBranch: z.string().trim().max(100).optional().default(''),
  upiId: z.string().trim().max(100).optional().default(''),
  invoicePrefix: z.string().trim().min(1).max(12).toUpperCase(),
  nextInvoiceNumber: z.number().int().positive(),
  purchasePrefix: z.string().trim().min(1).max(12).toUpperCase(),
  nextPurchaseNumber: z.number().int().positive(),
  paymentPrefix: z.string().trim().min(1).max(12).toUpperCase(),
  nextPaymentNumber: z.number().int().positive(),
  expensePrefix: z.string().trim().min(1).max(12).toUpperCase().optional().default('EXP'),
  nextExpenseNumber: z.number().int().positive().optional().default(1),
  financialYearStartMonth: z.number().int().min(1).max(12).default(4),
  defaultInvoiceFormat: z.enum(['A4_GST', 'A4_COMPACT']).default('A4_GST'),
  defaultTerms: z.string().trim().max(1000).optional().default(''),
  invoiceFooterNote: z.string().trim().max(500).optional().default(''),
  enableRoundOff: z.boolean().default(true),
  allowNegativeStock: z.boolean().default(false),
  allowEmployeePriceOverride: z.boolean().default(false),
  autoBackupOnExit: z.boolean().default(false),
  backupRetentionCount: z.number().int().min(1).max(50).default(10),
});

// Category
export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(80),
  description: z.string().trim().max(250).optional().default(''),
});

export const categoryUpdateSchema = categoryCreateSchema.extend({
  id: idSchema,
  isActive: z.boolean().optional(),
});

const productBaseFields = {
  name: z.string().trim().min(1, 'Product name is required').max(150),
  sku: z.string().trim().min(1, 'SKU is required').max(60),
  barcode: z.string().trim().max(60).optional().default(''),
  hsnCode: z.string().trim().max(20).optional().default(''),
  description: z.string().trim().max(500).optional().default(''),
  categoryId: idSchema.nullable().optional(),
  unit: z.string().trim().min(1, 'Unit is required').max(30).default('PCS'),
  purchasePricePaise: paiseSchema,
  sellingPricePaise: paiseSchema.optional(),
  wholesalePricePaise: paiseSchema.nullable().optional(),
  wholesaleGstMode: gstModeSchema.optional().default('EXCLUSIVE'),
  retailPricePaise: paiseSchema.nullable().optional(),
  retailGstMode: gstModeSchema.optional().default('EXCLUSIVE'),
  mrpPaise: paiseSchema.nullable().optional(),
  gstBps: gstBpsSchema.default(1800),
};

function hasAtLeastOneSellingPrice(data: {
  sellingPricePaise?: number;
  wholesalePricePaise?: number | null;
  retailPricePaise?: number | null;
}): boolean {
  const hasWholesale = data.wholesalePricePaise !== null && data.wholesalePricePaise !== undefined && data.wholesalePricePaise > 0;
  const hasRetail = data.retailPricePaise !== null && data.retailPricePaise !== undefined && data.retailPricePaise > 0;
  const hasLegacy = data.sellingPricePaise !== undefined && data.sellingPricePaise > 0;
  return hasWholesale || hasRetail || hasLegacy;
}

// Product
export const productCreateSchema = z
  .object({
    ...productBaseFields,
    stockMilli: nonNegativeQtyMilliSchema.default(0),
    minStockMilli: nonNegativeQtyMilliSchema.default(5000),
  })
  .refine(hasAtLeastOneSellingPrice, {
    message: 'Enter at least one selling price (Wholesale or Retail)',
    path: ['wholesalePricePaise'],
  });

export const productUpdateSchema = z
  .object({
    ...productBaseFields,
    id: idSchema,
    minStockMilli: nonNegativeQtyMilliSchema.default(5000),
    isActive: z.boolean().optional(),
  })
  .refine(hasAtLeastOneSellingPrice, {
    message: 'Enter at least one selling price (Wholesale or Retail)',
    path: ['wholesalePricePaise'],
  });

export const productListFilterSchema = z
  .object({
    search: z.string().trim().optional(),
    categoryId: idSchema.optional(),
    activeOnly: z.boolean().optional(),
    lowStockOnly: z.boolean().optional(),
    priceMissing: z.enum(['ANY', 'RETAIL', 'WHOLESALE']).optional(),
  })
  .optional();

export const bulkPriceApplyRowSchema = z.object({
  productId: idSchema,
  newWholesalePaise: paiseSchema.nullable(),
  newWholesaleGstMode: gstModeSchema,
  newRetailPaise: paiseSchema.nullable(),
  newRetailGstMode: gstModeSchema,
});

export const bulkPriceImportApplySchema = z.object({
  rows: z.array(bulkPriceApplyRowSchema).min(1, 'Select at least one row to update'),
});

export const bulkPriceRupeeChangeSchema = z.object({
  productIds: z.array(idSchema).min(1, 'Select at least one product'),
  target: z.enum(['WHOLESALE', 'RETAIL', 'BOTH']),
  direction: z.enum(['INCREASE', 'DECREASE']),
  amountPaise: z
    .number()
    .int('Amount must be in whole paise')
    .positive('Amount must be greater than zero')
    .max(10_000_000 * 100, 'Amount cannot exceed ₹1,00,00,000.00'),
});

// Stock Adjustment
export const stockAdjustmentSchema = z.object({
  productId: idSchema,
  direction: z.enum(['IN', 'OUT']),
  qtyMilli: qtyMilliSchema,
  unitCostPaise: paiseSchema.optional(),
  reason: z.string().trim().max(300).optional(),
});

// Customer
export const partyBaseSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  contactPerson: z.string().trim().max(100).optional().default(''),
  phone: phoneSchema,
  email: emailSchema,
  gstin: gstinSchema,
  address: z.string().trim().max(400).optional().default(''),
  city: z.string().trim().max(80).optional().default(''),
  stateName: z.string().trim().max(80).optional().default(''),
  stateCode: stateCodeSchema,
  pincode: z.string().trim().max(12).optional().default(''),
  openingBalancePaise: signedPaiseSchema.default(0),
  notes: z.string().trim().max(500).optional().default(''),
});

export const customerCreateSchema = partyBaseSchema.extend({
  creditLimitPaise: paiseSchema.nullable().optional(),
  defaultPriceType: priceTypeSchema.optional().default('WHOLESALE'),
});

export const customerUpdateSchema = customerCreateSchema.extend({
  id: idSchema,
  isActive: z.boolean().optional(),
});

export const customerListFilterSchema = z
  .union([
    z.string().trim(),
    z.object({
      search: z.string().trim().optional(),
      defaultPriceType: priceTypeSchema.optional(),
    }),
  ])
  .optional();

export const supplierCreateSchema = partyBaseSchema;
export const supplierUpdateSchema = supplierCreateSchema.extend({
  id: idSchema,
  isActive: z.boolean().optional(),
});

// Sales Invoice
export const invoiceLineInputSchema = z.object({
  productId: idSchema,
  qtyMilli: qtyMilliSchema,
  unitPricePaise: paiseSchema,
  gstModeSnapshot: gstModeSchema.optional(),
  isPriceOverridden: z.boolean().optional().default(false),
  discountBps: discountBpsSchema.optional().default(0),
  discountPaise: paiseSchema.optional().default(0),
  gstBps: gstBpsSchema,
});

export const invoiceCreateSchema = z.object({
  id: idSchema.optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
  customerId: idSchema,
  invoiceDate: isoDateSchema,
  dueDate: isoDateSchema.nullable().optional(),
  supplyType: z.enum(['INTRA_STATE', 'INTER_STATE']).optional(),
  priceType: priceTypeSchema.optional().default('WHOLESALE'),
  finalize: z.boolean().default(true),
  extraDiscountPaise: paiseSchema.optional().default(0),
  notes: z.string().trim().max(1000).optional().default(''),
  terms: z.string().trim().max(1000).optional().default(''),
  items: z.array(invoiceLineInputSchema).min(1, 'Add at least one product line'),
  initialPayment: z
    .object({
      amountPaise: paiseSchema,
      paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER']),
      referenceNo: z.string().trim().max(100).optional().default(''),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .optional(),
});

export const invoiceCancelSchema = z.object({
  id: idSchema,
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(300),
});

export const invoiceListFilterSchema = z
  .object({
    search: z.string().trim().optional(),
    customerId: idSchema.optional(),
    status: z.enum(['DRAFT', 'FINALIZED', 'CANCELLED']).optional(),
    paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional(),
    priceType: priceTypeSchema.optional(),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
  })
  .optional();

// Purchase
export const purchaseLineInputSchema = z.object({
  productId: idSchema,
  qtyMilli: qtyMilliSchema,
  unitCostPaise: paiseSchema,
  discountPaise: paiseSchema.optional().default(0),
  gstBps: gstBpsSchema,
});

export const purchaseCreateSchema = z.object({
  id: idSchema.optional(),
  expectedUpdatedAt: z.string().datetime().optional(),
  supplierId: idSchema.optional(),
  supplierInvoiceNo: z.string().trim().max(80).optional().default(''),
  purchaseDate: isoDateSchema,
  dueDate: isoDateSchema.nullable().optional(),
  supplyType: z.enum(['INTRA_STATE', 'INTER_STATE']).optional(),
  finalize: z.boolean().default(true),
  extraDiscountPaise: paiseSchema.optional().default(0),
  notes: z.string().trim().max(1000).optional().default(''),
  items: z.array(purchaseLineInputSchema).min(1, 'Add at least one purchased product'),
  initialPayment: z
    .object({
      amountPaise: paiseSchema,
      paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER']),
      referenceNo: z.string().trim().max(100).optional().default(''),
      notes: z.string().trim().max(300).optional().default(''),
    })
    .optional(),
});

export const purchaseCancelSchema = z.object({
  id: idSchema,
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(300),
});

export const purchaseListFilterSchema = z
  .object({
    search: z.string().trim().optional(),
    supplierId: idSchema.optional(),
    status: z.enum(['DRAFT', 'RECEIVED', 'CANCELLED']).optional(),
    paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional(),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
  })
  .optional();

// Payments
export const paymentAllocationInputSchema = z.object({
  invoiceId: idSchema.optional(),
  purchaseId: idSchema.optional(),
  allocatedPaise: paiseSchema.refine((v) => v > 0, 'Allocated amount must be greater than zero'),
});

export const paymentCreateSchema = z.object({
  partyType: z.enum(['CUSTOMER', 'SUPPLIER']),
  customerId: idSchema.optional(),
  supplierId: idSchema.optional(),
  paymentDate: isoDateSchema,
  amountPaise: paiseSchema.refine((v) => v > 0, 'Payment amount must be greater than zero'),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER']),
  referenceNo: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  allocations: z.array(paymentAllocationInputSchema).optional().default([]),
});

export const paymentVoidSchema = z.object({
  id: idSchema,
  reason: z.string().trim().min(3, 'Void reason is required').max(300),
});

export const paymentListFilterSchema = z
  .object({
    partyType: z.enum(['CUSTOMER', 'SUPPLIER']).optional(),
    customerId: idSchema.optional(),
    supplierId: idSchema.optional(),
    status: z.enum(['ACTIVE', 'VOIDED']).optional(),
    paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER']).optional(),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
    search: z.string().trim().optional(),
  })
  .optional();

// Reports
export const reportDateRangeSchema = z.object({
  fromDate: isoDateSchema,
  toDate: isoDateSchema,
  groupBy: z.enum(['DAY', 'MONTH', 'YEAR']).optional().default('DAY'),
});

export const profitLossFilterSchema = z
  .object({
    month: z
      .string()
      .trim()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format')
      .optional(),
  })
  .optional();

export const exportCsvSchema = z.object({
  defaultFileName: z.string().trim().min(1).max(120),
  headers: z.array(z.string()),
  rows: z.array(z.array(z.union([z.string(), z.number()]))),
});

export const exportHtmlPdfSchema = z.object({
  defaultFileName: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  html: z.string().min(10),
});

// Authentication & Employees
export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(40, 'Username must be at most 40 characters')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Username can contain letters, numbers, dots, underscores, and hyphens');

export const passwordSchema = z
  .string()
  .min(6, 'Password must be at least 6 characters')
  .max(128, 'Password is too long');

export const clientTypeSchema = z.enum(['DESKTOP', 'MOBILE_PWA', 'MOBILE_APK']);

export const authSetupAdminSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(2, 'Display name is required').max(80),
  password: passwordSchema,
  clientType: clientTypeSchema.optional().default('DESKTOP'),
});

export const authLoginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(60),
  password: z.string().min(1, 'Password is required').max(128),
  clientType: clientTypeSchema.optional().default('DESKTOP'),
});

export const employeeCreateSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().max(80).optional().default(''),
  password: passwordSchema,
});

export const employeeUpdateSchema = z.object({
  id: idSchema,
  displayName: z.string().trim().max(80).optional().default(''),
  isActive: z.boolean(),
});

export const employeeResetPasswordSchema = z.object({
  id: idSchema,
  newPassword: passwordSchema,
});

// Admin Bulk Product & Price-List Import
const standardAllowedBps = new Set<number>(ALLOWED_IMPORT_GST_PERCENTS.map((p) => p * 100));
const allAppSlabBps = new Set<number>(GST_RATE_SLABS.map((s) => s.bps));

export const productImportStandardRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  action: z.enum(['NEW', 'UPDATE']),
  existingProductId: idSchema.optional(),
  sku: z.string().trim().min(1, 'Product code is required').max(60),
  name: z.string().trim().min(1, 'Product name is required').max(150),
  categoryName: z.string().trim().max(80).default(''),
  unit: z.string().trim().min(1, 'Unit is required').max(30),
  gstBps: z
    .number()
    .int()
    .refine((v) => standardAllowedBps.has(v), 'GST slab must be 0, 5, 12, 18, or 28%'),
  wholesalePricePaise: z.number().int().positive('Wholesale price must be greater than zero').max(1_000_000_000),
  wholesaleGstMode: gstModeSchema,
  retailPricePaise: z
    .number()
    .int()
    .positive('Retail price must be greater than zero when provided')
    .max(1_000_000_000)
    .nullable(),
  retailGstMode: gstModeSchema,
  purchasePricePaise: paiseSchema.max(1_000_000_000),
  openingStockMilli: nonNegativeQtyMilliSchema,
  minStockMilli: nonNegativeQtyMilliSchema,
  hsnCode: z.string().trim().max(20).optional().default(''),
});

export const productImportPriceListRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  sku: z
    .string()
    .trim()
    .min(1, 'Product code is required')
    .max(60)
    .regex(/^[A-Z0-9-]+$/, 'Code may only contain A-Z, 0-9, and -'),
  name: z.string().trim().min(1, 'Product name is required').max(150),
  rawCategory: z.string().trim().max(100),
  targetCategory: z
    .string()
    .trim()
    .min(1, 'Category is required')
    .max(80)
    .refine((v) => !isForbiddenCategoryName(v), 'Forbidden placeholder category name'),
  unit: z.string().trim().min(1, 'Unit is required').max(30),
  unitConfirmed: z.boolean(),
  purchasePricePaise: paiseSchema.max(1_000_000_000),
  wholesalePricePaise: z
    .number()
    .int()
    .positive('Wholesale price must be greater than zero')
    .max(1_000_000_000),
  status: z.enum(['WILL_IMPORT', 'ALREADY_EXISTS']),
  existingProductId: idSchema.optional(),
});

export const productImportApplySchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('STANDARD'),
    rows: z.array(productImportStandardRowSchema).min(1, 'No valid rows to import'),
  }),
  z.object({
    mode: z.literal('PRICE_LIST'),
    gstBps: z
      .number({ required_error: 'Select a GST slab before importing' })
      .int()
      .refine((v) => allAppSlabBps.has(v), 'Select a valid GST slab from the list'),
    updateExistingPrices: z.boolean().default(false),
    rows: z.array(productImportPriceListRowSchema).min(1, 'No clean rows to import'),
  }),
]);

export const exportHeldBackCsvSchema = z.object({
  rows: z.array(
    z.object({
      sr: z.string(),
      category: z.string(),
      productSize: z.string(),
      wholesaleRaw: z.string(),
      wholesalePaise: z.number().int().nullable(),
      notes: z.string(),
    }),
  ),
});
