export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export interface BusinessSettingsDTO {
  id: number;
  businessName: string;
  legalName: string;
  tagline: string;
  gstin: string;
  pan: string;
  stateName: string;
  stateCode: string;
  address: string;
  city: string;
  pincode: string;
  phone: string;
  email: string;
  website: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string;
  upiId: string;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  purchasePrefix: string;
  nextPurchaseNumber: number;
  paymentPrefix: string;
  nextPaymentNumber: number;
  expensePrefix: string;
  nextExpenseNumber: number;
  financialYearStartMonth: number;
  defaultTerms: string;
  invoiceFooterNote: string;
  enableRoundOff: boolean;
  autoBackupOnExit: boolean;
  backupRetentionCount: number;
  updatedAt: string;
}

export interface CategoryDTO {
  id: number;
  name: string;
  description: string;
  isActive: boolean;
  productCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductDTO {
  id: number;
  name: string;
  sku: string;
  barcode: string;
  hsnCode: string;
  description: string;
  categoryId: number | null;
  categoryName: string | null;
  unit: string;
  purchasePricePaise: number;
  sellingPricePaise: number;
  mrpPaise: number | null;
  gstBps: number;
  stockMilli: number;
  minStockMilli: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovementDTO {
  id: number;
  productId: number;
  productName: string;
  sku: string;
  unit: string;
  movementType: string;
  qtyChangeMilli: number;
  beforeMilli: number;
  afterMilli: number;
  unitCostPaise: number;
  referenceType: string | null;
  referenceId: number | null;
  referenceNumber: string | null;
  reason: string | null;
  createdAt: string;
}

export interface CustomerDTO {
  id: number;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  stateName: string;
  stateCode: string;
  pincode: string;
  openingBalancePaise: number;
  creditLimitPaise: number | null;
  notes: string;
  isActive: boolean;
  totalSalesPaise: number;
  totalPaidPaise: number;
  outstandingPaise: number;
  invoiceCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierDTO {
  id: number;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  stateName: string;
  stateCode: string;
  pincode: string;
  openingBalancePaise: number;
  notes: string;
  isActive: boolean;
  totalPurchasesPaise: number;
  totalPaidPaise: number;
  outstandingPaise: number;
  purchaseCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SalesInvoiceItemDTO {
  id: number;
  invoiceId: number;
  productId: number;
  productName: string;
  sku: string;
  hsnCode: string;
  unit: string;
  qtyMilli: number;
  unitPricePaise: number;
  discountBps: number;
  discountPaise: number;
  taxablePaise: number;
  gstBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
  costPricePaiseSnapshot: number;
}

export interface SalesInvoiceDTO {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  status: 'DRAFT' | 'FINALIZED' | 'CANCELLED';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  supplyType: 'INTRA_STATE' | 'INTER_STATE';
  customerId: number;
  customerName: string;
  customerPhone: string;
  customerGstin: string;
  customerAddress: string;
  customerStateName: string;
  customerStateCode: string;
  businessNameSnapshot: string;
  businessGstinSnapshot: string;
  businessAddressSnapshot: string;
  businessStateCodeSnapshot: string;
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  paidPaise: number;
  balancePaise: number;
  notes: string;
  terms: string;
  cancellationReason: string | null;
  cancelledAt: string | null;
  items: SalesInvoiceItemDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItemDTO {
  id: number;
  purchaseId: number;
  productId: number;
  productName: string;
  sku: string;
  hsnCode: string;
  unit: string;
  qtyMilli: number;
  unitCostPaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstBps: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
}

export interface PurchaseDTO {
  id: number;
  purchaseNumber: string;
  supplierInvoiceNo: string;
  purchaseDate: string;
  dueDate: string | null;
  status: 'DRAFT' | 'RECEIVED' | 'CANCELLED';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
  supplyType: 'INTRA_STATE' | 'INTER_STATE';
  supplierId: number;
  supplierName: string;
  supplierGstin: string;
  supplierAddress: string;
  supplierStateCode: string;
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  paidPaise: number;
  balancePaise: number;
  notes: string;
  cancellationReason: string | null;
  cancelledAt: string | null;
  items: PurchaseItemDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentAllocationDTO {
  id: number;
  paymentId: number;
  invoiceId: number | null;
  invoiceNumber?: string | null;
  purchaseId: number | null;
  purchaseNumber?: string | null;
  allocatedPaise: number;
}

export interface PaymentDTO {
  id: number;
  receiptNumber: string;
  partyType: 'CUSTOMER' | 'SUPPLIER';
  direction: 'RECEIVED' | 'PAID';
  customerId: number | null;
  customerName: string | null;
  supplierId: number | null;
  supplierName: string | null;
  paymentDate: string;
  amountPaise: number;
  paymentMode: string;
  referenceNo: string;
  notes: string;
  status: 'ACTIVE' | 'VOIDED';
  voidReason: string | null;
  voidedAt: string | null;
  allocations: PaymentAllocationDTO[];
  createdAt: string;
}

export interface ExpenseDTO {
  id: number;
  expenseNumber: string;
  expenseDate: string;
  category: string;
  title: string;
  vendorName: string;
  amountPaise: number;
  gstPaise: number;
  totalPaise: number;
  paymentMode: string;
  referenceNo: string;
  notes: string;
  status: 'ACTIVE' | 'VOIDED';
  voidReason: string | null;
  createdAt: string;
}

export interface DashboardSummaryDTO {
  totalSalesPaise: number;
  totalPurchasesPaise: number;
  totalCollectedPaise: number;
  totalExpensesPaise: number;
  customerOutstandingPaise: number;
  supplierOutstandingPaise: number;
  totalProducts: number;
  lowStockCount: number;
  inventoryValuePaise: number;
  todaySalesPaise: number;
  weekSalesPaise: number;
  monthSalesPaise: number;
  lowStockProducts: ProductDTO[];
  recentInvoices: SalesInvoiceDTO[];
  recentPurchases: PurchaseDTO[];
  salesTrend: Array<{
    label: string;
    salesPaise: number;
    purchasesPaise: number;
    expensesPaise: number;
  }>;
}

export interface SalesReportDTO {
  summary: {
    invoiceCount: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
    grandTotalPaise: number;
    paidPaise: number;
    balancePaise: number;
  };
  periodBreakdown: Array<{
    period: string;
    invoiceCount: number;
    taxablePaise: number;
    taxPaise: number;
    grandTotalPaise: number;
  }>;
  productWise: Array<{
    productId: number;
    productName: string;
    sku: string;
    unit: string;
    qtyMilli: number;
    taxablePaise: number;
    taxPaise: number;
    totalPaise: number;
  }>;
  invoices: SalesInvoiceDTO[];
}

export interface PurchaseReportDTO {
  summary: {
    purchaseCount: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
    grandTotalPaise: number;
    paidPaise: number;
    balancePaise: number;
  };
  purchases: PurchaseDTO[];
}

export interface StockReportDTO {
  totalSkus: number;
  lowStockSkus: number;
  outOfStockSkus: number;
  totalCostValuationPaise: number;
  totalSellingValuationPaise: number;
  items: Array<{
    productId: number;
    name: string;
    sku: string;
    hsnCode: string;
    categoryName: string;
    unit: string;
    stockMilli: number;
    minStockMilli: number;
    purchasePricePaise: number;
    sellingPricePaise: number;
    costValuationPaise: number;
    sellingValuationPaise: number;
    status: 'OK' | 'LOW' | 'OUT';
  }>;
}

export interface GstReportDTO {
  outwardSupplies: {
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
    invoiceTotalPaise: number;
  };
  inwardSupplies: {
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
    purchaseTotalPaise: number;
  };
  netGstLiabilityPaise: number;
  rateWiseOutward: Array<{
    gstBps: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
  }>;
  hsnSummary: Array<{
    hsnCode: string;
    unit: string;
    qtyMilli: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
  }>;
}

export interface ProfitLossReportDTO {
  revenueExclTaxPaise: number;
  cogsPaise: number;
  grossProfitPaise: number;
  grossMarginPct: number;
  operatingExpensesPaise: number;
  netProfitPaise: number;
  netMarginPct: number;
  cashReceivedPaise: number;
  cashPaidSuppliersPaise: number;
  expensesByCategory: Array<{ category: string; totalPaise: number }>;
}

export interface BackupLogDTO {
  id: number;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  type: string;
  notes: string | null;
  existsOnDisk: boolean;
  createdAt: string;
}

export interface AppInfoDTO {
  appName: string;
  version: string;
  userDataPath: string;
  dbPath: string;
  backupsDir: string;
  isPackaged: boolean;
}

export interface ElectronApi {
  app: {
    getInfo: () => Promise<ApiResult<AppInfoDTO>>;
  };
  settings: {
    get: () => Promise<ApiResult<BusinessSettingsDTO>>;
    update: (payload: unknown) => Promise<ApiResult<BusinessSettingsDTO>>;
  };
  categories: {
    list: () => Promise<ApiResult<CategoryDTO[]>>;
    create: (payload: unknown) => Promise<ApiResult<CategoryDTO>>;
    update: (payload: unknown) => Promise<ApiResult<CategoryDTO>>;
  };
  products: {
    list: (filter?: unknown) => Promise<ApiResult<ProductDTO[]>>;
    getById: (id: number) => Promise<ApiResult<ProductDTO>>;
    create: (payload: unknown) => Promise<ApiResult<ProductDTO>>;
    update: (payload: unknown) => Promise<ApiResult<ProductDTO>>;
    toggleActive: (id: number, isActive: boolean) => Promise<ApiResult<ProductDTO>>;
  };
  inventory: {
    adjustStock: (payload: unknown) => Promise<ApiResult<ProductDTO>>;
    listMovements: (filter?: { productId?: number; limit?: number }) => Promise<ApiResult<StockMovementDTO[]>>;
  };
  customers: {
    list: (search?: string) => Promise<ApiResult<CustomerDTO[]>>;
    getById: (id: number) => Promise<ApiResult<CustomerDTO>>;
    create: (payload: unknown) => Promise<ApiResult<CustomerDTO>>;
    update: (payload: unknown) => Promise<ApiResult<CustomerDTO>>;
    toggleActive: (id: number, isActive: boolean) => Promise<ApiResult<CustomerDTO>>;
  };
  suppliers: {
    list: (search?: string) => Promise<ApiResult<SupplierDTO[]>>;
    getById: (id: number) => Promise<ApiResult<SupplierDTO>>;
    create: (payload: unknown) => Promise<ApiResult<SupplierDTO>>;
    update: (payload: unknown) => Promise<ApiResult<SupplierDTO>>;
    toggleActive: (id: number, isActive: boolean) => Promise<ApiResult<SupplierDTO>>;
  };
  invoices: {
    list: (filter?: unknown) => Promise<ApiResult<SalesInvoiceDTO[]>>;
    getById: (id: number) => Promise<ApiResult<SalesInvoiceDTO>>;
    save: (payload: unknown) => Promise<ApiResult<SalesInvoiceDTO>>;
    cancel: (payload: unknown) => Promise<ApiResult<SalesInvoiceDTO>>;
    deleteDraft: (id: number) => Promise<ApiResult<{ deleted: boolean }>>;
    exportPdf: (id: number) => Promise<ApiResult<{ filePath: string | null }>>;
    print: (id: number) => Promise<ApiResult<{ printed: boolean }>>;
  };
  purchases: {
    list: (filter?: unknown) => Promise<ApiResult<PurchaseDTO[]>>;
    getById: (id: number) => Promise<ApiResult<PurchaseDTO>>;
    save: (payload: unknown) => Promise<ApiResult<PurchaseDTO>>;
    cancel: (payload: unknown) => Promise<ApiResult<PurchaseDTO>>;
    deleteDraft: (id: number) => Promise<ApiResult<{ deleted: boolean }>>;
  };
  payments: {
    list: (filter?: unknown) => Promise<ApiResult<PaymentDTO[]>>;
    create: (payload: unknown) => Promise<ApiResult<PaymentDTO>>;
    voidPayment: (payload: unknown) => Promise<ApiResult<PaymentDTO>>;
  };
  expenses: {
    list: (filter?: unknown) => Promise<ApiResult<ExpenseDTO[]>>;
    create: (payload: unknown) => Promise<ApiResult<ExpenseDTO>>;
    voidExpense: (payload: unknown) => Promise<ApiResult<ExpenseDTO>>;
  };
  dashboard: {
    getSummary: () => Promise<ApiResult<DashboardSummaryDTO>>;
  };
  reports: {
    sales: (range: unknown) => Promise<ApiResult<SalesReportDTO>>;
    purchases: (range: unknown) => Promise<ApiResult<PurchaseReportDTO>>;
    stock: () => Promise<ApiResult<StockReportDTO>>;
    gst: (range: unknown) => Promise<ApiResult<GstReportDTO>>;
    profitLoss: (range: unknown) => Promise<ApiResult<ProfitLossReportDTO>>;
    exportCsv: (payload: unknown) => Promise<ApiResult<{ filePath: string | null }>>;
    exportPdf: (payload: unknown) => Promise<ApiResult<{ filePath: string | null }>>;
  };
  backup: {
    list: () => Promise<ApiResult<BackupLogDTO[]>>;
    createNow: (notes?: string) => Promise<ApiResult<BackupLogDTO>>;
    exportToPath: () => Promise<ApiResult<{ filePath: string | null }>>;
    restoreFromFile: (filePath?: string) => Promise<ApiResult<{ restoredFrom: string; preRestoreBackup: string }>>;
    openBackupsFolder: () => Promise<ApiResult<{ opened: boolean }>>;
  };
}
