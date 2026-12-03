import { z } from 'zod';

export const idSchema = z.number().int().positive();
export const paiseSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const signedPaiseSchema = z.number().int().min(-9_000_000_000_000).max(9_000_000_000_000);
export const qtyMilliSchema = z.number().int().positive().max(1_000_000_000);
export const nonNegativeQtyMilliSchema = z.number().int().nonnegative().max(1_000_000_000);
export const gstBpsSchema = z.number().int().min(0).max(5000);
export const discountBpsSchema = z.number().int().min(0).max(10000);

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
  expensePrefix: z.string().trim().min(1).max(12).toUpperCase(),
  nextExpenseNumber: z.number().int().positive(),
  financialYearStartMonth: z.number().int().min(1).max(12).default(4),
  defaultTerms: z.string().trim().max(1000).optional().default(''),
  invoiceFooterNote: z.string().trim().max(500).optional().default(''),
  enableRoundOff: z.boolean().default(true),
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

// Product
export const productCreateSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(150),
  sku: z.string().trim().min(1, 'SKU is required').max(60),
  barcode: z.string().trim().max(60).optional().default(''),
  hsnCode: z.string().trim().max(20).optional().default(''),
  description: z.string().trim().max(500).optional().default(''),
  categoryId: idSchema.nullable().optional(),
  unit: z.string().trim().min(1).max(20).default('PCS'),
  purchasePricePaise: paiseSchema,
  sellingPricePaise: paiseSchema,
  mrpPaise: paiseSchema.nullable().optional(),
  gstBps: gstBpsSchema.default(1800),
  stockMilli: nonNegativeQtyMilliSchema.default(0),
  minStockMilli: nonNegativeQtyMilliSchema.default(5000),
});

export const productUpdateSchema = productCreateSchema.omit({ stockMilli: true }).extend({
  id: idSchema,
  isActive: z.boolean().optional(),
});

export const productListFilterSchema = z
  .object({
    search: z.string().trim().optional(),
    categoryId: idSchema.optional(),
    activeOnly: z.boolean().optional(),
    lowStockOnly: z.boolean().optional(),
  })
  .optional();

// Stock Adjustment
export const stockAdjustmentSchema = z.object({
  productId: idSchema,
  direction: z.enum(['IN', 'OUT']),
  qtyMilli: qtyMilliSchema,
  unitCostPaise: paiseSchema.optional(),
  reason: z.string().trim().min(3, 'Adjustment reason is required').max(300),
});

// Customer & Supplier
export const partyBaseSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  contactPerson: z.string().trim().max(100).optional().default(''),
  phone: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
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
});

export const customerUpdateSchema = customerCreateSchema.extend({
  id: idSchema,
  isActive: z.boolean().optional(),
});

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
  discountBps: discountBpsSchema.optional().default(0),
  discountPaise: paiseSchema.optional().default(0),
  gstBps: gstBpsSchema,
});

export const invoiceCreateSchema = z.object({
  id: idSchema.optional(),
  customerId: idSchema,
  invoiceDate: isoDateSchema,
  dueDate: isoDateSchema.nullable().optional(),
  supplyType: z.enum(['INTRA_STATE', 'INTER_STATE']).optional(),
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
  supplierId: idSchema,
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

// Expenses
export const expenseCreateSchema = z.object({
  expenseDate: isoDateSchema,
  category: z.enum([
    'RENT',
    'ELECTRICITY',
    'SALARY',
    'TRANSPORT',
    'PACKAGING',
    'MAINTENANCE',
    'MARKETING',
    'OFFICE',
    'TAXES',
    'OTHER',
  ]),
  title: z.string().trim().min(2, 'Expense title is required').max(150),
  vendorName: z.string().trim().max(150).optional().default(''),
  amountPaise: paiseSchema.refine((v) => v > 0, 'Amount must be greater than zero'),
  gstPaise: paiseSchema.default(0),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD', 'OTHER']),
  referenceNo: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

export const expenseVoidSchema = z.object({
  id: idSchema,
  reason: z.string().trim().min(3, 'Void reason is required').max(300),
});

export const expenseListFilterSchema = z
  .object({
    category: z.string().trim().optional(),
    status: z.enum(['ACTIVE', 'VOIDED']).optional(),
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
