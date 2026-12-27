import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Edit2, Eye, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { GST_RATE_SLABS, PaymentMode } from '@shared/constants/gst';
import { BusinessSettingsDTO, ProductDTO, PurchaseDTO } from '@shared/types/api';
import { formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
import {
  calculateDocumentTotals,
  calculateLineItem,
  formatGstRate,
  SupplyType,
} from '@shared/utils/gst';
import { formatQty, milliToQty, qtyToMilli } from '@shared/utils/quantity';
import { SearchInput } from '../components/common/SearchInput';
import { StatusBadge } from '../components/ui/Badge';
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
import { apiClient, formatDateDDMMYYYY, formatLocalDateInput, unwrapApi } from '../lib/api';

interface PurchaseLineDraft {
  lineId: string;
  productId: number;
  qtyStr: string;
  unitCostStr: string;
  discountStr: string;
  gstBps: number;
}

let purchaseLineSeq = 1;
const nextPurchaseLineId = () => `pur-line-${purchaseLineSeq++}`;

type PurchasePaymentChoice = 'PAID' | 'PARTIAL' | 'UNPAID';
type PurchasesView = 'workbench' | 'history';

const COMPACT_PAYMENT_MODES: Array<{ value: PaymentMode; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank' },
  { value: 'CARD', label: 'Card' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'OTHER', label: 'Other' },
];

interface PurchasesPageProps {
  openNewOnMount?: boolean;
  onConsumedOpenNew?: () => void;
}

export const PurchasesPage: React.FC<PurchasesPageProps> = ({
  openNewOnMount,
  onConsumedOpenNew,
}) => {
  const toast = useToast();
  const [purchases, setPurchases] = useState<PurchaseDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [settings, setSettings] = useState<BusinessSettingsDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<PurchasesView>('history');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState<'purchaseNumber' | 'purchaseDate' | 'grandTotalPaise' | 'balancePaise'>('purchaseDate');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  // Workbench Editor state
  const [editingDraftId, setEditingDraftId] = useState<number | undefined>(undefined);
  const [isDirtyPurchase, setIsDirtyPurchase] = useState(false);
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => formatLocalDateInput());
  const [purchaseDateValid, setPurchaseDateValid] = useState(true);
  const [supplyTypeOverride, setSupplyTypeOverride] = useState<SupplyType>('INTRA_STATE');
  const [lines, setLines] = useState<PurchaseLineDraft[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [highlightedProductIdx, setHighlightedProductIdx] = useState(0);
  const [notes, setNotes] = useState('');
  const [paymentChoice, setPaymentChoice] = useState<PurchasePaymentChoice>('UNPAID');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);

  const initializedRef = useRef(false);
  const productSearchRef = useRef<HTMLInputElement>(null);

  const [viewPurchase, setViewPurchase] = useState<PurchaseDTO | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PurchaseDTO | null>(null);
  const [confirmNewOpen, setConfirmNewOpen] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [purs, prods, sett] = await Promise.all([
        unwrapApi(
          apiClient.purchases.list({
            search: search || undefined,
            status: (statusFilter || undefined) as 'DRAFT' | 'RECEIVED' | 'CANCELLED' | undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          }),
        ),
        unwrapApi(apiClient.products.list()),
        unwrapApi(apiClient.settings.get()),
      ]);
      setPurchases(purs);
      setProducts(prods.filter((p) => p.isActive));
      setSettings(sett);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load purchases';
      setLoadError(msg);
      toast.error('Failed to load purchases', msg);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, fromDate, toDate, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 150);
    return () => clearTimeout(t);
  }, [loadAll]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const resetToFreshPurchase = useCallback(
    (prodList = products) => {
      const firstProd = prodList[0];
      setEditingDraftId(undefined);
      setIsDirtyPurchase(false);
      setSupplierInvoiceNo('');
      setPurchaseDate(formatLocalDateInput());
      setPurchaseDateValid(true);
      setSupplyTypeOverride('INTRA_STATE');
      setLines(
        firstProd
          ? [
              {
                lineId: nextPurchaseLineId(),
                productId: firstProd.id,
                qtyStr: '10',
                unitCostStr: paiseToDecimalString(firstProd.purchasePricePaise),
                discountStr: '0',
                gstBps: firstProd.gstBps,
              },
            ]
          : [],
      );
      setProductSearch('');
      setHighlightedProductIdx(0);
      setNotes('');
      setPaymentChoice('UNPAID');
      setPayAmountStr('');
      setPayMode('BANK_TRANSFER');
      setPayRef('');
    },
    [products],
  );

  useEffect(() => {
    if (!loading && settings && !initializedRef.current) {
      initializedRef.current = true;
      resetToFreshPurchase(products);
    }
  }, [loading, settings, products, resetToFreshPurchase]);

  const startNewPurchase = useCallback(() => {
    if (products.length === 0) {
      toast.info('Setup required', 'Add at least one active product first.');
      return;
    }
    initializedRef.current = true;
    resetToFreshPurchase(products);
    setActiveView('workbench');
    window.setTimeout(() => productSearchRef.current?.focus(), 60);
  }, [products, resetToFreshPurchase, toast]);

  const requestNewPurchase = useCallback(() => {
    if (products.length === 0) {
      toast.info('Setup required', 'Add at least one active product first.');
      return;
    }
    if (isDirtyPurchase || editingDraftId !== undefined) {
      setConfirmNewOpen(true);
      return;
    }
    startNewPurchase();
  }, [products.length, isDirtyPurchase, editingDraftId, startNewPurchase, toast]);

  useEffect(() => {
    if (openNewOnMount && !loading && settings) {
      requestNewPurchase();
      onConsumedOpenNew?.();
    }
  }, [openNewOnMount, loading, settings, requestNewPurchase, onConsumedOpenNew]);

  const openDraftEditor = (p: PurchaseDTO) => {
    initializedRef.current = true;
    setEditingDraftId(p.id);
    setIsDirtyPurchase(true);
    setSupplierInvoiceNo(p.supplierInvoiceNo);
    setPurchaseDate(p.purchaseDate.slice(0, 10));
    setPurchaseDateValid(true);
    setSupplyTypeOverride(p.supplyType);
    setLines(
      p.items.map((item) => ({
        lineId: nextPurchaseLineId(),
        productId: item.productId,
        qtyStr: String(milliToQty(item.qtyMilli)),
        unitCostStr: paiseToDecimalString(item.unitCostPaise),
        discountStr: paiseToDecimalString(item.discountPaise),
        gstBps: item.gstBps,
      })),
    );
    setProductSearch('');
    setHighlightedProductIdx(0);
    setNotes(p.notes);
    setPaymentChoice('UNPAID');
    setPayAmountStr('');
    setActiveView('workbench');
  };

  const preventEnterSubmit: React.KeyboardEventHandler<HTMLInputElement | HTMLSelectElement> = (
    e,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
    }
  };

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
    const newLineId = nextPurchaseLineId();
    setLines((prev) => [
      ...prev,
      {
        lineId: newLineId,
        productId: prod.id,
        qtyStr: '1',
        unitCostStr: paiseToDecimalString(prod.purchasePricePaise),
        discountStr: '0',
        gstBps: prod.gstBps,
      },
    ]);
    setIsDirtyPurchase(true);
    setProductSearch('');
    setHighlightedProductIdx(0);
    if (focusQty) {
      window.setTimeout(() => {
        const qtyInput = document.querySelector<HTMLInputElement>(
          `input[data-pur-qty-line-id="${newLineId}"]`,
        );
        qtyInput?.focus();
        qtyInput?.select();
      }, 20);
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
      if (target) addProductLine(target, true);
    } else if (e.key === 'Escape' && productSearch) {
      e.preventDefault();
      setProductSearch('');
    }
  };

  const computedLines = lines.map((l) =>
    calculateLineItem({
      qtyMilli: qtyToMilli(l.qtyStr || '0'),
      unitPricePaise: rupeesToPaise(l.unitCostStr || '0'),
      discountPaise: rupeesToPaise(l.discountStr || '0'),
      gstBps: l.gstBps,
      supplyType: supplyTypeOverride,
    }),
  );

  const docTotals = calculateDocumentTotals(computedLines, settings?.enableRoundOff ?? true);

  const effectivePaidPaise =
    paymentChoice === 'PAID'
      ? docTotals.grandTotalPaise
      : paymentChoice === 'PARTIAL'
        ? rupeesToPaise(payAmountStr || '0')
        : 0;

  const balanceDuePaise = Math.max(0, docTotals.grandTotalPaise - effectivePaidPaise);

  const handleSavePurchaseRef = useRef<(finalize: boolean) => Promise<void>>(async () => {});

  const handleSavePurchase = async (finalize: boolean) => {
    if (saving) return;
    if (!purchaseDateValid) {
      toast.error('Invalid date', 'Enter a valid Purchase Date using DD/MM/YYYY.');
      return;
    }
    if (lines.length === 0) {
      toast.error('Add products', 'Add at least one purchased item before saving.');
      return;
    }
    if (finalize && paymentChoice === 'PARTIAL' && effectivePaidPaise <= 0) {
      toast.error('Enter paid amount', 'Enter the partial amount paid or switch to Credit.');
      return;
    }

    setSaving(true);
    try {
      const saved = await unwrapApi(
        apiClient.purchases.save({
          id: editingDraftId,
          supplierInvoiceNo,
          purchaseDate,
          dueDate: null,
          supplyType: supplyTypeOverride,
          finalize,
          extraDiscountPaise: 0,
          notes,
          items: lines.map((l) => ({
            productId: l.productId,
            qtyMilli: qtyToMilli(l.qtyStr || '0'),
            unitCostPaise: rupeesToPaise(l.unitCostStr || '0'),
            discountPaise: rupeesToPaise(l.discountStr || '0'),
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
      toast.success(finalize ? 'Purchase received & stock updated' : 'Purchase draft saved');
      await loadAll();
      if (finalize) {
        resetToFreshPurchase(products);
        setActiveView('history');
      } else {
        setEditingDraftId(saved.id);
        setIsDirtyPurchase(false);
      }
    } catch (err) {
      toast.error('Failed to save purchase', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };
  handleSavePurchaseRef.current = handleSavePurchase;

  useEffect(() => {
    if (activeView !== 'workbench') return;
    const onSaveShortcut = () => {
      void handleSavePurchaseRef.current(false);
    };
    window.addEventListener('garuda:save-shortcut', onSaveShortcut);
    return () => window.removeEventListener('garuda:save-shortcut', onSaveShortcut);
  }, [activeView]);

  const handleCancelPurchase = async (reason?: string) => {
    if (!cancelTarget || !reason) return;
    await unwrapApi(apiClient.purchases.cancel({ id: cancelTarget.id, reason }));
    toast.success('Purchase cancelled and stock reversed');
    setCancelTarget(null);
    await loadAll();
  };

  const handleDeleteDraft = async (id: number) => {
    try {
      await unwrapApi(apiClient.purchases.deleteDraft(id));
      toast.success('Draft deleted');
      await loadAll();
    } catch (err) {
      toast.error('Cannot delete draft', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Purchases"
        subtitle="Record incoming stock purchases, update inventory automatically, and review purchase records."
        actions={
          <SegmentedControl
            ariaLabel="Purchases mode"
            value={activeView}
            onChange={setActiveView}
            options={[
              { value: 'workbench', label: 'Record Purchase' },
              {
                value: 'history',
                label: 'Purchase History',
                badge: purchases.length > 0 ? purchases.length : undefined,
              },
            ]}
          />
        }
      />

      {activeView === 'workbench' ? (
        loading && !settings ? (
          <LoadingState label="Preparing purchase workbench..." />
        ) : loadError && !settings ? (
          <ErrorState message={loadError} onRetry={() => void loadAll()} />
        ) : products.length === 0 ? (
          <Card>
            <EmptyState
              icon={<ShoppingBag strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              title="No active products available"
              description="Add at least one active product in Products before recording a stock purchase."
            />
          </Card>
        ) : (
          <div className="flex flex-col items-start gap-4 lg:flex-row">
            {/* Left Column: Purchase Details, Items, Notes */}
            <div className="w-full min-w-0 flex-1 space-y-4">
              <Card className="p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <Input
                      label="Reference / Bill #"
                      value={supplierInvoiceNo}
                      onChange={(e) => {
                        setSupplierInvoiceNo(e.target.value);
                        setIsDirtyPurchase(true);
                      }}
                      onKeyDown={preventEnterSubmit}
                      placeholder="Optional bill number"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <DateInput
                      label="Purchase Date"
                      required
                      value={purchaseDate}
                      onValidityChange={setPurchaseDateValid}
                      onChange={(iso) => {
                        setPurchaseDate(iso);
                        setIsDirtyPurchase(true);
                      }}
                      onKeyDown={preventEnterSubmit}
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <Select
                      label="GST Supply Type"
                      value={supplyTypeOverride}
                      onChange={(e) => {
                        setSupplyTypeOverride(e.target.value as SupplyType);
                        setIsDirtyPurchase(true);
                      }}
                      onKeyDown={preventEnterSubmit}
                    >
                      <option value="INTRA_STATE">Intra-State (CGST + SGST)</option>
                      <option value="INTER_STATE">Inter-State (IGST)</option>
                    </Select>
                  </div>
                </div>

                {/* Quick Product Search */}
                <div className="relative mt-3 border-t border-olive-border pt-3">
                  <SearchInput
                    inputRef={productSearchRef}
                    value={productSearch}
                    onChange={setProductSearch}
                    onKeyDown={handleProductSearchKeyDown}
                    placeholder="Quick add product: type product name or code and press Enter..."
                    ariaLabel="Quick add purchased product"
                  />
                  {filteredQuickProducts.length > 0 && (
                    <div
                      role="listbox"
                      className="absolute left-0 right-0 top-[54px] z-30 max-h-72 overflow-y-auto rounded-[8px] border border-olive-border bg-white shadow-lg"
                    >
                      {filteredQuickProducts.map((p, idx) => (
                        <button
                          key={p.id}
                          type="button"
                          role="option"
                          aria-selected={idx === highlightedProductIdx}
                          onClick={() => addProductLine(p)}
                          className={`flex w-full items-center justify-between border-b border-olive-border/70 px-4 py-2.5 text-left text-[14px] last:border-b-0 ${
                            idx === highlightedProductIdx
                              ? 'bg-olive-pale text-olive-ink'
                              : 'hover:bg-olive-pale/60'
                          }`}
                        >
                          <div className="min-w-0 pr-4">
                            <span className="font-semibold text-olive-ink">{p.name}</span>
                            <span className="ml-2 font-mono text-[12px] text-olive-muted">
                              {p.sku}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-4 tabular-nums">
                            <span className="text-[12px] text-olive-muted">
                              Stock: {formatQty(p.stockMilli, p.unit)}
                            </span>
                            <span className="font-semibold text-olive-primary">
                              {formatINR(p.purchasePricePaise)} / {p.unit}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </Card>

              <Card
                title={editingDraftId ? 'Purchased Items (Editing Draft)' : 'Purchased Items'}
                subtitle="Stock quantities increase automatically once you receive this purchase."
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                    onClick={() => {
                      const first = products[0];
                      if (first) addProductLine(first);
                    }}
                  >
                    Add Line
                  </Button>
                }
              >
                {lines.length === 0 ? (
                  <EmptyState
                    icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                    title="No purchased items added"
                    description="Search above or click Add Line to record purchased products."
                    action={
                      <Button
                        variant="secondary"
                        onClick={() => {
                          const first = products[0];
                          if (first) addProductLine(first);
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
                          <th className="w-[66px] whitespace-nowrap !px-1 text-right">Qty</th>
                          <th className="w-[92px] whitespace-nowrap !px-1 text-right">Rate (₹)</th>
                          <th className="w-[74px] whitespace-nowrap !px-1 text-right">Disc (₹)</th>
                          <th className="w-[74px] whitespace-nowrap !px-1">GST</th>
                          <th className="w-[88px] whitespace-nowrap !px-2.5 text-right">Total</th>
                          <th className="w-[32px] !px-0.5" aria-label="Remove item" />
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((line, idx) => {
                          const calc = computedLines[idx];
                          const prod = productMap.get(line.productId);
                          return (
                            <tr key={line.lineId}>
                              <td className="!px-3 py-2">
                                <select
                                  aria-label={`Purchase line ${idx + 1} product`}
                                  value={line.productId}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    const selected = productMap.get(Number(e.target.value));
                                    setIsDirtyPurchase(true);
                                    setLines((prev) =>
                                      prev.map((row, i) =>
                                        i === idx && selected
                                          ? {
                                              ...row,
                                              productId: selected.id,
                                              unitCostStr: paiseToDecimalString(
                                                selected.purchasePricePaise,
                                              ),
                                              gstBps: selected.gstBps,
                                            }
                                          : row,
                                      ),
                                    );
                                  }}
                                  title={prod ? `${prod.name} (${prod.sku})` : undefined}
                                  className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-2.5 text-[13px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                >
                                  {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} ({p.unit})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="!px-1 py-2">
                                <input
                                  type="number"
                                  data-pur-qty-line-id={line.lineId}
                                  aria-label={`Purchase line ${idx + 1} quantity`}
                                  step="0.001"
                                  min="0.001"
                                  value={line.qtyStr}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    setIsDirtyPurchase(true);
                                    setLines((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, qtyStr: e.target.value } : row,
                                      ),
                                    );
                                  }}
                                  className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-1.5 text-right text-[14px] tabular-nums text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                />
                              </td>
                              <td className="!px-1 py-2">
                                <input
                                  type="number"
                                  aria-label={`Purchase line ${idx + 1} rate`}
                                  step="0.01"
                                  min="0"
                                  value={line.unitCostStr}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    setIsDirtyPurchase(true);
                                    setLines((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, unitCostStr: e.target.value } : row,
                                      ),
                                    );
                                  }}
                                  className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-2 text-right text-[14px] tabular-nums text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                />
                              </td>
                              <td className="!px-1 py-2">
                                <input
                                  type="number"
                                  aria-label={`Purchase line ${idx + 1} discount`}
                                  step="0.01"
                                  min="0"
                                  value={line.discountStr}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    setIsDirtyPurchase(true);
                                    setLines((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, discountStr: e.target.value } : row,
                                      ),
                                    );
                                  }}
                                  className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-1.5 text-right text-[14px] tabular-nums text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
                                />
                              </td>
                              <td className="!px-1 py-2">
                                <select
                                  aria-label={`Purchase line ${idx + 1} GST rate`}
                                  value={line.gstBps}
                                  onKeyDown={preventEnterSubmit}
                                  onChange={(e) => {
                                    setIsDirtyPurchase(true);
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
                              </td>
                              <td className="!px-2.5 py-2 text-right font-semibold tabular-nums text-olive-ink">
                                {formatINR(calc.lineTotalPaise)}
                              </td>
                              <td className="!px-0.5 py-2 text-center">
                                {lines.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsDirtyPurchase(true);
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

              <Card className="p-4">
                <Input
                  label="Notes / Transport Details (Optional)"
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                    setIsDirtyPurchase(true);
                  }}
                  onKeyDown={preventEnterSubmit}
                  placeholder="Transport bill, vehicle note, or stock receiving remarks..."
                />
              </Card>
            </div>

            {/* Right Column: Fixed Summary & Payment Panel */}
            <aside className="w-full shrink-0 lg:sticky lg:top-6 lg:w-[350px]">
              <Card title="Purchase Summary" className="overflow-hidden">
                <div className="space-y-2 px-4 py-3">
                  <div className="space-y-1 text-[13px]">
                    <div className="flex justify-between text-olive-muted">
                      <span>Subtotal</span>
                      <span className="tabular-nums text-olive-ink">
                        {formatINR(docTotals.subtotalPaise)}
                      </span>
                    </div>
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

                  <div className="rounded-[12px] border border-olive-border bg-olive-pale px-3 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                        Grand Total
                      </span>
                      <span className="text-[24px] font-bold leading-none tabular-nums text-olive-dark">
                        {formatINR(docTotals.grandTotalPaise)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-olive-border pt-2">
                    <div>
                      <p className="mb-1 text-[12px] font-semibold text-olive-ink">Payment Status</p>
                      <SegmentedControl
                        ariaLabel="Purchase payment status"
                        fullWidth
                        value={paymentChoice}
                        onChange={(val) => {
                          setPaymentChoice(val);
                          setIsDirtyPurchase(true);
                        }}
                        options={[
                          { value: 'PAID', label: 'Paid' },
                          { value: 'PARTIAL', label: 'Partial' },
                          { value: 'UNPAID', label: 'Credit' },
                        ]}
                      />
                    </div>

                    {paymentChoice !== 'UNPAID' && (
                      <>
                        <div>
                          <p className="mb-1 text-[12px] font-semibold text-olive-ink">
                            Payment Method
                          </p>
                          <div className="grid grid-cols-6 gap-1 rounded-[8px] border border-olive-border bg-olive-pale p-1">
                            {COMPACT_PAYMENT_MODES.map((m) => (
                              <button
                                key={m.value}
                                type="button"
                                onClick={() => {
                                  setPayMode(m.value);
                                  setIsDirtyPurchase(true);
                                }}
                                className={`h-7 rounded-[6px] px-1 text-[11px] font-semibold transition-colors ${
                                  payMode === m.value
                                    ? 'bg-white text-olive-dark shadow-sm'
                                    : 'text-olive-muted hover:text-olive-ink'
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            label="Paid (₹)"
                            type="number"
                            step="0.01"
                            min="0"
                            disabled={paymentChoice === 'PAID'}
                            value={
                              paymentChoice === 'PAID'
                                ? paiseToDecimalString(docTotals.grandTotalPaise)
                                : payAmountStr
                            }
                            onKeyDown={preventEnterSubmit}
                            onChange={(e) => {
                              setPayAmountStr(e.target.value);
                              setIsDirtyPurchase(true);
                            }}
                          />
                          <Input
                            label="Ref / UTR #"
                            value={payRef}
                            onKeyDown={preventEnterSubmit}
                            onChange={(e) => {
                              setPayRef(e.target.value);
                              setIsDirtyPurchase(true);
                            }}
                            placeholder="Optional"
                          />
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-between rounded-[8px] border border-olive-border bg-olive-bg px-3 py-1.5 text-[13px]">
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

                  <div className="space-y-1.5 border-t border-olive-border pt-2">
                    <Button
                      className="w-full"
                      loading={saving}
                      onClick={() => void handleSavePurchase(true)}
                    >
                      Save &amp; Receive Stock
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={saving}
                        title="Save Draft (Ctrl+S)"
                        onClick={() => void handleSavePurchase(false)}
                      >
                        Save Draft
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={requestNewPurchase}
                      >
                        Reset
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            </aside>
          </div>
        )
      ) : (
        /* Purchase History View */
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search purchase # or bill reference #..."
              className="min-w-[200px] flex-1"
            />
            <select
              aria-label="Filter by purchase status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
            >
              <option value="">All Statuses</option>
              <option value="RECEIVED">Received</option>
              <option value="DRAFT">Draft</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <DateInput
              ariaLabel="From date"
              placeholder="From DD/MM/YYYY"
              value={fromDate}
              onChange={setFromDate}
              className="w-[178px] shrink-0"
            />
            <DateInput
              ariaLabel="To date"
              placeholder="To DD/MM/YYYY"
              value={toDate}
              onChange={setToDate}
              className="w-[178px] shrink-0"
            />
          </div>

          {loading ? (
            <LoadingState label="Loading purchases..." />
          ) : loadError ? (
            <div className="p-4">
              <ErrorState message={loadError} onRetry={() => void loadAll()} />
            </div>
          ) : purchases.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              title={
                search || statusFilter || fromDate || toDate
                  ? 'No matching purchases'
                  : 'No purchases recorded yet'
              }
              description={
                search || statusFilter || fromDate || toDate
                  ? 'Clear your search or date filters to view all recorded purchases.'
                  : 'Switch to Record Purchase to add incoming stock and bills.'
              }
              action={
                search || statusFilter || fromDate || toDate ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch('');
                      setStatusFilter('');
                      setFromDate('');
                      setToDate('');
                    }}
                  >
                    Clear Filters
                  </Button>
                ) : (
                  <Button onClick={requestNewPurchase}>Record First Purchase</Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table text-[13px]">
                <thead>
                  <tr>
                    <SortableHeader
                      label="Purchase #"
                      active={sortBy === 'purchaseNumber'}
                      direction={sortDir}
                      onClick={() => {
                        if (sortBy === 'purchaseNumber')
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        else {
                          setSortBy('purchaseNumber');
                          setSortDir('asc');
                        }
                      }}
                    />
                    <SortableHeader
                      label="Purchase Date"
                      active={sortBy === 'purchaseDate'}
                      direction={sortDir}
                      onClick={() => {
                        if (sortBy === 'purchaseDate')
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        else {
                          setSortBy('purchaseDate');
                          setSortDir('desc');
                        }
                      }}
                    />
                    <th>Status</th>
                    <SortableHeader
                      label="Total Amount"
                      align="right"
                      active={sortBy === 'grandTotalPaise'}
                      direction={sortDir}
                      onClick={() => {
                        if (sortBy === 'grandTotalPaise')
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        else {
                          setSortBy('grandTotalPaise');
                          setSortDir('desc');
                        }
                      }}
                      className="text-right"
                    />
                    <SortableHeader
                      label="Balance"
                      align="right"
                      active={sortBy === 'balancePaise'}
                      direction={sortDir}
                      onClick={() => {
                        if (sortBy === 'balancePaise')
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        else {
                          setSortBy('balancePaise');
                          setSortDir('desc');
                        }
                      }}
                      className="text-right"
                    />
                    <th>Payment Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {[...purchases]
                    .sort((a, b) => {
                      let cmp = 0;
                      if (sortBy === 'purchaseNumber')
                        cmp = a.purchaseNumber.localeCompare(b.purchaseNumber);
                      else if (sortBy === 'grandTotalPaise')
                        cmp = a.grandTotalPaise - b.grandTotalPaise;
                      else if (sortBy === 'balancePaise') cmp = a.balancePaise - b.balancePaise;
                      else cmp = a.purchaseDate.localeCompare(b.purchaseDate);
                      return sortDir === 'asc' ? cmp : -cmp;
                    })
                    .map((p) => (
                    <tr key={p.id}>
                      <td>
                        <p className="font-mono text-[13px] font-semibold text-olive-dark">
                          {p.purchaseNumber}
                        </p>
                        {p.supplierInvoiceNo && (
                          <p className="text-[12px] text-olive-muted">
                            Ref: {p.supplierInvoiceNo}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-olive-muted">
                        {formatDateDDMMYYYY(p.purchaseDate)}
                      </td>
                      <td>
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="whitespace-nowrap text-right font-semibold tabular-nums text-olive-dark">
                        {formatINR(p.grandTotalPaise)}
                      </td>
                      <td className="whitespace-nowrap text-right font-semibold tabular-nums">
                        <span
                          className={
                            p.balancePaise > 0 ? 'text-olive-warning' : 'text-olive-success'
                          }
                        >
                          {formatINR(p.balancePaise)}
                        </span>
                      </td>
                      <td>
                        <StatusBadge status={p.paymentStatus} />
                      </td>
                      <td className="whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {p.status === 'DRAFT' ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Edit2 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                                onClick={() => openDraftEditor(p)}
                                title="Edit Draft Purchase"
                              >
                                Edit
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={
                                  <Trash2
                                    strokeWidth={1.75}
                                    className="h-[18px] w-[18px] text-olive-danger"
                                  />
                                }
                                onClick={() => void handleDeleteDraft(p.id)}
                                title="Delete Draft"
                                aria-label="Delete Draft"
                              />
                            </>
                          ) : (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Eye strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                                onClick={() => setViewPurchase(p)}
                                title="View Purchase Details"
                              >
                                View
                              </Button>
                              {p.status === 'RECEIVED' && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  icon={
                                    <Ban
                                      strokeWidth={1.75}
                                      className="h-[18px] w-[18px] text-olive-danger"
                                    />
                                  }
                                  onClick={() => setCancelTarget(p)}
                                  title="Cancel Purchase"
                                >
                                  Cancel
                                </Button>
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

      {/* View Purchase Details */}
      <Modal
        open={!!viewPurchase}
        onClose={() => setViewPurchase(null)}
        title={`Purchase ${viewPurchase?.purchaseNumber ?? ''}`}
        subtitle={
          viewPurchase
            ? `${viewPurchase.supplierInvoiceNo ? `Ref ${viewPurchase.supplierInvoiceNo} • ` : ''}${formatDateDDMMYYYY(viewPurchase.purchaseDate)}`
            : ''
        }
        maxWidthClass="max-w-3xl"
        footer={
          <Button variant="secondary" onClick={() => setViewPurchase(null)}>
            Close
          </Button>
        }
      >
        {viewPurchase && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-[12px] border border-olive-border">
              <table className="ui-table text-[13px]">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Rate</th>
                    <th className="text-right">GST</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {viewPurchase.items.map((item) => (
                    <tr key={item.id}>
                      <td className="font-medium text-olive-ink">{item.productName}</td>
                      <td className="text-right tabular-nums">
                        {formatQty(item.qtyMilli, item.unit)}
                      </td>
                      <td className="text-right tabular-nums">{formatINR(item.unitCostPaise)}</td>
                      <td className="text-right tabular-nums">{formatINR(item.totalTaxPaise)}</td>
                      <td className="text-right font-semibold tabular-nums">
                        {formatINR(item.lineTotalPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-3 gap-3 rounded-[12px] border border-olive-border bg-olive-pale/60 p-4 text-[13px] font-semibold tabular-nums">
              <div>
                <p className="text-[11px] uppercase text-olive-muted">Grand Total</p>
                <p className="mt-0.5 text-[16px] text-olive-dark">
                  {formatINR(viewPurchase.grandTotalPaise)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase text-olive-muted">Paid</p>
                <p className="mt-0.5 text-[16px] text-olive-success">
                  {formatINR(viewPurchase.paidPaise)}
                </p>
              </div>
              <div>
                <p className="text-[11px] uppercase text-olive-muted">Balance</p>
                <p className="mt-0.5 text-[16px] text-olive-warning">
                  {formatINR(viewPurchase.balancePaise)}
                </p>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmNewOpen}
        onClose={() => setConfirmNewOpen(false)}
        onConfirm={() => {
          setConfirmNewOpen(false);
          startNewPurchase();
        }}
        title="Discard Unfinished Purchase?"
        message="You have unsaved entries in the current purchase form. Resetting will clear those lines."
        confirmLabel="Discard & Reset"
        variant="danger"
      />

      <ConfirmDialog
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelPurchase}
        title="Cancel Purchase?"
        message={`Cancelling "${cancelTarget?.purchaseNumber}" reverses purchased stock quantities. Requires zero active payments linked.`}
        confirmLabel="Cancel Purchase"
        requireReason
        reasonLabel="Cancellation Reason"
      />
    </div>
  );
};
