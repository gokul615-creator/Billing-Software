import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Edit2,
  Eye,
  FileDown,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  Store,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  extractStateCodeFromGstin,
  GST_RATE_SLABS,
  INDIAN_STATES,
  PaymentMode,
} from '@shared/constants/gst';
import { hasPermission } from '@shared/constants/permissions';
import {
  AuthUserDTO,
  BusinessSettingsDTO,
  CustomerDTO,
  ProductDTO,
  SalesInvoiceDTO,
} from '@shared/types/api';
import {
  amountInWordsINR,
  formatINR,
  paiseToDecimalString,
  rupeesToPaise,
} from '@shared/utils/currency';
import {
  calculateDocumentTotals,
  calculateLinesWithExtraDiscount,
  determineSupplyType,
  formatGstRate,
  GstMode,
  PriceType,
  SupplyType,
} from '@shared/utils/gst';
import { formatQty, milliToQty, qtyToMilli } from '@shared/utils/quantity';
import { GarudaLogo } from '../components/common/GarudaLogo';
import { SearchInput } from '../components/common/SearchInput';
import { Badge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DateInput } from '../components/ui/DateInput';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Input } from '../components/ui/Input';
import { LoadingState } from '../components/ui/LoadingState';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Select } from '../components/ui/Select';
import { SortableHeader, SortDirection } from '../components/ui/SortableHeader';
import { useToast } from '../hooks/useToast';
import { formatDateDDMMYYYY, formatLocalDateInput, unwrapApi } from '../lib/api';

interface InvoiceLineDraft {
  lineId: string;
  productId: number;
  qtyStr: string;
  unitPriceStr: string;
  discountPctStr: string;
  gstBps: number;
  gstMode: GstMode;
  isPriceOverridden: boolean;
  priceSetByAdmin?: boolean;
}

let invoiceLineSeq = 1;
const nextInvoiceLineId = () => `inv-line-${invoiceLineSeq++}`;

const getListPricePaise = (prod: ProductDTO, pType: PriceType): number | null =>
  pType === 'RETAIL' ? prod.retailPricePaise : prod.wholesalePricePaise;

const getListGstMode = (prod: ProductDTO, pType: PriceType): GstMode =>
  pType === 'RETAIL' ? prod.retailGstMode : prod.wholesaleGstMode;

const formatPriceTypeLabel = (pType: PriceType): string =>
  pType === 'RETAIL' ? 'Retail' : 'Wholesale';

type BillPaymentChoice = 'PAID' | 'PARTIAL' | 'UNPAID';
type BillingView = 'workbench' | 'history';

const COMPACT_PAYMENT_MODES: Array<{ value: PaymentMode; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank' },
  { value: 'CARD', label: 'Card' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'OTHER', label: 'Other' },
];

interface BillingPageProps {
  currentUser: AuthUserDTO;
  isVisible?: boolean;
  openNewOnMount?: boolean;
  onConsumedOpenNew?: () => void;
}

export const BillingPage: React.FC<BillingPageProps> = ({
  currentUser,
  isVisible = true,
  openNewOnMount,
  onConsumedOpenNew,
}) => {
  const canApplyDiscount = hasPermission(currentUser.role, 'billing.applyDiscount');
  const isAdminUser = hasPermission(currentUser.role, 'settings.manage');
  const toast = useToast();

  const [invoices, setInvoices] = useState<SalesInvoiceDTO[]>([]);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [settings, setSettings] = useState<BusinessSettingsDTO | null>(null);
  const canOverridePrice = isAdminUser || Boolean(settings?.allowEmployeePriceOverride);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Switch seamlessly between Invoice History & Bill Workbench without losing unfinished bill state
  const [activeView, setActiveView] = useState<BillingView>('workbench');

  // History filters & sorting (stored as YYYY-MM-DD, displayed as DD/MM/YYYY)
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [priceTypeFilter, setPriceTypeFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState<'invoiceNumber' | 'invoiceDate' | 'customerName' | 'grandTotalPaise' | 'balancePaise'>('invoiceDate');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  // Workbench / Bill Creator persistent state
  const [editingDraftId, setEditingDraftId] = useState<number | undefined>(undefined);
  const [isDirtyBill, setIsDirtyBill] = useState(false);
  const [priceType, setPriceType] = useState<PriceType>('WHOLESALE');
  const [pendingCustomerPricePrompt, setPendingCustomerPricePrompt] = useState<{
    customerName: string;
    nextPriceType: PriceType;
  } | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => formatLocalDateInput());
  const [invoiceDateValid, setInvoiceDateValid] = useState(true);
  const [dueDate, setDueDate] = useState('');
  const [dueDateValid, setDueDateValid] = useState(true);
  const [supplyTypeOverride, setSupplyTypeOverride] = useState<SupplyType>('INTRA_STATE');
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [highlightedProductIdx, setHighlightedProductIdx] = useState(0);
  const [extraDiscountStr, setExtraDiscountStr] = useState('0');
  const [notes, setNotes] = useState('');
  const [paymentChoice, setPaymentChoice] = useState<BillPaymentChoice>('PAID');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('CASH');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);

  const initializedBillRef = useRef(false);
  const prevVisibleRef = useRef(isVisible);
  const productSearchInputRef = useRef<HTMLInputElement>(null);

  // Confirmation before clearing unfinished bill when New Bill is clicked
  const [confirmNewBillOpen, setConfirmNewBillOpen] = useState(false);

  // Quick Add Customer inside Billing
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustEmail, setQuickCustEmail] = useState('');
  const [quickCustAddress, setQuickCustAddress] = useState('');
  const [quickCustGstin, setQuickCustGstin] = useState('');
  const [quickCustStateCode, setQuickCustStateCode] = useState('33');
  const [quickCustDefaultPriceType, setQuickCustDefaultPriceType] =
    useState<PriceType>('WHOLESALE');
  const [quickCustOpeningStr, setQuickCustOpeningStr] = useState('0');
  const [quickCustError, setQuickCustError] = useState<string | null>(null);
  const [quickCustSaving, setQuickCustSaving] = useState(false);

  // Modals
  const [previewInvoice, setPreviewInvoice] = useState<SalesInvoiceDTO | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SalesInvoiceDTO | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [invs, custs, prods, sett] = await Promise.all([
        unwrapApi(
          window.api.invoices.list({
            search: search || undefined,
            status: (statusFilter || undefined) as 'DRAFT' | 'FINALIZED' | 'CANCELLED' | undefined,
            paymentStatus: (paymentFilter || undefined) as
              | 'UNPAID'
              | 'PARTIAL'
              | 'PAID'
              | undefined,
            priceType: (priceTypeFilter || undefined) as PriceType | undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          }),
        ),
        unwrapApi(window.api.customers.list()),
        unwrapApi(window.api.products.list()),
        unwrapApi(window.api.settings.get()),
      ]);
      const activeCusts = custs.filter((c) => c.isActive);
      const activeProds = prods.filter((p) => p.isActive);
      setInvoices(invs);
      setCustomers(activeCusts);
      setProducts(activeProds);
      setSettings(sett);
      return { custs: activeCusts, prods: activeProds, sett };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load sales data';
      setLoadError(msg);
      toast.error('Failed to load invoices', msg);
      return null;
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, paymentFilter, priceTypeFilter, fromDate, toDate, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 150);
    return () => clearTimeout(t);
  }, [loadAll]);

  // Refresh master lists quietly when returning to Billing without disturbing unfinished lines
  useEffect(() => {
    if (isVisible && !prevVisibleRef.current) {
      void loadAll();
    }
    prevVisibleRef.current = isVisible;
  }, [isVisible, loadAll]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const resetToFreshBill = useCallback(
    (custList = customers, prodList = products, sett = settings) => {
      const firstCust = custList[0];
      const initPriceType: PriceType = firstCust?.defaultPriceType ?? 'WHOLESALE';
      const firstProd =
        prodList.find((p) => {
          const lp = getListPricePaise(p, initPriceType);
          return p.stockMilli > 0 && lp !== null && lp > 0;
        }) ??
        prodList.find((p) => {
          const lp = getListPricePaise(p, initPriceType);
          return lp !== null && lp > 0;
        });
      setEditingDraftId(undefined);
      setIsDirtyBill(false);
      setPriceType(initPriceType);
      setPendingCustomerPricePrompt(null);
      setCustomerId(firstCust ? String(firstCust.id) : '');
      setCustomerSearch('');
      setInvoiceDate(formatLocalDateInput());
      setInvoiceDateValid(true);
      setDueDate('');
      setDueDateValid(true);
      setSupplyTypeOverride(determineSupplyType(sett?.stateCode, firstCust?.stateCode));
      setLines(
        firstProd
          ? [
              {
                lineId: nextInvoiceLineId(),
                productId: firstProd.id,
                qtyStr: '1',
                unitPriceStr: paiseToDecimalString(getListPricePaise(firstProd, initPriceType) ?? 0),
                discountPctStr: '0',
                gstBps: firstProd.gstBps,
                gstMode: getListGstMode(firstProd, initPriceType),
                isPriceOverridden: false,
                priceSetByAdmin: false,
              },
            ]
          : [],
      );
      setProductSearch('');
      setHighlightedProductIdx(0);
      setExtraDiscountStr('0');
      setNotes('');
      setPaymentChoice('PAID');
      setPayAmountStr('');
      setPayMode('CASH');
      setPayRef('');
    },
    [customers, products, settings],
  );

  useEffect(() => {
    if (!loading && settings && !initializedBillRef.current) {
      initializedBillRef.current = true;
      resetToFreshBill(customers, products, settings);
    }
  }, [loading, settings, customers, products, resetToFreshBill]);

  const startFreshBillAndFocus = useCallback(() => {
    if (products.length === 0) {
      toast.info('Add products first', 'Add at least one active product before creating a bill.');
      return;
    }
    initializedBillRef.current = true;
    resetToFreshBill(customers, products, settings);
    setActiveView('workbench');
    window.setTimeout(() => productSearchInputRef.current?.focus(), 60);
  }, [products, customers, settings, resetToFreshBill, toast]);

  // Safe New Bill request (never silently discards an unfinished bill)
  const requestNewBill = useCallback(() => {
    if (products.length === 0) {
      toast.info('Add products first', 'Add at least one active product before creating a bill.');
      return;
    }
    if (isDirtyBill || editingDraftId !== undefined) {
      setConfirmNewBillOpen(true);
      return;
    }
    startFreshBillAndFocus();
  }, [products.length, isDirtyBill, editingDraftId, startFreshBillAndFocus, toast]);

  useEffect(() => {
    if (openNewOnMount && !loading && settings) {
      requestNewBill();
      onConsumedOpenNew?.();
    }
  }, [openNewOnMount, loading, settings, requestNewBill, onConsumedOpenNew]);

  const openDraftEditor = (inv: SalesInvoiceDTO) => {
    initializedBillRef.current = true;
    setEditingDraftId(inv.id);
    setIsDirtyBill(true);
    setPriceType(inv.priceType ?? 'WHOLESALE');
    setPendingCustomerPricePrompt(null);
    setCustomerId(String(inv.customerId));
    setCustomerSearch('');
    setInvoiceDate(inv.invoiceDate.slice(0, 10));
    setInvoiceDateValid(true);
    setDueDate(inv.dueDate ? inv.dueDate.slice(0, 10) : '');
    setDueDateValid(true);
    setSupplyTypeOverride(inv.supplyType);
    setLines(
      inv.items.map((item) => ({
        lineId: nextInvoiceLineId(),
        productId: item.productId,
        qtyStr: String(milliToQty(item.qtyMilli)),
        unitPriceStr: paiseToDecimalString(item.unitPricePaise),
        discountPctStr: canApplyDiscount ? String(item.discountBps / 100) : '0',
        gstBps: item.gstBps,
        gstMode: item.gstModeSnapshot ?? 'EXCLUSIVE',
        isPriceOverridden: item.isPriceOverridden,
        priceSetByAdmin: !canOverridePrice && item.isPriceOverridden,
      })),
    );
    setProductSearch('');
    setHighlightedProductIdx(0);
    setExtraDiscountStr(
      canApplyDiscount && inv.discountPaise > 0 ? paiseToDecimalString(inv.discountPaise) : '0',
    );
    setNotes(inv.notes);
    setPaymentChoice('UNPAID');
    setPayAmountStr('');
    setActiveView('workbench');
  };

  const applyPriceTypeSwitch = useCallback(
    (nextType: PriceType, silent = false) => {
      let rePricedCount = 0;
      let missingCount = 0;

      setPriceType(nextType);
      setLines((prev) =>
        prev.map((row) => {
          if (row.isPriceOverridden) {
            return row;
          }
          const prod = productMap.get(row.productId);
          if (!prod) return row;
          const nextMode = getListGstMode(prod, nextType);
          const listPrice = getListPricePaise(prod, nextType);
          if (listPrice !== null && listPrice > 0) {
            rePricedCount += 1;
            return {
              ...row,
              unitPriceStr: paiseToDecimalString(listPrice),
              gstMode: nextMode,
              isPriceOverridden: false,
              priceSetByAdmin: false,
            };
          }
          missingCount += 1;
          return {
            ...row,
            unitPriceStr: '',
            gstMode: nextMode,
            isPriceOverridden: false,
            priceSetByAdmin: false,
          };
        }),
      );

      if (!silent) {
        const label = formatPriceTypeLabel(nextType);
        if (rePricedCount > 0 && missingCount === 0) {
          toast.info(
            `${rePricedCount} line${rePricedCount === 1 ? '' : 's'} re-priced to ${label}`,
          );
        } else if (missingCount > 0) {
          toast.error(
            `Missing ${label} price on ${missingCount} item${missingCount === 1 ? '' : 's'}`,
            `Set the ${label} price in Products or remove blocked lines before saving.`,
          );
        } else if (lines.length > 0) {
          toast.info(`Switched to ${label}`, 'Manual price overrides were preserved.');
        }
      }
    },
    [productMap, lines.length, toast],
  );

  const applyCustomerSelection = (cust: CustomerDTO, settOverride?: BusinessSettingsDTO | null) => {
    const effSettings = settOverride ?? settings;
    setCustomerId(String(cust.id));
    setIsDirtyBill(true);
    setSupplyTypeOverride(determineSupplyType(effSettings?.stateCode, cust.stateCode));
    const custPriceType = cust.defaultPriceType ?? 'WHOLESALE';
    if (custPriceType !== priceType) {
      if (lines.length > 0) {
        setPendingCustomerPricePrompt({
          customerName: cust.name,
          nextPriceType: custPriceType,
        });
      } else {
        applyPriceTypeSwitch(custPriceType, true);
      }
    }
  };

  const handleCustomerChange = (newId: string) => {
    setCustomerId(newId);
    setIsDirtyBill(true);
    const cust = customers.find((c) => c.id === Number(newId));
    if (cust) {
      applyCustomerSelection(cust);
    }
  };

  const handleSelectWalkInRetail = async () => {
    try {
      const [walkIn, freshSettings] = await Promise.all([
        unwrapApi(window.api.customers.ensureWalkInRetail()),
        unwrapApi(window.api.settings.get()),
      ]);
      setSettings(freshSettings);
      setCustomers((prev) =>
        prev.some((c) => c.id === walkIn.id)
          ? prev.map((c) => (c.id === walkIn.id ? walkIn : c))
          : [walkIn, ...prev],
      );
      setCustomerSearch('');
      applyCustomerSelection(walkIn, freshSettings);
    } catch (err) {
      toast.error('Walk-in customer unavailable', err instanceof Error ? err.message : undefined);
    }
  };

  const computedLines = calculateLinesWithExtraDiscount(
    lines.map((l) => ({
      qtyMilli: qtyToMilli(l.qtyStr || '0'),
      unitPricePaise: rupeesToPaise(l.unitPriceStr || '0'),
      discountBps: canApplyDiscount ? Math.round((Number(l.discountPctStr) || 0) * 100) : 0,
      gstBps: l.gstBps,
      supplyType: supplyTypeOverride,
      gstMode: l.gstMode,
    })),
    canApplyDiscount ? rupeesToPaise(extraDiscountStr || '0') : 0,
  );

  const docTotals = calculateDocumentTotals(computedLines, settings?.enableRoundOff ?? true);

  const effectivePaidPaise =
    paymentChoice === 'PAID'
      ? docTotals.grandTotalPaise
      : paymentChoice === 'PARTIAL'
        ? rupeesToPaise(payAmountStr || '0')
        : 0;

  const balanceDuePaise = Math.max(0, docTotals.grandTotalPaise - effectivePaidPaise);

  const filteredQuickProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
      .slice(0, 7);
  }, [productSearch, products]);

  useEffect(() => {
    setHighlightedProductIdx(0);
  }, [productSearch]);

  const addProductLine = (prod: ProductDTO, focusQty = false) => {
    const newLineId = nextInvoiceLineId();
    const listPrice = getListPricePaise(prod, priceType);
    const gstMode = getListGstMode(prod, priceType);
    const priceLabel = formatPriceTypeLabel(priceType);
    setLines((prev) => [
      ...prev,
      {
        lineId: newLineId,
        productId: prod.id,
        qtyStr: '1',
        unitPriceStr: listPrice !== null && listPrice > 0 ? paiseToDecimalString(listPrice) : '',
        discountPctStr: '0',
        gstBps: prod.gstBps,
        gstMode,
        isPriceOverridden: false,
        priceSetByAdmin: false,
      },
    ]);
    setIsDirtyBill(true);
    setProductSearch('');
    setHighlightedProductIdx(0);
    if (listPrice === null || listPrice <= 0) {
      toast.error(
        `Missing ${priceLabel} price`,
        `${prod.name} does not have a ${priceLabel} price set yet. Set it in Products before saving.`,
      );
    }
    if (focusQty) {
      window.setTimeout(() => {
        const qtyInput = document.querySelector<HTMLInputElement>(
          `input[data-bill-qty-line-id="${newLineId}"]`,
        );
        qtyInput?.focus();
        qtyInput?.select();
      }, 20);
    }
  };

  // Prevent accidental Enter submission anywhere in the Bill Workbench
  const preventEnterSubmit: React.KeyboardEventHandler<HTMLInputElement | HTMLSelectElement> = (
    e,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
    }
  };

  const handleProductSearchKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.key === 'ArrowDown' && filteredQuickProducts.length > 0) {
      e.preventDefault();
      setHighlightedProductIdx((i) => Math.min(filteredQuickProducts.length - 1, i + 1));
    } else if (e.key === 'ArrowUp' && filteredQuickProducts.length > 0) {
      e.preventDefault();
      setHighlightedProductIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredQuickProducts[highlightedProductIdx] ?? filteredQuickProducts[0];
      if (target) {
        addProductLine(target, true);
      }
    } else if (e.key === 'Escape' && productSearch) {
      e.preventDefault();
      setProductSearch('');
    }
  };

  const openQuickCustomerModal = () => {
    setQuickCustError(null);
    setQuickCustStateCode(settings?.stateCode || '33');
    setQuickCustDefaultPriceType(priceType);
    setQuickCustOpen(true);
  };

  const handleQuickCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickCustSaving) return;

    const trimmedName = quickCustName.trim();
    const trimmedPhone = quickCustPhone.trim();
    const trimmedEmail = quickCustEmail.trim();
    const trimmedGstin = quickCustGstin.trim().toUpperCase();

    if (trimmedName.length < 2) {
      setQuickCustError('Customer name is required (at least 2 characters).');
      return;
    }
    if (trimmedPhone && !/^[0-9+\-\s()]{7,20}$/.test(trimmedPhone)) {
      setQuickCustError('Enter a valid phone number (7–20 digits).');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setQuickCustError('Enter a valid email address.');
      return;
    }
    if (
      trimmedGstin &&
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(trimmedGstin)
    ) {
      setQuickCustError('Invalid 15-character GSTIN format (e.g. 33ABCDE1234F1Z5).');
      return;
    }

    setQuickCustError(null);
    setQuickCustSaving(true);
    try {
      const stateName = INDIAN_STATES.find((s) => s.code === quickCustStateCode)?.name ?? '';
      const created = await unwrapApi(
        window.api.customers.create({
          name: trimmedName,
          contactPerson: '',
          phone: trimmedPhone,
          email: trimmedEmail,
          gstin: trimmedGstin,
          address: quickCustAddress.trim(),
          city: '',
          stateName,
          stateCode: quickCustStateCode,
          pincode: '',
          defaultPriceType: quickCustDefaultPriceType,
          openingBalancePaise: rupeesToPaise(quickCustOpeningStr || '0'),
          creditLimitPaise: null,
          notes: '',
        }),
      );
      setCustomers((prev) => [created, ...prev]);
      setCustomerSearch('');
      applyCustomerSelection(created);
      setQuickCustOpen(false);
      setQuickCustName('');
      setQuickCustPhone('');
      setQuickCustEmail('');
      setQuickCustAddress('');
      setQuickCustGstin('');
      setQuickCustDefaultPriceType(priceType);
      setQuickCustOpeningStr('0');
      setQuickCustError(null);
      toast.success('Customer added & selected', `${created.name} is now selected on this bill.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save customer';
      setQuickCustError(msg);
      toast.error('Failed to add customer', msg);
    } finally {
      setQuickCustSaving(false);
    }
  };

  const filteredCustomersForSelect = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.gstin.toLowerCase().includes(q),
    );
  }, [customerSearch, customers]);

  const sortedInvoices = useMemo(() => {
    const copy = [...invoices];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'invoiceNumber') cmp = a.invoiceNumber.localeCompare(b.invoiceNumber);
      else if (sortBy === 'customerName') cmp = a.customerName.localeCompare(b.customerName);
      else if (sortBy === 'grandTotalPaise') cmp = a.grandTotalPaise - b.grandTotalPaise;
      else if (sortBy === 'balancePaise') cmp = a.balancePaise - b.balancePaise;
      else cmp = a.invoiceDate.localeCompare(b.invoiceDate);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [invoices, sortBy, sortDir]);

  const toggleHistorySort = (col: typeof sortBy) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'invoiceDate' || col === 'grandTotalPaise' ? 'desc' : 'asc');
    }
  };

  const hasHistoryFilters = Boolean(
    search || statusFilter || paymentFilter || priceTypeFilter || fromDate || toDate,
  );

  const handleSaveRef = useRef<(finalize: boolean, printAfterSave?: boolean) => Promise<void>>(
    async () => {},
  );

  const handleSave = async (finalize: boolean, printAfterSave = false) => {
    if (saving) return;
    if (!invoiceDateValid || !dueDateValid) {
      toast.error('Invalid date', 'Fix the highlighted DD/MM/YYYY date field before saving.');
      return;
    }
    if (!customerId) {
      toast.error('Select a customer', 'Choose an existing customer or add a new one.');
      return;
    }
    if (lines.length === 0) {
      toast.error('Add products', 'Add at least one product line before saving.');
      return;
    }

    const priceLabel = formatPriceTypeLabel(priceType);
    const missingLine = lines.find((l) => {
      const prod = productMap.get(l.productId);
      const listPrice = prod ? getListPricePaise(prod, priceType) : null;
      const missingList = listPrice === null || listPrice <= 0;
      const enteredPaise = rupeesToPaise(l.unitPriceStr || '0');
      if (l.isPriceOverridden) {
        return enteredPaise <= 0 || (!canOverridePrice && !l.priceSetByAdmin);
      }
      return missingList || enteredPaise <= 0;
    });
    if (missingLine) {
      const missingProd = productMap.get(missingLine.productId);
      toast.error(
        `Missing ${priceLabel} price`,
        `${missingProd?.name ?? 'Selected product'} has no ${priceLabel} price set. Set its ${priceLabel} price in Products or remove that line.`,
      );
      return;
    }

    if (finalize && paymentChoice === 'PARTIAL' && effectivePaidPaise <= 0) {
      toast.error('Enter partial amount', 'Enter the amount received or switch to Credit (Unpaid).');
      return;
    }

    setSaving(true);
    try {
      const saved = await unwrapApi(
        window.api.invoices.save({
          id: editingDraftId,
          customerId: Number(customerId),
          invoiceDate,
          dueDate: dueDate || null,
          priceType,
          supplyType: supplyTypeOverride,
          finalize,
          extraDiscountPaise: canApplyDiscount ? rupeesToPaise(extraDiscountStr || '0') : 0,
          notes,
          terms: settings?.defaultTerms ?? '',
          items: lines.map((l) => ({
            productId: l.productId,
            qtyMilli: qtyToMilli(l.qtyStr || '0'),
            unitPricePaise: rupeesToPaise(l.unitPriceStr || '0'),
            gstMode: l.gstMode,
            isPriceOverridden: l.isPriceOverridden,
            discountBps: canApplyDiscount ? Math.round((Number(l.discountPctStr) || 0) * 100) : 0,
            discountPaise: 0,
            gstBps: l.gstBps,
          })),
          initialPayment:
            finalize && effectivePaidPaise > 0
              ? {
                  amountPaise: effectivePaidPaise,
                  paymentMode: payMode,
                  referenceNo: payRef,
                  notes: '',
                }
              : undefined,
        }),
      );
      toast.success(finalize ? `Invoice ${saved.invoiceNumber} created` : 'Draft saved');
      const fresh = await loadAll();
      if (finalize) {
        resetToFreshBill(
          fresh?.custs ?? customers,
          fresh?.prods ?? products,
          fresh?.sett ?? settings,
        );
        if (printAfterSave) {
          try {
            await unwrapApi(window.api.invoices.print(saved.id));
          } catch (printErr) {
            toast.error(
              'Invoice saved, print failed',
              printErr instanceof Error ? printErr.message : undefined,
            );
          }
        }
        setPreviewInvoice(saved);
      } else {
        setEditingDraftId(saved.id);
        setIsDirtyBill(false);
      }
    } catch (err) {
      toast.error('Invoice error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };
  handleSaveRef.current = handleSave;

  useEffect(() => {
    if (!isVisible || activeView !== 'workbench') return;
    const onSaveShortcut = () => {
      void handleSaveRef.current(false, false);
    };
    window.addEventListener('garuda:save-shortcut', onSaveShortcut);
    return () => window.removeEventListener('garuda:save-shortcut', onSaveShortcut);
  }, [isVisible, activeView]);

  const handleExportPdf = async (id: number) => {
    try {
      const res = await unwrapApi(window.api.invoices.exportPdf(id));
      if (res.filePath) {
        toast.success('PDF saved', res.filePath);
      }
    } catch (err) {
      toast.error('PDF export failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handlePrint = async (id: number) => {
    try {
      await unwrapApi(window.api.invoices.print(id));
    } catch (err) {
      toast.error('Print failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCancelInvoice = async (reason?: string) => {
    if (!cancelTarget || !reason) return;
    await unwrapApi(window.api.invoices.cancel({ id: cancelTarget.id, reason }));
    toast.success('Invoice cancelled and stock restored');
    setCancelTarget(null);
    await loadAll();
  };

  const handleDeleteDraft = async (id: number) => {
    try {
      await unwrapApi(window.api.invoices.deleteDraft(id));
      if (editingDraftId === id) {
        resetToFreshBill(customers, products, settings);
      }
      toast.success('Draft deleted');
      await loadAll();
    } catch (err) {
      toast.error('Cannot delete draft', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Sales & Billing"
        subtitle="Create GST bills quickly, save drafts, record partial or full payments, and print A4 invoices."
        actions={
          <SegmentedControl
            ariaLabel="Billing view switcher"
            value={activeView}
            onChange={setActiveView}
            options={[
              {
                value: 'workbench',
                label: 'Create Bill',
                badge:
                  activeView === 'history' && (isDirtyBill || editingDraftId !== undefined)
                    ? 'Draft'
                    : undefined,
              },
              {
                value: 'history',
                label: 'Invoice History',
                badge: invoices.length,
              },
            ]}
          />
        }
      />

      {activeView === 'workbench' ? (
        loading && !settings ? (
          <Card>
            <LoadingState label="Preparing billing workspace..." />
          </Card>
        ) : loadError && !settings ? (
          <ErrorState message={loadError} onRetry={loadAll} />
        ) : products.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Receipt strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              title="No active products available"
              description="Add at least one active product in the Products section before creating a sales bill."
            />
          </Card>
        ) : (
          <div className="flex flex-col items-start gap-4 lg:flex-row">
            {/* Left Column: Customer & Product Search, Bill Items, Notes */}
            <div className="w-full min-w-0 flex-1 space-y-4">
              {/* Customer, Dates & Product Search Card */}
              <Card className="p-4">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-olive-border bg-olive-pale/70 px-3 py-2">
                    <div className="flex items-center gap-3">
                      <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-dark">
                        Price List
                      </span>
                      <SegmentedControl
                        ariaLabel="Bill price list"
                        value={priceType}
                        onChange={(val) => {
                          if (val !== priceType) {
                            setIsDirtyBill(true);
                            applyPriceTypeSwitch(val);
                          }
                        }}
                        options={[
                          { value: 'RETAIL', label: 'Retail' },
                          { value: 'WHOLESALE', label: 'Wholesale' },
                        ]}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={
                        <Store strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />
                      }
                      onClick={() => void handleSelectWalkInRetail()}
                      title="Pick Walk-in Retail Customer (Intra-State, no GSTIN needed)"
                    >
                      Walk-in / Retail
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                    <div className="md:col-span-3">
                      <SearchInput
                        label="Search Customer"
                        value={customerSearch}
                        onChange={setCustomerSearch}
                        onKeyDown={preventEnterSubmit}
                        placeholder="Name / phone..."
                        ariaLabel="Search Customer"
                      />
                    </div>
                    <div className="flex items-end gap-2 md:col-span-9">
                      <div className="min-w-0 flex-1">
                        <Select
                          label="Customer"
                          required
                          value={customerId}
                          onChange={(e) => handleCustomerChange(e.target.value)}
                          onKeyDown={preventEnterSubmit}
                        >
                          <option value="">
                            {filteredCustomersForSelect.length === 0
                              ? 'No matching customers — click Add New'
                              : 'Select customer...'}
                          </option>
                          {filteredCustomersForSelect.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} [{c.defaultPriceType === 'RETAIL' ? 'Retail' : 'Wholesale'}]
                              {c.phone ? ` • ${c.phone}` : ''}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        icon={
                          <UserPlus
                            strokeWidth={1.75}
                            className="h-[18px] w-[18px] text-olive-primary"
                          />
                        }
                        onClick={openQuickCustomerModal}
                        title="Add New Customer"
                      >
                        Add New
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <DateInput
                        label="Invoice Date"
                        required
                        value={invoiceDate}
                        onValidityChange={setInvoiceDateValid}
                        onChange={(iso) => {
                          setInvoiceDate(iso);
                          setIsDirtyBill(true);
                        }}
                        onKeyDown={preventEnterSubmit}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <DateInput
                        label="Due Date"
                        value={dueDate}
                        onValidityChange={setDueDateValid}
                        onChange={(iso) => {
                          setDueDate(iso);
                          setIsDirtyBill(true);
                        }}
                        onKeyDown={preventEnterSubmit}
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <Select
                        label="GST Supply Type"
                        value={supplyTypeOverride}
                        onChange={(e) => {
                          setSupplyTypeOverride(e.target.value as SupplyType);
                          setIsDirtyBill(true);
                        }}
                        onKeyDown={preventEnterSubmit}
                      >
                        <option value="INTRA_STATE">Intra-State (CGST + SGST)</option>
                        <option value="INTER_STATE">Inter-State (IGST)</option>
                      </Select>
                    </div>
                  </div>
                </div>

                {/* Quick Product Search */}
                <div className="relative mt-3 border-t border-olive-border pt-3">
                  <SearchInput
                    inputRef={productSearchInputRef}
                    value={productSearch}
                    onChange={setProductSearch}
                    onKeyDown={handleProductSearchKeyDown}
                    placeholder="Quick add product: type product name or code and press Enter to add..."
                    ariaLabel="Quick add product"
                  />
                  {filteredQuickProducts.length > 0 && (
                    <div
                      role="listbox"
                      className="absolute left-0 right-0 top-[54px] z-30 max-h-72 overflow-y-auto rounded-[8px] border border-olive-border bg-white shadow-lg"
                    >
                      {filteredQuickProducts.map((p, idx) => {
                        const listPrice = getListPricePaise(p, priceType);
                        const listMode = getListGstMode(p, priceType);
                        const priceMissing = listPrice === null || listPrice <= 0;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            role="option"
                            aria-selected={idx === highlightedProductIdx}
                            onClick={() => addProductLine(p, true)}
                            className={`flex w-full items-center justify-between border-b border-olive-border/70 px-4 py-2.5 text-left text-[14px] last:border-b-0 ${
                              idx === highlightedProductIdx
                                ? 'bg-olive-pale text-olive-ink'
                                : 'hover:bg-olive-pale/60'
                            }`}
                          >
                            <div className="min-w-0 pr-4">
                              <span className="font-semibold text-olive-ink">{p.name}</span>
                              <span className="ml-2 font-mono text-[12px] text-olive-muted">{p.sku}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-4 tabular-nums">
                              <span className="text-[12px] text-olive-muted">
                                Stock: {formatQty(p.stockMilli, p.unit)}
                              </span>
                              {priceMissing ? (
                                <span className="text-[12px] font-semibold text-olive-danger">
                                  No {formatPriceTypeLabel(priceType)} price
                                </span>
                              ) : (
                                <span className="font-semibold text-olive-primary">
                                  {formatINR(listPrice)} / {p.unit}{' '}
                                  <span className="text-[11px] font-normal text-olive-muted">
                                    ({listMode === 'INCLUSIVE' ? 'Incl.' : 'Excl.'})
                                  </span>
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Card>

              <Card
                title={editingDraftId ? 'Bill Items (Editing Draft)' : 'Bill Items'}
                subtitle="Tab moves across fields; Enter will not save the bill."
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                    onClick={() => {
                      const first =
                        products.find((p) => {
                          const lp = getListPricePaise(p, priceType);
                          return p.stockMilli > 0 && lp !== null && lp > 0;
                        }) ??
                        products.find((p) => {
                          const lp = getListPricePaise(p, priceType);
                          return lp !== null && lp > 0;
                        }) ??
                        products[0];
                      if (first) addProductLine(first, true);
                    }}
                  >
                    Add Line
                  </Button>
                }
              >
                {lines.length === 0 ? (
                  <EmptyState
                    icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                    title="No items on this bill"
                    description="Use the product search bar above or click Add Line to start adding wholesale items."
                    action={
                      <Button
                        variant="secondary"
                        onClick={() => {
                          const first =
                            products.find((p) => {
                              const lp = getListPricePaise(p, priceType);
                              return p.stockMilli > 0 && lp !== null && lp > 0;
                            }) ??
                            products.find((p) => {
                              const lp = getListPricePaise(p, priceType);
                              return lp !== null && lp > 0;
                            }) ??
                            products[0];
                          if (first) addProductLine(first, true);
                        }}
                      >
                        Add First Item
                      </Button>
                    }
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="ui-table table-fixed text-[13px]">
                      <thead>
                        <tr>
                          <th className="w-auto !px-3">Product</th>
                          <th className="w-[62px] whitespace-nowrap !px-1 text-right">Qty</th>
                          <th className="w-[92px] whitespace-nowrap !px-1 text-right">Rate (₹)</th>
                          {canApplyDiscount && (
                            <th className="w-[66px] whitespace-nowrap !px-1 text-right">Disc %</th>
                          )}
                          <th className="w-[72px] whitespace-nowrap !px-1">GST</th>
                          <th className="hidden w-[84px] whitespace-nowrap !px-2 text-right 2xl:table-cell">
                            Taxable
                          </th>
                          <th className="w-[84px] whitespace-nowrap !px-2.5 text-right">Total</th>
                          <th className="w-[32px] !px-0.5" aria-label="Remove item" />
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((line, idx) => {
                          const prod = productMap.get(line.productId);
                          const calc = computedLines[idx];
                          const listPricePaise = prod ? getListPricePaise(prod, priceType) : null;
                          const listMissing = listPricePaise === null || listPricePaise <= 0;
                          const linePriceMissingBlocked =
                            (line.isPriceOverridden && rupeesToPaise(line.unitPriceStr || '0') <= 0) ||
                            (!line.isPriceOverridden && listMissing);
                          const priceLabel = formatPriceTypeLabel(priceType);
                          const rateLockedByPermission = !canOverridePrice;
                          const exceedsStock =
                            !settings?.allowNegativeStock && prod
                              ? qtyToMilli(line.qtyStr || '0') > prod.stockMilli
                              : false;
                          return (
                            <tr key={line.lineId}>
                              <td className="!px-3 py-2 align-top">
                                <select
                                  aria-label={`Line ${idx + 1} product`}
                                  value={line.productId}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    const selected = productMap.get(Number(e.target.value));
                                    setIsDirtyBill(true);
                                    setLines((prev) =>
                                      prev.map((row, i) => {
                                        if (i !== idx || !selected) return row;
                                        const lp = getListPricePaise(selected, priceType);
                                        return {
                                          ...row,
                                          productId: selected.id,
                                          unitPriceStr:
                                            lp !== null && lp > 0
                                              ? paiseToDecimalString(lp)
                                              : '',
                                          gstBps: selected.gstBps,
                                          gstMode: getListGstMode(selected, priceType),
                                          isPriceOverridden: false,
                                          priceSetByAdmin: false,
                                        };
                                      }),
                                    );
                                  }}
                                  title={
                                    prod
                                      ? `${prod.name} (${prod.sku}) — Stock: ${formatQty(prod.stockMilli, prod.unit)}`
                                      : undefined
                                  }
                                  className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-2.5 text-[13px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                >
                                  {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} ({formatQty(p.stockMilli, p.unit)})
                                    </option>
                                  ))}
                                </select>
                                {linePriceMissingBlocked && (
                                  <p
                                    role="alert"
                                    className="mt-1 text-[12px] font-medium text-olive-danger"
                                  >
                                    {prod?.name ?? 'Item'} has no {priceLabel} price set. Set it in
                                    Products before billing on {priceLabel}.
                                  </p>
                                )}
                                {exceedsStock && (
                                  <p className="mt-1 text-[12px] font-medium text-olive-danger">
                                    Only {formatQty(prod?.stockMilli ?? 0, prod?.unit)} available
                                  </p>
                                )}
                              </td>
                              <td className="!px-1 py-2 align-top">
                                <input
                                  type="number"
                                  data-bill-qty-line-id={line.lineId}
                                  aria-label={`Line ${idx + 1} quantity`}
                                  step="0.001"
                                  min="0.001"
                                  value={line.qtyStr}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    setIsDirtyBill(true);
                                    setLines((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, qtyStr: e.target.value } : row,
                                      ),
                                    );
                                  }}
                                  className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-1.5 text-right text-[14px] tabular-nums text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                />
                              </td>
                              <td className="!px-1 py-2 align-top">
                                <input
                                  type="number"
                                  aria-label={`Line ${idx + 1} rate`}
                                  step="0.01"
                                  min="0"
                                  readOnly={rateLockedByPermission}
                                  disabled={rateLockedByPermission}
                                  title={
                                    rateLockedByPermission
                                      ? line.priceSetByAdmin
                                        ? 'Price set by Admin on this draft'
                                        : 'Line rate override is disabled for Employees'
                                      : undefined
                                  }
                                  value={line.unitPriceStr}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    if (rateLockedByPermission) return;
                                    const nextVal = e.target.value;
                                    const nextPaise = rupeesToPaise(nextVal || '0');
                                    const overridden =
                                      listPricePaise === null || listPricePaise <= 0
                                        ? true
                                        : nextPaise !== listPricePaise;
                                    setIsDirtyBill(true);
                                    setLines((prev) =>
                                      prev.map((row, i) =>
                                        i === idx
                                          ? {
                                              ...row,
                                              unitPriceStr: nextVal,
                                              isPriceOverridden: overridden,
                                              priceSetByAdmin: false,
                                            }
                                          : row,
                                      ),
                                    );
                                  }}
                                  className={`h-10 w-full rounded-[8px] border px-2 text-right text-[14px] tabular-nums focus:outline-none focus:ring-2 focus:ring-olive-light ${
                                    rateLockedByPermission
                                      ? 'cursor-not-allowed border-olive-border bg-olive-pale/70 text-olive-muted'
                                      : line.isPriceOverridden
                                        ? 'border-[#D9B664] bg-olive-warningBg/45 text-olive-ink focus:border-olive-primary'
                                        : 'border-olive-border bg-white text-olive-ink focus:border-olive-primary'
                                  }`}
                                />
                                <div className="mt-0.5 flex flex-wrap items-center justify-end gap-1">
                                  <span className="text-[10px] text-olive-muted">
                                    {line.gstMode === 'INCLUSIVE' ? 'Incl.' : 'Excl.'}
                                  </span>
                                  {line.priceSetByAdmin ? (
                                    <Badge tone="amber" className="!px-1.5 !py-0 !text-[10px]">
                                      Price set by Admin
                                    </Badge>
                                  ) : line.isPriceOverridden ? (
                                    <>
                                      <Badge tone="amber" className="!px-1.5 !py-0 !text-[10px]">
                                        Manual
                                      </Badge>
                                      {canOverridePrice && !listMissing && (
                                        <button
                                          type="button"
                                          title="Reset to list price"
                                          aria-label={`Reset line ${idx + 1} to list price`}
                                          onClick={() => {
                                            setIsDirtyBill(true);
                                            setLines((prev) =>
                                              prev.map((row, i) =>
                                                i === idx && listPricePaise !== null && prod
                                                  ? {
                                                      ...row,
                                                      unitPriceStr:
                                                        paiseToDecimalString(listPricePaise),
                                                      gstMode: getListGstMode(prod, priceType),
                                                      isPriceOverridden: false,
                                                      priceSetByAdmin: false,
                                                    }
                                                  : row,
                                              ),
                                            );
                                          }}
                                          className="inline-flex items-center gap-0.5 rounded px-1 text-[10px] font-semibold text-olive-primary hover:bg-olive-pale"
                                        >
                                          <RotateCcw className="h-3 w-3" />
                                          Reset
                                        </button>
                                      )}
                                    </>
                                  ) : null}
                                </div>
                              </td>
                              {canApplyDiscount && (
                                <td className="!px-1 py-2">
                                  <input
                                    type="number"
                                    aria-label={`Line ${idx + 1} discount percent`}
                                    step="0.1"
                                    min="0"
                                    max="100"
                                    value={line.discountPctStr}
                                    onKeyDown={preventEnterSubmit}
                                    onChange={(e) => {
                                      setIsDirtyBill(true);
                                      setLines((prev) =>
                                        prev.map((row, i) =>
                                          i === idx
                                            ? { ...row, discountPctStr: e.target.value }
                                            : row,
                                        ),
                                      );
                                    }}
                                    className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-1.5 text-right text-[14px] tabular-nums text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                  />
                                </td>
                              )}
                              <td className="!px-1 py-2">
                                <select
                                  aria-label={`Line ${idx + 1} GST rate`}
                                  value={line.gstBps}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    setIsDirtyBill(true);
                                    setLines((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, gstBps: Number(e.target.value) } : row,
                                      ),
                                    );
                                  }}
                                  className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-1.5 text-[13px] tabular-nums text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                >
                                  {GST_RATE_SLABS.map((g) => (
                                    <option key={g.bps} value={g.bps}>
                                      {formatGstRate(g.bps)}
                                    </option>
                                  ))}
                                </select>
                                <p className="mt-0.5 text-right text-[11px] tabular-nums text-olive-muted">
                                  {formatINR(calc?.totalTaxPaise ?? 0)}
                                </p>
                              </td>
                              <td className="hidden !px-2 py-2 text-right tabular-nums text-olive-muted 2xl:table-cell">
                                {formatINR(calc?.taxablePaise ?? 0)}
                              </td>
                              <td className="!px-2.5 py-2 text-right font-semibold tabular-nums text-olive-ink">
                                {formatINR(calc?.lineTotalPaise ?? 0)}
                              </td>
                              <td className="!px-0.5 py-2 text-center">
                                {lines.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsDirtyBill(true);
                                      setLines((prev) => prev.filter((_, i) => i !== idx));
                                    }}
                                    title={`Remove line ${idx + 1}`}
                                    aria-label={`Remove line ${idx + 1}`}
                                    className="rounded-[8px] p-1 text-olive-muted transition-colors hover:bg-[#FBEEEC] hover:text-olive-danger"
                                  >
                                    <Trash2 strokeWidth={1.75} className="h-[18px] w-[18px]" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {/* Notes Card */}
              <Card className="p-4">
                <Input
                  label="Remarks / Delivery Note (Optional)"
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    setIsDirtyBill(true);
                  }}
                  onKeyDown={preventEnterSubmit}
                  placeholder="Transport details, packing note, or delivery remarks..."
                />
              </Card>
            </div>

            {/* Right: Fixed Summary & Payment Panel (Balance Due visible without scrolling at 1366x768) */}
            <aside className="w-full shrink-0 lg:sticky lg:top-0 lg:w-[344px] xl:w-[380px]">
              <Card className="flex flex-col overflow-hidden">
                <div className="flex items-center justify-between border-b border-olive-border px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[16px] font-semibold text-olive-ink">
                      Bill Summary &amp; Payment
                    </h3>
                    <Badge tone={priceType === 'RETAIL' ? 'green' : 'olive'}>
                      {formatPriceTypeLabel(priceType)}
                    </Badge>
                  </div>
                  {editingDraftId && <Badge tone="slate">Draft #{editingDraftId}</Badge>}
                </div>

                {/* Financial Breakdown + Payment Controls */}
                <div className="space-y-2 px-4 py-2.5">
                  <div className="space-y-1 text-[13px]">
                    <div className="flex justify-between text-olive-muted">
                      <span>Subtotal</span>
                      <span className="tabular-nums text-olive-ink">
                        {formatINR(docTotals.subtotalPaise)}
                      </span>
                    </div>
                    {docTotals.inclusiveSubtotalPaise > 0 && (
                      <div className="flex justify-between text-[11px] text-olive-muted">
                        <span>
                          {docTotals.exclusiveSubtotalPaise > 0
                            ? 'Mixed (Incl. + Excl. GST)'
                            : 'Includes GST (extracted)'}
                        </span>
                        <span className="tabular-nums">
                          {formatINR(docTotals.inclusiveSubtotalPaise)} incl.
                        </span>
                      </div>
                    )}

                    {canApplyDiscount && (
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="billing-extra-discount"
                          className="text-[12px] font-semibold text-olive-ink"
                        >
                          Extra Bill Discount (₹)
                        </label>
                        <input
                          id="billing-extra-discount"
                          type="number"
                          step="0.01"
                          min="0"
                          value={extraDiscountStr}
                          onKeyDown={preventEnterSubmit}
                          onChange={(e) => {
                            setExtraDiscountStr(e.target.value);
                            setIsDirtyBill(true);
                          }}
                          className="h-8 w-24 rounded-[8px] border border-olive-border bg-white px-2.5 text-right text-[13px] tabular-nums text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                        />
                      </div>
                    )}

                    {(canApplyDiscount || docTotals.discountPaise > 0) && (
                      <div className="flex justify-between text-olive-muted">
                        <span>Discount</span>
                        <span className="tabular-nums text-olive-ink">
                          -{formatINR(docTotals.discountPaise)}
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between text-olive-muted">
                      <span>Taxable Value</span>
                      <span className="tabular-nums text-olive-ink">
                        {formatINR(docTotals.taxablePaise)}
                      </span>
                    </div>

                    {supplyTypeOverride === 'INTER_STATE' ? (
                      <div className="flex justify-between text-olive-muted">
                        <span>IGST</span>
                        <span className="tabular-nums text-olive-ink">
                          {formatINR(docTotals.igstPaise)}
                        </span>
                      </div>
                    ) : (
                      <div className="flex justify-between text-olive-muted">
                        <span>CGST + SGST</span>
                        <span className="tabular-nums text-olive-ink">
                          {formatINR(docTotals.cgstPaise)} + {formatINR(docTotals.sgstPaise)}
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between text-olive-muted">
                      <span>Round Off</span>
                      <span className="tabular-nums text-olive-ink">
                        {formatINR(docTotals.roundOffPaise)}
                      </span>
                    </div>
                  </div>

                  {/* Prominent Total Block */}
                  <div className="rounded-[12px] border-2 border-olive-primary/35 bg-olive-light/70 px-3.5 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] font-bold uppercase tracking-wide text-olive-dark">
                        Grand Total
                      </span>
                      <span className="text-[28px] font-extrabold leading-none tabular-nums text-olive-dark">
                        {formatINR(docTotals.grandTotalPaise)}
                      </span>
                    </div>
                    <p
                      className="mt-1 truncate text-[11px] font-medium text-olive-muted"
                      title={amountInWordsINR(docTotals.grandTotalPaise)}
                    >
                      {amountInWordsINR(docTotals.grandTotalPaise)}
                    </p>
                  </div>

                  {/* Payment Method Segmented Controls */}
                  <div className="space-y-2 border-t border-olive-border pt-2">
                    <div>
                      <p className="mb-1 text-[12px] font-semibold text-olive-ink">Payment Status</p>
                      <SegmentedControl
                        ariaLabel="Payment status"
                        fullWidth
                        value={paymentChoice}
                        onChange={(val) => {
                          setPaymentChoice(val);
                          setIsDirtyBill(true);
                          if (val === 'PARTIAL' && !payAmountStr) {
                            setPayAmountStr('');
                          }
                        }}
                        options={[
                          { value: 'PAID', label: 'Paid' },
                          { value: 'PARTIAL', label: 'Partial' },
                          { value: 'UNPAID', label: 'Credit' },
                        ]}
                      />
                    </div>

                    {paymentChoice !== 'UNPAID' && (
                      <div className="space-y-2">
                        <div>
                          <p className="mb-1 text-[12px] font-semibold text-olive-ink">
                            Payment Method
                          </p>
                          <div className="grid grid-cols-6 gap-1 rounded-[8px] border border-olive-border bg-olive-pale p-1">
                            {COMPACT_PAYMENT_MODES.map((m) => {
                              const selected = payMode === m.value;
                              return (
                                <button
                                  key={m.value}
                                  type="button"
                                  aria-pressed={selected}
                                  title={m.label}
                                  onClick={() => {
                                    setPayMode(m.value);
                                    setIsDirtyBill(true);
                                  }}
                                  className={`h-7 rounded-[6px] px-1 text-[11px] font-semibold transition-colors ${
                                    selected
                                      ? 'border border-olive-border bg-white text-olive-ink'
                                      : 'border border-transparent text-olive-muted hover:text-olive-ink'
                                  }`}
                                >
                                  {m.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            label="Amount Paid (₹)"
                            type="number"
                            step="0.01"
                            disabled={paymentChoice === 'PAID'}
                            value={
                              paymentChoice === 'PAID'
                                ? paiseToDecimalString(docTotals.grandTotalPaise)
                                : payAmountStr
                            }
                            onKeyDown={preventEnterSubmit}
                            onChange={(e) => {
                              setPayAmountStr(e.target.value);
                              setIsDirtyBill(true);
                            }}
                          />
                          <Input
                            label="Ref / UTR #"
                            value={payRef}
                            onKeyDown={preventEnterSubmit}
                            onChange={(e) => {
                              setPayRef(e.target.value);
                              setIsDirtyBill(true);
                            }}
                            placeholder="Optional"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between rounded-[8px] border border-olive-border bg-olive-bg px-3 py-1.5 text-[14px]">
                      <span className="font-semibold text-olive-ink">Balance Due</span>
                      <span
                        className={`font-bold tabular-nums ${
                          balanceDuePaise > 0 ? 'text-olive-warning' : 'text-olive-success'
                        }`}
                      >
                        {formatINR(balanceDuePaise)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Pinned Always-Visible Save & Print Footer */}
                <div className="shrink-0 space-y-2 border-t border-olive-border bg-olive-bg px-4 py-2.5">
                  <Button
                    type="button"
                    className="w-full"
                    loading={saving}
                    icon={<Receipt strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                    onClick={() => handleSave(true, false)}
                  >
                    Save &amp; Generate Invoice
                  </Button>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      loading={saving}
                      title="Save Draft (Ctrl+S)"
                      icon={<Save strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                      onClick={() => handleSave(false, false)}
                    >
                      Save Draft
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={saving}
                      icon={<Printer strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                      onClick={() => handleSave(true, true)}
                    >
                      Save &amp; Print
                    </Button>
                  </div>
                </div>
              </Card>
            </aside>
          </div>
        )
      ) : (
        /* Invoice History View */
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search invoice #, customer name, or GSTIN..."
              className="min-w-[180px] flex-1"
            />
            <select
              aria-label="Filter by price list"
              value={priceTypeFilter}
              onChange={(e) => setPriceTypeFilter(e.target.value)}
              className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
            >
              <option value="">All Price Lists</option>
              <option value="RETAIL">Retail</option>
              <option value="WHOLESALE">Wholesale</option>
            </select>
            <select
              aria-label="Filter by invoice status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
            >
              <option value="">All Status</option>
              <option value="FINALIZED">Finalized</option>
              <option value="DRAFT">Draft</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <select
              aria-label="Filter by payment status"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
            >
              <option value="">All Payments</option>
              <option value="PAID">Paid</option>
              <option value="PARTIAL">Partial</option>
              <option value="UNPAID">Unpaid</option>
            </select>
            <DateInput
              ariaLabel="From date"
              placeholder="From DD/MM/YYYY"
              value={fromDate}
              onChange={setFromDate}
              className="w-[156px] shrink-0"
            />
            <DateInput
              ariaLabel="To date"
              placeholder="To DD/MM/YYYY"
              value={toDate}
              onChange={setToDate}
              className="w-[156px] shrink-0"
            />
          </div>

          {loading ? (
            <LoadingState label="Loading invoices..." />
          ) : loadError ? (
            <div className="p-4">
              <ErrorState message={loadError} onRetry={loadAll} />
            </div>
          ) : sortedInvoices.length === 0 ? (
            <EmptyState
              icon={<Receipt strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              title={hasHistoryFilters ? 'No matching invoices' : 'No sales bills found'}
              description={
                hasHistoryFilters
                  ? 'Try clearing or widening your search, price list, status, or date filters.'
                  : 'Switch to Create Bill or click New Bill in the sidebar to issue your first GST invoice.'
              }
              action={
                hasHistoryFilters ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch('');
                      setPriceTypeFilter('');
                      setStatusFilter('');
                      setPaymentFilter('');
                      setFromDate('');
                      setToDate('');
                    }}
                  >
                    Clear Filters
                  </Button>
                ) : (
                  <Button onClick={requestNewBill}>Create Bill</Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table text-[13px]">
                <thead>
                  <tr>
                    <SortableHeader
                      label="Invoice #"
                      active={sortBy === 'invoiceNumber'}
                      direction={sortDir}
                      onClick={() => toggleHistorySort('invoiceNumber')}
                      className="!px-2"
                    />
                    <SortableHeader
                      label="Date"
                      active={sortBy === 'invoiceDate'}
                      direction={sortDir}
                      onClick={() => toggleHistorySort('invoiceDate')}
                      className="!px-2"
                    />
                    <SortableHeader
                      label="Customer"
                      active={sortBy === 'customerName'}
                      direction={sortDir}
                      onClick={() => toggleHistorySort('customerName')}
                      className="!px-2"
                    />
                    <th className="!px-2">Price List</th>
                    <th className="!px-2">Tax</th>
                    <th className="!px-2">Status</th>
                    <th className="!px-2">Payment</th>
                    <SortableHeader
                      label="Total"
                      align="right"
                      active={sortBy === 'grandTotalPaise'}
                      direction={sortDir}
                      onClick={() => toggleHistorySort('grandTotalPaise')}
                      className="!px-2 text-right"
                    />
                    <SortableHeader
                      label="Balance"
                      align="right"
                      active={sortBy === 'balancePaise'}
                      direction={sortDir}
                      onClick={() => toggleHistorySort('balancePaise')}
                      className="!px-2 text-right"
                    />
                    <th className="!px-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td
                        className="max-w-[140px] truncate whitespace-nowrap !px-2 font-mono text-[12px] font-semibold text-olive-dark"
                        title={inv.invoiceNumber}
                      >
                        {inv.invoiceNumber}
                      </td>
                      <td className="whitespace-nowrap !px-2 text-[12px] tabular-nums text-olive-muted">
                        {formatDateDDMMYYYY(inv.invoiceDate)}
                      </td>
                      <td
                        className="max-w-[138px] truncate !px-2 font-medium text-olive-ink"
                        title={inv.customerName}
                      >
                        {inv.customerName}
                      </td>
                      <td className="!px-2">
                        <Badge tone={inv.priceType === 'RETAIL' ? 'green' : 'olive'}>
                          {inv.priceType === 'RETAIL' ? 'Retail' : 'Wholesale'}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap !px-2 text-[12px] text-olive-muted">
                        {inv.supplyType === 'INTER_STATE' ? 'IGST' : 'CGST/SGST'}
                      </td>
                      <td className="!px-2">
                        <StatusBadge
                          status={
                            inv.status === 'FINALIZED'
                              ? 'FINALIZED'
                              : inv.status === 'DRAFT'
                                ? 'DRAFT'
                                : 'CANCELLED'
                          }
                        />
                      </td>
                      <td className="!px-2">
                        <StatusBadge status={inv.paymentStatus} />
                      </td>
                      <td className="whitespace-nowrap !px-2 text-right font-semibold tabular-nums text-olive-ink">
                        {formatINR(inv.grandTotalPaise)}
                      </td>
                      <td className="whitespace-nowrap !px-2 text-right font-medium tabular-nums text-olive-warning">
                        {formatINR(inv.balancePaise)}
                      </td>
                      <td className="whitespace-nowrap !px-2 text-right">
                        <div className="inline-flex items-center justify-end gap-0.5">
                          {inv.status === 'DRAFT' ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                title="Edit Draft"
                                aria-label="Edit draft"
                                icon={<Edit2 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                                onClick={() => openDraftEditor(inv)}
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="Delete draft"
                                title="Delete Draft"
                                icon={
                                  <Trash2
                                    strokeWidth={1.75}
                                    className="h-[18px] w-[18px] text-olive-danger"
                                  />
                                }
                                onClick={() => handleDeleteDraft(inv.id)}
                              />
                            </>
                          ) : (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="Preview invoice"
                                icon={<Eye strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                                onClick={() => setPreviewInvoice(inv)}
                                title="Preview Invoice"
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="Download A4 PDF"
                                icon={<FileDown strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                                onClick={() => handleExportPdf(inv.id)}
                                title="Download A4 PDF"
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label="Print or Reprint"
                                icon={<Printer strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                                onClick={() => handlePrint(inv.id)}
                                title="Print / Reprint Invoice"
                              />
                              {inv.status === 'FINALIZED' && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label="Cancel invoice"
                                  icon={
                                    <Ban
                                      strokeWidth={1.75}
                                      className="h-[18px] w-[18px] text-olive-danger"
                                    />
                                  }
                                  onClick={() => setCancelTarget(inv)}
                                  title="Cancel Invoice"
                                />
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Quick Add Customer Modal */}
      <Modal
        open={quickCustOpen}
        onClose={() => {
          if (!quickCustSaving) {
            setQuickCustError(null);
            setQuickCustOpen(false);
          }
        }}
        hasUnsavedChanges={Boolean(
          quickCustName ||
            quickCustPhone ||
            quickCustEmail ||
            quickCustAddress ||
            quickCustGstin ||
            (quickCustOpeningStr && quickCustOpeningStr !== '0'),
        )}
        title="Add New Customer"
        subtitle="Customer will be saved and selected automatically on your current invoice"
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setQuickCustError(null);
                setQuickCustOpen(false);
              }}
              disabled={quickCustSaving}
            >
              Cancel
            </Button>
            <Button type="submit" form="quick-customer-form" loading={quickCustSaving}>
              Save &amp; Select Customer
            </Button>
          </>
        }
      >
        <form id="quick-customer-form" onSubmit={handleQuickCreateCustomer} className="space-y-4">
          {quickCustError && (
            <div
              role="alert"
              className="rounded-[8px] border border-[#EFC6C2] bg-[#FBEEEC] px-3 py-2.5 text-[12px] font-medium text-olive-danger"
            >
              {quickCustError}
            </div>
          )}
          <Input
            label="Customer Name"
            required
            value={quickCustName}
            onChange={(e) => setQuickCustName(e.target.value)}
            placeholder="e.g. Anand Bakery Supplies"
            autoFocus
            disabled={quickCustSaving}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Mobile Number"
              value={quickCustPhone}
              onChange={(e) => setQuickCustPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              disabled={quickCustSaving}
            />
            <Input
              label="Email (Optional)"
              type="email"
              value={quickCustEmail}
              onChange={(e) => setQuickCustEmail(e.target.value)}
              placeholder="billing@customer.com"
              disabled={quickCustSaving}
            />
          </div>
          <Input
            label="Billing Address"
            value={quickCustAddress}
            onChange={(e) => setQuickCustAddress(e.target.value)}
            placeholder="Street, area, city"
            disabled={quickCustSaving}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Default Price Type"
              value={quickCustDefaultPriceType}
              onChange={(e) => setQuickCustDefaultPriceType(e.target.value as PriceType)}
              disabled={quickCustSaving}
            >
              <option value="WHOLESALE">Wholesale</option>
              <option value="RETAIL">Retail</option>
            </Select>
            <Input
              label="Opening Balance (₹)"
              type="number"
              step="0.01"
              min="0"
              value={quickCustOpeningStr}
              onChange={(e) => setQuickCustOpeningStr(e.target.value)}
              disabled={quickCustSaving}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="GSTIN (Optional)"
              value={quickCustGstin}
              maxLength={15}
              className="font-mono uppercase"
              placeholder="33ABCDE1234F1Z5"
              disabled={quickCustSaving}
              onChange={(e) => {
                const g = e.target.value.toUpperCase();
                setQuickCustGstin(g);
                const code = extractStateCodeFromGstin(g);
                if (code) setQuickCustStateCode(code);
              }}
            />
            <Select
              label="State"
              value={quickCustStateCode}
              onChange={(e) => setQuickCustStateCode(e.target.value)}
              disabled={quickCustSaving}
            >
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                </option>
              ))}
            </Select>
          </div>
        </form>
      </Modal>

      {/* Invoice Preview Modal */}
      <Modal
        open={!!previewInvoice}
        onClose={() => setPreviewInvoice(null)}
        title={`Invoice ${previewInvoice?.invoiceNumber ?? ''}`}
        subtitle={
          previewInvoice
            ? `${previewInvoice.customerName} • ${formatDateDDMMYYYY(previewInvoice.invoiceDate)}`
            : ''
        }
        maxWidthClass="max-w-4xl"
        footer={
          previewInvoice && (
            <>
              <Button variant="secondary" onClick={() => setPreviewInvoice(null)}>
                Close
              </Button>
              <Button
                variant="secondary"
                icon={<FileDown strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                onClick={() => handleExportPdf(previewInvoice.id)}
              >
                Download PDF
              </Button>
              <Button
                icon={<Printer strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                onClick={() => handlePrint(previewInvoice.id)}
              >
                Print Invoice
              </Button>
            </>
          )
        }
      >
        {previewInvoice && (
          <div className="space-y-4 rounded-[12px] border border-olive-border bg-white p-6 text-[12px]">
            <div className="flex items-start justify-between border-b border-olive-border pb-4">
              <div className="flex items-start gap-3">
                <GarudaLogo logoDataUrl={settings?.logoDataUrl} showText={false} />
                <div>
                  <h3 className="text-[16px] font-bold text-olive-ink">
                    {previewInvoice.businessNameSnapshot || settings?.businessName || 'GARUDA PACKS'}
                  </h3>
                  <p className="text-olive-muted">{previewInvoice.businessAddressSnapshot}</p>
                  <p className="font-mono text-olive-ink">
                    GSTIN: {previewInvoice.businessGstinSnapshot || 'Unregistered'}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[14px] font-bold tracking-wide text-olive-primary">TAX INVOICE</p>
                <p className="font-mono font-semibold text-olive-ink">
                  {previewInvoice.invoiceNumber}
                </p>
                <p className="text-[11px] font-semibold text-olive-primary">
                  Price List: {previewInvoice.priceType === 'RETAIL' ? 'Retail' : 'Wholesale'}
                </p>
                <p className="tabular-nums text-olive-muted">
                  Date: {formatDateDDMMYYYY(previewInvoice.invoiceDate)}
                </p>
                {previewInvoice.dueDate && (
                  <p className="tabular-nums text-olive-muted">
                    Due: {formatDateDDMMYYYY(previewInvoice.dueDate)}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-[8px] border border-olive-border bg-olive-pale p-4">
              <div>
                <p className="text-[11px] font-semibold uppercase text-olive-primary">Billed To</p>
                <p className="font-semibold text-olive-ink">{previewInvoice.customerName}</p>
                <p className="text-olive-muted">{previewInvoice.customerAddress || '—'}</p>
                <p className="font-mono text-olive-muted">
                  GSTIN: {previewInvoice.customerGstin || 'Unregistered'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold uppercase text-olive-primary">
                  Payment Summary
                </p>
                <p>
                  Status: <StatusBadge status={previewInvoice.paymentStatus} className="ml-1" />
                </p>
                <p className="mt-1 tabular-nums">
                  Amount Paid: {formatINR(previewInvoice.paidPaise)}
                </p>
                <p className="font-semibold tabular-nums text-olive-warning">
                  Balance Due: {formatINR(previewInvoice.balancePaise)}
                </p>
              </div>
            </div>

            <table className="ui-table text-[12px]">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Product</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Rate</th>
                  <th className="text-right">Taxable</th>
                  <th className="text-right">GST</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {previewInvoice.items.map((item, i) => (
                  <tr key={item.id}>
                    <td>{i + 1}</td>
                    <td className="font-medium text-olive-ink">
                      {item.productName}
                      {item.isPriceOverridden && (
                        <Badge tone="amber" className="ml-1.5 !px-1.5 !py-0 !text-[10px]">
                          Manual
                        </Badge>
                      )}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatQty(item.qtyMilli, item.unit)}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatINR(item.unitPricePaise)}{' '}
                      <span className="text-[10px] text-olive-muted">
                        ({item.gstModeSnapshot === 'INCLUSIVE' ? 'Incl.' : 'Excl.'})
                      </span>
                    </td>
                    <td className="text-right tabular-nums">
                      {formatINR(item.taxablePaise)}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatGstRate(item.gstBps)} ({formatINR(item.totalTaxPaise)})
                    </td>
                    <td className="text-right font-semibold tabular-nums text-olive-ink">
                      {formatINR(item.lineTotalPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex items-end justify-between border-t border-olive-border pt-4">
              <p className="max-w-md text-olive-muted">
                <strong>In Words:</strong> {amountInWordsINR(previewInvoice.grandTotalPaise)}
              </p>
              <div className="w-64 space-y-1 text-right tabular-nums">
                <p>Taxable: {formatINR(previewInvoice.taxablePaise)}</p>
                {previewInvoice.supplyType === 'INTER_STATE' ? (
                  <p>IGST: {formatINR(previewInvoice.igstPaise)}</p>
                ) : (
                  <>
                    <p>CGST: {formatINR(previewInvoice.cgstPaise)}</p>
                    <p>SGST: {formatINR(previewInvoice.sgstPaise)}</p>
                  </>
                )}
                <p className="text-[16px] font-bold text-olive-dark">
                  Grand Total: {formatINR(previewInvoice.grandTotalPaise)}
                </p>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!pendingCustomerPricePrompt}
        onClose={() => setPendingCustomerPricePrompt(null)}
        onConfirm={() => {
          if (pendingCustomerPricePrompt) {
            applyPriceTypeSwitch(pendingCustomerPricePrompt.nextPriceType);
            setPendingCustomerPricePrompt(null);
          }
        }}
        title={
          pendingCustomerPricePrompt
            ? `Switch to ${formatPriceTypeLabel(pendingCustomerPricePrompt.nextPriceType)} Price List?`
            : 'Switch Price List?'
        }
        message={
          pendingCustomerPricePrompt
            ? `${pendingCustomerPricePrompt.customerName} defaults to ${formatPriceTypeLabel(pendingCustomerPricePrompt.nextPriceType)} pricing, and your current bill already has items. Switch and re-price non-manual lines, or keep ${formatPriceTypeLabel(priceType)}?`
            : ''
        }
        confirmLabel={
          pendingCustomerPricePrompt
            ? `Switch to ${formatPriceTypeLabel(pendingCustomerPricePrompt.nextPriceType)}`
            : 'Switch'
        }
        cancelLabel={`Keep ${formatPriceTypeLabel(priceType)}`}
        variant="primary"
      />

      <ConfirmDialog
        open={confirmNewBillOpen}
        onClose={() => setConfirmNewBillOpen(false)}
        onConfirm={() => {
          setConfirmNewBillOpen(false);
          startFreshBillAndFocus();
        }}
        title="Start a New Bill?"
        message="You have unsaved entries on the current bill. Starting a new bill will clear those unfinished items."
        confirmLabel="Discard & Start New"
        variant="danger"
      />

      <ConfirmDialog
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelInvoice}
        title="Cancel Finalized Invoice?"
        message={`Cancelling "${cancelTarget?.invoiceNumber}" restores all sold stock quantities back to inventory. Any linked active payments must be voided first.`}
        confirmLabel="Cancel Invoice"
        requireReason
        reasonLabel="Cancellation Reason"
      />
    </div>
  );
};
