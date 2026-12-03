import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Eye, FileDown, Plus, Printer, Receipt, Trash2 } from 'lucide-react';
import { GST_RATE_SLABS, PAYMENT_MODES, PaymentMode } from '@shared/constants/gst';
import {
  BusinessSettingsDTO,
  CustomerDTO,
  ProductDTO,
  SalesInvoiceDTO,
} from '@shared/types/api';
import { amountInWordsINR, formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
import {
  calculateDocumentTotals,
  calculateLinesWithExtraDiscount,
  determineSupplyType,
  formatGstRate,
  SupplyType,
} from '@shared/utils/gst';
import { formatQty, milliToQty, qtyToMilli } from '@shared/utils/quantity';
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
import { unwrapApi } from '../lib/api';

interface InvoiceLineDraft {
  productId: number;
  qtyStr: string;
  unitPriceStr: string;
  discountPctStr: string;
  gstBps: number;
}

interface BillingPageProps {
  openNewOnMount?: boolean;
  onConsumedOpenNew?: () => void;
}

export const BillingPage: React.FC<BillingPageProps> = ({ openNewOnMount, onConsumedOpenNew }) => {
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
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [supplyTypeOverride, setSupplyTypeOverride] = useState<SupplyType>('INTRA_STATE');
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);
  const [extraDiscountStr, setExtraDiscountStr] = useState('0');
  const [notes, setNotes] = useState('');
  const [payNow, setPayNow] = useState(true);
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('CASH');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);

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
            paymentStatus: (paymentFilter || undefined) as 'UNPAID' | 'PARTIAL' | 'PAID' | undefined,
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
    if (customers.length === 0 || products.length === 0) {
      toast.info('Setup required', 'Add at least one active customer and one active product first.');
      return;
    }
    const firstCust = customers[0];
    const firstProd = products.find((p) => p.stockMilli > 0) ?? products[0];
    setEditingDraftId(undefined);
    setCustomerId(String(firstCust.id));
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setDueDate('');
    setSupplyTypeOverride(determineSupplyType(settings?.stateCode, firstCust.stateCode));
    setLines([
      {
        productId: firstProd.id,
        qtyStr: '1',
        unitPriceStr: paiseToDecimalString(firstProd.sellingPricePaise),
        discountPctStr: '0',
        gstBps: firstProd.gstBps,
      },
    ]);
    setExtraDiscountStr('0');
    setNotes('');
    setPayNow(false);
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
        discountPctStr: String(item.discountBps / 100),
        gstBps: item.gstBps,
      })),
    );
    setExtraDiscountStr('0');
    setNotes(inv.notes);
    setPayNow(false);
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
      discountBps: Math.round((Number(l.discountPctStr) || 0) * 100),
      gstBps: l.gstBps,
      supplyType: supplyTypeOverride,
    })),
    rupeesToPaise(extraDiscountStr || '0'),
  );

  const docTotals = calculateDocumentTotals(
    computedLines,
    settings?.enableRoundOff ?? true,
  );

  const handleSave = async (finalize: boolean) => {
    if (!customerId || lines.length === 0) return;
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
          extraDiscountPaise: rupeesToPaise(extraDiscountStr || '0'),
          notes,
          terms: settings?.defaultTerms ?? '',
          items: lines.map((l) => ({
            productId: l.productId,
            qtyMilli: qtyToMilli(l.qtyStr || '0'),
            unitPricePaise: rupeesToPaise(l.unitPriceStr || '0'),
            discountBps: Math.round((Number(l.discountPctStr) || 0) * 100),
            discountPaise: 0,
            gstBps: l.gstBps,
          })),
          initialPayment:
            finalize && payNow && rupeesToPaise(payAmountStr || '0') > 0
              ? {
                  amountPaise: rupeesToPaise(payAmountStr),
                  paymentMode: payMode,
                  referenceNo: payRef,
                  notes: '',
                }
              : undefined,
        }),
      );
      toast.success(
        finalize ? `Invoice ${saved.invoiceNumber} finalized` : 'Draft invoice saved',
      );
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
        toast.success('PDF Exported', `Saved to ${res.filePath}`);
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
          <h2 className="text-lg font-semibold text-slate-900">Sales & GST Billing</h2>
          <p className="text-xs text-slate-500">
            Generate GST-compliant wholesale tax invoices, export A4 PDFs, print, and track payment status.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openNewInvoice}>
          New GST Invoice
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search invoice #, customer name, or GSTIN..."
            className="w-72 flex-1 min-w-[220px]"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">All Status</option>
            <option value="FINALIZED">Finalized</option>
            <option value="DRAFT">Draft</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">All Payment Status</option>
            <option value="PAID">Paid</option>
            <option value="PARTIAL">Partially Paid</option>
            <option value="UNPAID">Unpaid</option>
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs text-slate-700"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs text-slate-700"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading invoices...</div>
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-6 w-6" />}
            title="No sales invoices found"
            description="Create your first wholesale GST invoice to automatically deduct stock and generate PDFs."
            action={<Button onClick={openNewInvoice}>Create First Invoice</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Tax Type</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{inv.invoiceDate.slice(0, 10)}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{inv.customerName}</p>
                      {inv.customerGstin && (
                        <p className="font-mono text-[10px] text-slate-400">{inv.customerGstin}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {inv.supplyType === 'INTER_STATE' ? 'IGST' : 'CGST+SGST'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          inv.status === 'FINALIZED'
                            ? 'green'
                            : inv.status === 'DRAFT'
                              ? 'blue'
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
                              : 'slate'
                        }
                      >
                        {inv.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatINR(inv.grandTotalPaise)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-amber-700">
                      {formatINR(inv.balancePaise)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {inv.status === 'DRAFT' ? (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => openDraftEditor(inv)}>
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" />}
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
                              title="Export PDF"
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Printer className="h-3.5 w-3.5" />}
                              onClick={() => handlePrint(inv.id)}
                              title="Print Invoice"
                            />
                            {inv.status === 'FINALIZED' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Ban className="h-3.5 w-3.5 text-rose-600" />}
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

      {/* Invoice Editor Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDraftId ? 'Edit Draft Invoice' : 'Create Wholesale GST Invoice'}
        subtitle="Finalizing assigns a sequential invoice number and deducts stock atomically"
        maxWidthClass="max-w-6xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditorOpen(false)} disabled={saving}>
              Close
            </Button>
            <Button variant="secondary" onClick={() => handleSave(false)} loading={saving}>
              Save Draft
            </Button>
            <Button onClick={() => handleSave(true)} loading={saving}>
              Finalize & Generate Invoice
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
            <div className="md:col-span-2">
              <Select
                label="Customer (Billed To)"
                required
                value={customerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.stateCode ? `(${c.stateCode})` : ''}
                  </option>
                ))}
              </Select>
            </div>
            <Input
              label="Invoice Date"
              type="date"
              required
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
            <Input
              label="Due Date (Optional)"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
            <Select
              label="Supply Type (GST Mode)"
              value={supplyTypeOverride}
              onChange={(e) => setSupplyTypeOverride(e.target.value as SupplyType)}
            >
              <option value="INTRA_STATE">Intra-State (CGST + SGST)</option>
              <option value="INTER_STATE">Inter-State (IGST)</option>
            </Select>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Product (Stock)</th>
                  <th className="w-24 px-2 py-2.5">Qty</th>
                  <th className="w-28 px-2 py-2.5">Rate (₹)</th>
                  <th className="w-20 px-2 py-2.5">Disc %</th>
                  <th className="w-24 px-2 py-2.5">GST %</th>
                  <th className="w-24 px-2 py-2.5 text-right">Taxable</th>
                  <th className="w-24 px-2 py-2.5 text-right">Tax</th>
                  <th className="w-28 px-3 py-2.5 text-right">Total</th>
                  <th className="w-10 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => {
                  const prod = productMap.get(line.productId);
                  const calc = computedLines[idx];
                  const exceedsStock = prod ? qtyToMilli(line.qtyStr || '0') > prod.stockMilli : false;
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
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.sku}) — Avail: {formatQty(p.stockMilli, p.unit)}
                            </option>
                          ))}
                        </select>
                        {exceedsStock && (
                          <p className="mt-0.5 text-[10px] font-medium text-rose-600">
                            Exceeds available stock ({formatQty(prod?.stockMilli ?? 0, prod?.unit)})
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
                              prev.map((row, i) => (i === idx ? { ...row, qtyStr: e.target.value } : row)),
                            )
                          }
                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-right tabular-nums"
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
                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-right tabular-nums"
                        />
                      </td>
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
                          className="w-full rounded border border-slate-300 px-2 py-1.5 text-right tabular-nums"
                        />
                      </td>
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
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                        >
                          {GST_RATE_SLABS.map((g) => (
                            <option key={g.bps} value={g.bps}>
                              {formatGstRate(g.bps)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                        {formatINR(calc.taxablePaise)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                        {formatINR(calc.totalTaxPaise)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                        {formatINR(calc.lineTotalPaise)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
            <div className="border-t border-slate-100 bg-slate-50 px-3 py-2">
              <Button
                variant="outline"
                size="sm"
                icon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  const first = products.find((p) => p.stockMilli > 0) ?? products[0];
                  if (!first) return;
                  setLines((prev) => [
                    ...prev,
                    {
                      productId: first.id,
                      qtyStr: '1',
                      unitPriceStr: paiseToDecimalString(first.sellingPricePaise),
                      discountPctStr: '0',
                      gstBps: first.gstBps,
                    },
                  ]);
                }}
              >
                Add Product Line
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Extra Invoice Discount (₹)"
                  type="number"
                  step="0.01"
                  min="0"
                  value={extraDiscountStr}
                  onChange={(e) => setExtraDiscountStr(e.target.value)}
                />
                <Input
                  label="Notes / Vehicle / E-Way Ref"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 pt-1 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={payNow}
                  onChange={(e) => {
                    setPayNow(e.target.checked);
                    if (e.target.checked) {
                      setPayAmountStr(paiseToDecimalString(docTotals.grandTotalPaise));
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
                Record Immediate Customer Payment
              </label>

              {payNow && (
                <div className="grid grid-cols-3 gap-2.5">
                  <Input
                    label="Received (₹)"
                    type="number"
                    step="0.01"
                    value={payAmountStr}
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
                    label="Ref / UTR"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-4 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Gross Subtotal</span>
                <span className="tabular-nums">{formatINR(docTotals.subtotalPaise)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Total Discount</span>
                <span className="tabular-nums">-{formatINR(docTotals.discountPaise)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Taxable Value</span>
                <span className="tabular-nums">{formatINR(docTotals.taxablePaise)}</span>
              </div>
              {supplyTypeOverride === 'INTER_STATE' ? (
                <div className="flex justify-between text-slate-600">
                  <span>IGST</span>
                  <span className="tabular-nums">{formatINR(docTotals.igstPaise)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>CGST</span>
                    <span className="tabular-nums">{formatINR(docTotals.cgstPaise)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>SGST</span>
                    <span className="tabular-nums">{formatINR(docTotals.sgstPaise)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-slate-500">
                <span>Round Off</span>
                <span className="tabular-nums">{formatINR(docTotals.roundOffPaise)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-brand-700">
                <span>Grand Total</span>
                <span className="tabular-nums">{formatINR(docTotals.grandTotalPaise)}</span>
              </div>
              <p className="pt-1 text-[11px] text-slate-500">{amountInWordsINR(docTotals.grandTotalPaise)}</p>
            </div>
          </div>
        </div>
      </Modal>

      {/* Invoice Preview Modal */}
      <Modal
        open={!!previewInvoice}
        onClose={() => setPreviewInvoice(null)}
        title={`Tax Invoice ${previewInvoice?.invoiceNumber ?? ''}`}
        subtitle={previewInvoice ? `${previewInvoice.customerName} • ${previewInvoice.invoiceDate.slice(0, 10)}` : ''}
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
                Export A4 PDF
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
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 text-xs">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {previewInvoice.businessNameSnapshot || settings?.businessName}
                </h3>
                <p className="text-slate-600">{previewInvoice.businessAddressSnapshot}</p>
                <p className="font-mono text-slate-700">
                  GSTIN: {previewInvoice.businessGstinSnapshot || 'Unregistered'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold text-brand-700">TAX INVOICE</p>
                <p className="font-mono font-semibold">{previewInvoice.invoiceNumber}</p>
                <p className="text-slate-500">Date: {previewInvoice.invoiceDate.slice(0, 10)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-lg bg-slate-50 p-3">
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Billed To</p>
                <p className="font-semibold text-slate-900">{previewInvoice.customerName}</p>
                <p className="text-slate-600">{previewInvoice.customerAddress || '—'}</p>
                <p className="font-mono text-slate-600">
                  GSTIN: {previewInvoice.customerGstin || 'Unregistered'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-semibold uppercase text-slate-500">Payment Summary</p>
                <p>Status: <strong>{previewInvoice.paymentStatus}</strong></p>
                <p>Paid: {formatINR(previewInvoice.paidPaise)}</p>
                <p className="font-semibold text-amber-700">
                  Balance: {formatINR(previewInvoice.balancePaise)}
                </p>
              </div>
            </div>

            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-y border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-2 py-2">#</th>
                  <th className="px-2 py-2">Product</th>
                  <th className="px-2 py-2">HSN</th>
                  <th className="px-2 py-2 text-right">Qty</th>
                  <th className="px-2 py-2 text-right">Rate</th>
                  <th className="px-2 py-2 text-right">Taxable</th>
                  <th className="px-2 py-2 text-right">GST</th>
                  <th className="px-2 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewInvoice.items.map((item, i) => (
                  <tr key={item.id}>
                    <td className="px-2 py-2">{i + 1}</td>
                    <td className="px-2 py-2 font-medium">{item.productName}</td>
                    <td className="px-2 py-2 font-mono">{item.hsnCode || '—'}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatQty(item.qtyMilli, item.unit)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatINR(item.unitPricePaise)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatINR(item.taxablePaise)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {formatGstRate(item.gstBps)} ({formatINR(item.totalTaxPaise)})
                    </td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">
                      {formatINR(item.lineTotalPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex items-end justify-between border-t border-slate-200 pt-3">
              <p className="max-w-md text-slate-600">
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
                <p className="text-sm font-bold text-slate-900">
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
