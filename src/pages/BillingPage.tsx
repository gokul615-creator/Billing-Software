import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Eye,
  FileDown,
  Plus,
  Printer,
  Receipt,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  extractStateCodeFromGstin,
  GST_RATE_SLABS,
  INDIAN_STATES,
  PAYMENT_MODES,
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
  SupplyType,
} from '@shared/utils/gst';
import { formatQty, milliToQty, qtyToMilli } from '@shared/utils/quantity';
import { GarudaLogo } from '../components/common/GarudaLogo';
import { SearchInput } from '../components/common/SearchInput';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { useToast } from '../hooks/useToast';
import { formatLocalDateInput, unwrapApi } from '../lib/api';

interface InvoiceLineDraft {
  productId: number;
  qtyStr: string;
  unitPriceStr: string;
  discountPctStr: string;
  gstBps: number;
}

type BillPaymentChoice = 'PAID' | 'PARTIAL' | 'UNPAID';

interface BillingPageProps {
  currentUser: AuthUserDTO;
  openNewOnMount?: boolean;
  onConsumedOpenNew?: () => void;
}

export const BillingPage: React.FC<BillingPageProps> = ({
  currentUser,
  openNewOnMount,
  onConsumedOpenNew,
}) => {
  const canApplyDiscount = hasPermission(currentUser.role, 'billing.applyDiscount');
  const toast = useToast();
  const [invoices, setInvoices] = useState<SalesInvoiceDTO[]>([]);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [settings, setSettings] = useState<BusinessSettingsDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Invoice creator state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<number | undefined>(undefined);
  const [customerId, setCustomerId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => formatLocalDateInput());
  const [dueDate, setDueDate] = useState('');
  const [supplyTypeOverride, setSupplyTypeOverride] = useState<SupplyType>('INTRA_STATE');
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [extraDiscountStr, setExtraDiscountStr] = useState('0');
  const [notes, setNotes] = useState('');
  const [paymentChoice, setPaymentChoice] = useState<BillPaymentChoice>('PAID');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('CASH');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);

  // Quick Add Customer inside Billing
  const [customerSearch, setCustomerSearch] = useState('');
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustEmail, setQuickCustEmail] = useState('');
  const [quickCustAddress, setQuickCustAddress] = useState('');
  const [quickCustGstin, setQuickCustGstin] = useState('');
  const [quickCustStateCode, setQuickCustStateCode] = useState('33');
  const [quickCustOpeningStr, setQuickCustOpeningStr] = useState('0');
  const [quickCustError, setQuickCustError] = useState<string | null>(null);
  const [quickCustSaving, setQuickCustSaving] = useState(false);

  const [previewInvoice, setPreviewInvoice] = useState<SalesInvoiceDTO | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SalesInvoiceDTO | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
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
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          }),
        ),
        unwrapApi(window.api.customers.list()),
        unwrapApi(window.api.products.list()),
        unwrapApi(window.api.settings.get()),
      ]);
      setInvoices(invs);
      setCustomers(custs.filter((c) => c.isActive));
      setProducts(prods.filter((p) => p.isActive));
      setSettings(sett);
    } catch (err) {
      toast.error('Failed to load invoices', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, paymentFilter, fromDate, toDate, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 150);
    return () => clearTimeout(t);
  }, [loadAll]);

  const productMap = new Map(products.map((p) => [p.id, p]));

  const openNewInvoice = useCallback(() => {
    if (products.length === 0) {
      toast.info('Add products first', 'Add at least one active product before creating a bill.');
      return;
    }
    const firstCust = customers[0];
    const firstProd = products.find((p) => p.stockMilli > 0) ?? products[0];
    setEditingDraftId(undefined);
    setCustomerId(firstCust ? String(firstCust.id) : '');
    setInvoiceDate(formatLocalDateInput());
    setDueDate('');
    setSupplyTypeOverride(determineSupplyType(settings?.stateCode, firstCust?.stateCode));
    setLines([
      {
        productId: firstProd.id,
        qtyStr: '1',
        unitPriceStr: paiseToDecimalString(firstProd.sellingPricePaise),
        discountPctStr: '0',
        gstBps: firstProd.gstBps,
      },
    ]);
    setProductSearch('');
    setCustomerSearch('');
    setExtraDiscountStr('0');
    setNotes('');
    setPaymentChoice('PAID');
    setPayAmountStr('');
    setPayMode('CASH');
    setPayRef('');
    setEditorOpen(true);
  }, [customers, products, settings, toast]);

  useEffect(() => {
    if (openNewOnMount && !loading && settings) {
      openNewInvoice();
      onConsumedOpenNew?.();
    }
  }, [openNewOnMount, loading, settings, openNewInvoice, onConsumedOpenNew]);

  const openDraftEditor = (inv: SalesInvoiceDTO) => {
    setEditingDraftId(inv.id);
    setCustomerId(String(inv.customerId));
    setInvoiceDate(inv.invoiceDate.slice(0, 10));
    setDueDate(inv.dueDate ? inv.dueDate.slice(0, 10) : '');
    setSupplyTypeOverride(inv.supplyType);
    setLines(
      inv.items.map((item) => ({
        productId: item.productId,
        qtyStr: String(milliToQty(item.qtyMilli)),
        unitPriceStr: paiseToDecimalString(item.unitPricePaise),
        discountPctStr: canApplyDiscount ? String(item.discountBps / 100) : '0',
        gstBps: item.gstBps,
      })),
    );
    setProductSearch('');
    setCustomerSearch('');
    setExtraDiscountStr('0');
    setNotes(inv.notes);
    setPaymentChoice('UNPAID');
    setPayAmountStr('');
    setEditorOpen(true);
  };

  const handleCustomerChange = (newId: string) => {
    setCustomerId(newId);
    const cust = customers.find((c) => c.id === Number(newId));
    if (cust) {
      setSupplyTypeOverride(determineSupplyType(settings?.stateCode, cust.stateCode));
    }
  };

  const computedLines = calculateLinesWithExtraDiscount(
    lines.map((l) => ({
      qtyMilli: qtyToMilli(l.qtyStr || '0'),
      unitPricePaise: rupeesToPaise(l.unitPriceStr || '0'),
      discountBps: canApplyDiscount ? Math.round((Number(l.discountPctStr) || 0) * 100) : 0,
      gstBps: l.gstBps,
      supplyType: supplyTypeOverride,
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

  const filteredQuickProducts = productSearch.trim()
    ? products
        .filter((p) => {
          const q = productSearch.trim().toLowerCase();
          return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
        })
        .slice(0, 6)
    : [];

  const addProductLine = (prod: ProductDTO) => {
    setLines((prev) => [
      ...prev,
      {
        productId: prod.id,
        qtyStr: '1',
        unitPriceStr: paiseToDecimalString(prod.sellingPricePaise),
        discountPctStr: '0',
        gstBps: prod.gstBps,
      },
    ]);
    setProductSearch('');
  };

  const openQuickCustomerModal = () => {
    setQuickCustError(null);
    setQuickCustStateCode(settings?.stateCode || '33');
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
          openingBalancePaise: rupeesToPaise(quickCustOpeningStr || '0'),
          creditLimitPaise: null,
          notes: '',
        }),
      );
      setCustomers((prev) => [created, ...prev]);
      setCustomerId(String(created.id));
      setCustomerSearch('');
      setSupplyTypeOverride(determineSupplyType(settings?.stateCode, created.stateCode));
      setQuickCustOpen(false);
      setQuickCustName('');
      setQuickCustPhone('');
      setQuickCustEmail('');
      setQuickCustAddress('');
      setQuickCustGstin('');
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

  const filteredCustomersForSelect = customerSearch.trim()
    ? customers.filter((c) => {
        const q = customerSearch.trim().toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.gstin.toLowerCase().includes(q)
        );
      })
    : customers;

  const handleSave = async (finalize: boolean) => {
    if (!customerId) {
      toast.error('Select a customer', 'Choose an existing customer or add a new one.');
      return;
    }
    if (lines.length === 0) return;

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
          supplyType: supplyTypeOverride,
          finalize,
          extraDiscountPaise: canApplyDiscount ? rupeesToPaise(extraDiscountStr || '0') : 0,
          notes,
          terms: settings?.defaultTerms ?? '',
          items: lines.map((l) => ({
            productId: l.productId,
            qtyMilli: qtyToMilli(l.qtyStr || '0'),
            unitPricePaise: rupeesToPaise(l.unitPriceStr || '0'),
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
      setEditorOpen(false);
      await loadAll();
      if (finalize) {
        setPreviewInvoice(saved);
      }
    } catch (err) {
      toast.error('Invoice error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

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
      toast.success('Draft deleted');
      await loadAll();
    } catch (err) {
      toast.error('Cannot delete draft', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-olive-dark">Sales &amp; Billing</h2>
          <p className="text-xs text-olive-muted">
            Create GST invoices quickly, track payment status, print bills, or download A4 PDFs.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openNewInvoice}>
          Create New Bill
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search invoice #, customer name, or GSTIN..."
            className="w-72 flex-1 min-w-[220px]"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-[8px] border border-olive-border bg-white px-3 text-sm text-olive-ink"
          >
            <option value="">All Status</option>
            <option value="FINALIZED">Finalized</option>
            <option value="DRAFT">Draft</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="h-9 rounded-[8px] border border-olive-border bg-white px-3 text-sm text-olive-ink"
          >
            <option value="">All Payments</option>
            <option value="PAID">Paid</option>
            <option value="PARTIAL">Partial</option>
            <option value="UNPAID">Unpaid</option>
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 rounded-[8px] border border-olive-border px-2.5 text-xs text-olive-ink"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 rounded-[8px] border border-olive-border px-2.5 text-xs text-olive-ink"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-olive-muted">Loading invoices...</div>
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-6 w-6" />}
            title="No sales bills found"
            description="Create your first GST sales invoice to deduct stock automatically and export PDFs."
            action={<Button onClick={openNewInvoice}>Create First Bill</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-xs font-semibold uppercase tracking-wide text-olive-muted">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">GST Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-olive-pale/40">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-olive-dark">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-4 py-3 text-xs text-olive-muted">
                      {inv.invoiceDate.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3 font-medium text-olive-ink">{inv.customerName}</td>
                    <td className="px-4 py-3 text-xs text-olive-muted">
                      {inv.supplyType === 'INTER_STATE' ? 'IGST' : 'CGST + SGST'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          inv.status === 'FINALIZED'
                            ? 'green'
                            : inv.status === 'DRAFT'
                              ? 'olive'
                              : 'red'
                        }
                      >
                        {inv.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          inv.paymentStatus === 'PAID'
                            ? 'green'
                            : inv.paymentStatus === 'PARTIAL'
                              ? 'amber'
                              : 'red'
                        }
                      >
                        {inv.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-olive-dark">
                      {formatINR(inv.grandTotalPaise)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-olive-warning">
                      {formatINR(inv.balancePaise)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {inv.status === 'DRAFT' ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openDraftEditor(inv)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Trash2 className="h-3.5 w-3.5 text-olive-error" />}
                              onClick={() => handleDeleteDraft(inv.id)}
                            />
                          </>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Eye className="h-3.5 w-3.5" />}
                              onClick={() => setPreviewInvoice(inv)}
                              title="Preview Invoice"
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<FileDown className="h-3.5 w-3.5" />}
                              onClick={() => handleExportPdf(inv.id)}
                              title="Download A4 PDF"
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Printer className="h-3.5 w-3.5" />}
                              onClick={() => handlePrint(inv.id)}
                              title="Print / Reprint"
                            />
                            {inv.status === 'FINALIZED' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Ban className="h-3.5 w-3.5 text-olive-error" />}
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

      {/* Fast Single-Screen Invoice Editor Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDraftId ? 'Edit Draft Bill' : 'Create Sales Invoice'}
        subtitle="Select customer, add products, verify GST, and save"
        maxWidthClass="max-w-6xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditorOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={() => handleSave(false)} loading={saving}>
              Save Draft
            </Button>
            <Button onClick={() => handleSave(true)} loading={saving}>
              Save &amp; Generate Invoice
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {/* Customer & Date Row */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
            <div className="md:col-span-3 space-y-2">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <SearchInput
                    value={customerSearch}
                    onChange={setCustomerSearch}
                    placeholder="Search customer by name, phone, or GSTIN..."
                    className="mb-1.5"
                  />
                  <Select
                    label="Customer"
                    required
                    value={customerId}
                    onChange={(e) => handleCustomerChange(e.target.value)}
                  >
                    <option value="">
                      {filteredCustomersForSelect.length === 0
                        ? 'No matching customers — click Add New Customer'
                        : 'Select customer...'}
                    </option>
                    {filteredCustomersForSelect.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.phone ? `• ${c.phone}` : ''}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  icon={<UserPlus className="h-4 w-4 text-olive-primary" />}
                  onClick={openQuickCustomerModal}
                  title="Add New Customer"
                >
                  Add New Customer
                </Button>
              </div>
            </div>

            <Input
              label="Invoice Date"
              type="date"
              required
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />

            <Input
              label="Due Date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />

            <Select
              label="GST Supply Type"
              value={supplyTypeOverride}
              onChange={(e) => setSupplyTypeOverride(e.target.value as SupplyType)}
            >
              <option value="INTRA_STATE">Intra-State (CGST+SGST)</option>
              <option value="INTER_STATE">Inter-State (IGST)</option>
            </Select>
          </div>

          {/* Quick Product Search & Add */}
          <div className="relative">
            <SearchInput
              value={productSearch}
              onChange={setProductSearch}
              placeholder="Quick add product: type product name or code..."
            />
            {filteredQuickProducts.length > 0 && (
              <div className="absolute left-0 right-0 top-10 z-20 rounded-[10px] border border-olive-border bg-white shadow-lg">
                {filteredQuickProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductLine(p)}
                    className="flex w-full items-center justify-between border-b border-olive-border/50 px-4 py-2 text-left text-xs last:border-b-0 hover:bg-olive-pale"
                  >
                    <div>
                      <span className="font-semibold text-olive-dark">{p.name}</span>
                      <span className="ml-2 font-mono text-olive-muted">{p.sku}</span>
                    </div>
                    <div className="flex items-center gap-4 tabular-nums">
                      <span className="text-olive-muted">
                        Stock: {formatQty(p.stockMilli, p.unit)}
                      </span>
                      <span className="font-semibold text-olive-primary">
                        {formatINR(p.sellingPricePaise)} / {p.unit}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Items Table */}
          <div className="overflow-x-auto rounded-[10px] border border-olive-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-olive-border bg-olive-pale/70 font-semibold uppercase text-olive-muted">
                <tr>
                  <th className="px-3 py-2.5">Product</th>
                  <th className="w-24 px-2 py-2.5">Qty</th>
                  <th className="w-28 px-2 py-2.5">Rate (₹)</th>
                  {canApplyDiscount && <th className="w-20 px-2 py-2.5">Disc %</th>}
                  <th className="w-24 px-2 py-2.5">GST %</th>
                  <th className="w-24 px-2 py-2.5 text-right">Taxable</th>
                  <th className="w-24 px-2 py-2.5 text-right">Tax</th>
                  <th className="w-28 px-3 py-2.5 text-right">Total</th>
                  <th className="w-10 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {lines.map((line, idx) => {
                  const prod = productMap.get(line.productId);
                  const calc = computedLines[idx];
                  const exceedsStock =
                    !settings?.allowNegativeStock && prod
                      ? qtyToMilli(line.qtyStr || '0') > prod.stockMilli
                      : false;
                  return (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <select
                          value={line.productId}
                          onChange={(e) => {
                            const selected = productMap.get(Number(e.target.value));
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx && selected
                                  ? {
                                      ...row,
                                      productId: selected.id,
                                      unitPriceStr: paiseToDecimalString(selected.sellingPricePaise),
                                      gstBps: selected.gstBps,
                                    }
                                  : row,
                              ),
                            );
                          }}
                          className="w-full rounded-[6px] border border-olive-border bg-white px-2 py-1.5 text-xs text-olive-ink"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.sku}) — {formatQty(p.stockMilli, p.unit)}
                            </option>
                          ))}
                        </select>
                        {exceedsStock && (
                          <p className="mt-0.5 text-[10px] font-medium text-olive-error">
                            Only {formatQty(prod?.stockMilli ?? 0, prod?.unit)} available
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          step="0.001"
                          min="0.001"
                          value={line.qtyStr}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, qtyStr: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full rounded-[6px] border border-olive-border px-2 py-1.5 text-right tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={line.unitPriceStr}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, unitPriceStr: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full rounded-[6px] border border-olive-border px-2 py-1.5 text-right tabular-nums"
                        />
                      </td>
                      {canApplyDiscount && (
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            max="100"
                            value={line.discountPctStr}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, discountPctStr: e.target.value } : row,
                                ),
                              )
                            }
                            className="w-full rounded-[6px] border border-olive-border px-2 py-1.5 text-right tabular-nums"
                          />
                        </td>
                      )}
                      <td className="px-2 py-2">
                        <select
                          value={line.gstBps}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, gstBps: Number(e.target.value) } : row,
                              ),
                            )
                          }
                          className="w-full rounded-[6px] border border-olive-border bg-white px-2 py-1.5"
                        >
                          {GST_RATE_SLABS.map((g) => (
                            <option key={g.bps} value={g.bps}>
                              {formatGstRate(g.bps)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-olive-muted">
                        {formatINR(calc.taxablePaise)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-olive-muted">
                        {formatINR(calc.totalTaxPaise)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-olive-dark">
                        {formatINR(calc.lineTotalPaise)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded p-1 text-olive-muted hover:bg-[#FBEEEC] hover:text-olive-error"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="border-t border-olive-border bg-olive-pale/50 px-3 py-2">
              <Button
                variant="outline"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  const first = products.find((p) => p.stockMilli > 0) ?? products[0];
                  if (first) addProductLine(first);
                }}
              >
                Add Line
              </Button>
            </div>
          </div>

          {/* Payment Status + Totals */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-3 rounded-[10px] border border-olive-border bg-olive-pale/40 p-4">
              <div className={`grid gap-3 ${canApplyDiscount ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {canApplyDiscount && (
                  <Input
                    label="Extra Bill Discount (₹)"
                    type="number"
                    step="0.01"
                    min="0"
                    value={extraDiscountStr}
                    onChange={(e) => setExtraDiscountStr(e.target.value)}
                  />
                )}
                <Input
                  label="Notes (Optional)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery note / remarks..."
                />
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-olive-ink">Payment Status</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'PAID', label: 'Paid in Full' },
                      { key: 'PARTIAL', label: 'Partial Pay' },
                      { key: 'UNPAID', label: 'Credit (Unpaid)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setPaymentChoice(opt.key);
                        if (opt.key === 'PARTIAL' && !payAmountStr) {
                          setPayAmountStr('');
                        }
                      }}
                      className={`rounded-[8px] border px-2.5 py-2 text-xs font-semibold transition ${
                        paymentChoice === opt.key
                          ? 'border-olive-primary bg-olive-light text-olive-dark'
                          : 'border-olive-border bg-white text-olive-muted hover:bg-olive-pale'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {paymentChoice !== 'UNPAID' && (
                <div className="grid grid-cols-3 gap-2.5 pt-1">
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
                    onChange={(e) => setPayAmountStr(e.target.value)}
                  />
                  <Select
                    label="Payment Mode"
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label="Ref / UTR #"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5 rounded-[10px] border border-olive-border bg-white p-4 text-xs">
              <div className="flex justify-between text-olive-muted">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatINR(docTotals.subtotalPaise)}</span>
              </div>
              {(canApplyDiscount || docTotals.discountPaise > 0) && (
                <div className="flex justify-between text-olive-muted">
                  <span>Discount</span>
                  <span className="tabular-nums">-{formatINR(docTotals.discountPaise)}</span>
                </div>
              )}
              <div className="flex justify-between text-olive-muted">
                <span>Taxable Value</span>
                <span className="tabular-nums">{formatINR(docTotals.taxablePaise)}</span>
              </div>
              {supplyTypeOverride === 'INTER_STATE' ? (
                <div className="flex justify-between text-olive-muted">
                  <span>IGST</span>
                  <span className="tabular-nums">{formatINR(docTotals.igstPaise)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-olive-muted">
                    <span>CGST</span>
                    <span className="tabular-nums">{formatINR(docTotals.cgstPaise)}</span>
                  </div>
                  <div className="flex justify-between text-olive-muted">
                    <span>SGST</span>
                    <span className="tabular-nums">{formatINR(docTotals.sgstPaise)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-olive-muted">
                <span>Round Off</span>
                <span className="tabular-nums">{formatINR(docTotals.roundOffPaise)}</span>
              </div>
              <div className="flex justify-between border-t border-olive-border pt-2 text-base font-bold text-olive-dark">
                <span>Grand Total</span>
                <span className="tabular-nums text-olive-primary">
                  {formatINR(docTotals.grandTotalPaise)}
                </span>
              </div>
              <div className="flex justify-between text-xs font-medium text-olive-muted">
                <span>Balance Due</span>
                <span className="tabular-nums text-olive-warning">
                  {formatINR(balanceDuePaise)}
                </span>
              </div>
              <p className="pt-1 text-[11px] text-olive-muted">
                {amountInWordsINR(docTotals.grandTotalPaise)}
              </p>
            </div>
          </div>
        </div>
      </Modal>

      {/* Quick Add Customer Modal */}
      <Modal
        open={quickCustOpen}
        onClose={() => {
          if (!quickCustSaving) {
            setQuickCustError(null);
            setQuickCustOpen(false);
          }
        }}
        title="Add New Customer"
        subtitle="Customer will be saved and selected automatically on your current invoice"
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button
              variant="outline"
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
        <form id="quick-customer-form" onSubmit={handleQuickCreateCustomer} className="space-y-3">
          {quickCustError && (
            <div
              role="alert"
              className="rounded-[8px] border border-olive-error/30 bg-[#FBEEEC] px-3 py-2 text-xs font-medium text-olive-error"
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
        </form>
      </Modal>

      {/* Invoice Preview Modal with GARUDA PACKS Olive-Green Branding */}
      <Modal
        open={!!previewInvoice}
        onClose={() => setPreviewInvoice(null)}
        title={`Invoice ${previewInvoice?.invoiceNumber ?? ''}`}
        subtitle={
          previewInvoice
            ? `${previewInvoice.customerName} • ${previewInvoice.invoiceDate.slice(0, 10)}`
            : ''
        }
        maxWidthClass="max-w-4xl"
        footer={
          previewInvoice && (
            <>
              <Button variant="outline" onClick={() => setPreviewInvoice(null)}>
                Close
              </Button>
              <Button
                variant="outline"
                icon={<FileDown className="h-4 w-4" />}
                onClick={() => handleExportPdf(previewInvoice.id)}
              >
                Download PDF
              </Button>
              <Button
                icon={<Printer className="h-4 w-4" />}
                onClick={() => handlePrint(previewInvoice.id)}
              >
                Print Invoice
              </Button>
            </>
          )
        }
      >
        {previewInvoice && (
          <div className="space-y-4 rounded-[10px] border border-olive-primary/50 bg-white p-5 text-xs">
            <div className="flex items-start justify-between border-b border-olive-border pb-3">
              <div className="flex items-start gap-3">
                <GarudaLogo logoDataUrl={settings?.logoDataUrl} showText={false} />
                <div>
                  <h3 className="text-base font-bold text-olive-dark">
                    {previewInvoice.businessNameSnapshot || settings?.businessName || 'GARUDA PACKS'}
                  </h3>
                  <p className="text-olive-muted">{previewInvoice.businessAddressSnapshot}</p>
                  <p className="font-mono text-olive-ink">
                    GSTIN: {previewInvoice.businessGstinSnapshot || 'Unregistered'}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold tracking-wide text-olive-primary">TAX INVOICE</p>
                <p className="font-mono font-semibold text-olive-dark">
                  {previewInvoice.invoiceNumber}
                </p>
                <p className="text-olive-muted">
                  Date: {previewInvoice.invoiceDate.slice(0, 10)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-[8px] border border-olive-border bg-olive-pale/50 p-3">
              <div>
                <p className="text-[10px] font-semibold uppercase text-olive-primary">Billed To</p>
                <p className="font-semibold text-olive-dark">{previewInvoice.customerName}</p>
                <p className="text-olive-muted">{previewInvoice.customerAddress || '—'}</p>
                <p className="font-mono text-olive-muted">
                  GSTIN: {previewInvoice.customerGstin || 'Unregistered'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-semibold uppercase text-olive-primary">
                  Payment Summary
                </p>
                <p>
                  Status: <strong>{previewInvoice.paymentStatus}</strong>
                </p>
                <p>Amount Paid: {formatINR(previewInvoice.paidPaise)}</p>
                <p className="font-semibold text-olive-warning">
                  Balance Due: {formatINR(previewInvoice.balancePaise)}
                </p>
              </div>
            </div>

            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-y border-olive-border bg-olive-pale text-olive-dark">
                <tr>
                  <th className="px-2 py-2">#</th>
                  <th className="px-2 py-2">Product</th>
                  <th className="px-2 py-2 text-right">Qty</th>
                  <th className="px-2 py-2 text-right">Rate</th>
                  <th className="px-2 py-2 text-right">Taxable</th>
                  <th className="px-2 py-2 text-right">GST</th>
                  <th className="px-2 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {previewInvoice.items.map((item, i) => (
                  <tr key={item.id}>
                    <td className="px-2 py-2">{i + 1}</td>
                    <td className="px-2 py-2 font-medium text-olive-ink">{item.productName}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatQty(item.qtyMilli, item.unit)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatINR(item.unitPricePaise)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatINR(item.taxablePaise)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatGstRate(item.gstBps)} ({formatINR(item.totalTaxPaise)})
                    </td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums text-olive-dark">
                      {formatINR(item.lineTotalPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex items-end justify-between border-t border-olive-border pt-3">
              <p className="max-w-md text-olive-muted">
                <strong>In Words:</strong> {amountInWordsINR(previewInvoice.grandTotalPaise)}
              </p>
              <div className="w-60 space-y-1 text-right">
                <p>Taxable: {formatINR(previewInvoice.taxablePaise)}</p>
                {previewInvoice.supplyType === 'INTER_STATE' ? (
                  <p>IGST: {formatINR(previewInvoice.igstPaise)}</p>
                ) : (
                  <>
                    <p>CGST: {formatINR(previewInvoice.cgstPaise)}</p>
                    <p>SGST: {formatINR(previewInvoice.sgstPaise)}</p>
                  </>
                )}
                <p className="text-sm font-bold text-olive-primary">
                  Grand Total: {formatINR(previewInvoice.grandTotalPaise)}
                </p>
              </div>
            </div>
          </div>
        )}
      </Modal>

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
