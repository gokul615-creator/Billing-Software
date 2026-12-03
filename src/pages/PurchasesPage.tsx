import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Eye, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { GST_RATE_SLABS, PAYMENT_MODES, PaymentMode } from '@shared/constants/gst';
import {
  BusinessSettingsDTO,
  ProductDTO,
  PurchaseDTO,
  SupplierDTO,
} from '@shared/types/api';
import { formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
import {
  calculateDocumentTotals,
  calculateLineItem,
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

interface PurchaseLineDraft {
  productId: number;
  qtyStr: string;
  unitCostStr: string;
  discountStr: string;
  gstBps: number;
}

export const PurchasesPage: React.FC = () => {
  const toast = useToast();
  const [purchases, setPurchases] = useState<PurchaseDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [settings, setSettings] = useState<BusinessSettingsDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<number | undefined>(undefined);
  const [supplierId, setSupplierId] = useState('');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [supplyTypeOverride, setSupplyTypeOverride] = useState<SupplyType>('INTRA_STATE');
  const [lines, setLines] = useState<PurchaseLineDraft[]>([]);
  const [notes, setNotes] = useState('');
  const [payNow, setPayNow] = useState(false);
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);

  const [viewPurchase, setViewPurchase] = useState<PurchaseDTO | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PurchaseDTO | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [purs, supps, prods, sett] = await Promise.all([
        unwrapApi(
          window.api.purchases.list({
            search: search || undefined,
            status: (statusFilter || undefined) as 'DRAFT' | 'RECEIVED' | 'CANCELLED' | undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          }),
        ),
        unwrapApi(window.api.suppliers.list()),
        unwrapApi(window.api.products.list()),
        unwrapApi(window.api.settings.get()),
      ]);
      setPurchases(purs);
      setSuppliers(supps.filter((s) => s.isActive));
      setProducts(prods.filter((p) => p.isActive));
      setSettings(sett);
    } catch (err) {
      toast.error('Failed to load purchases', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, fromDate, toDate, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 150);
    return () => clearTimeout(t);
  }, [loadAll]);

  const productMap = new Map(products.map((p) => [p.id, p]));

  const openNewPurchase = () => {
    if (suppliers.length === 0 || products.length === 0) {
      toast.info('Setup required', 'Add at least one active supplier and one active product first.');
      return;
    }
    const firstSupp = suppliers[0];
    const firstProd = products[0];
    setEditingDraftId(undefined);
    setSupplierId(String(firstSupp.id));
    setSupplierInvoiceNo('');
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setDueDate('');
    setSupplyTypeOverride(determineSupplyType(settings?.stateCode, firstSupp.stateCode));
    setLines([
      {
        productId: firstProd.id,
        qtyStr: '10',
        unitCostStr: paiseToDecimalString(firstProd.purchasePricePaise),
        discountStr: '0',
        gstBps: firstProd.gstBps,
      },
    ]);
    setNotes('');
    setPayNow(false);
    setPayAmountStr('');
    setPayMode('BANK_TRANSFER');
    setPayRef('');
    setEditorOpen(true);
  };

  const openDraftEditor = (p: PurchaseDTO) => {
    setEditingDraftId(p.id);
    setSupplierId(String(p.supplierId));
    setSupplierInvoiceNo(p.supplierInvoiceNo);
    setPurchaseDate(p.purchaseDate.slice(0, 10));
    setDueDate(p.dueDate ? p.dueDate.slice(0, 10) : '');
    setSupplyTypeOverride(p.supplyType);
    setLines(
      p.items.map((item) => ({
        productId: item.productId,
        qtyStr: String(milliToQty(item.qtyMilli)),
        unitCostStr: paiseToDecimalString(item.unitCostPaise),
        discountStr: paiseToDecimalString(item.discountPaise),
        gstBps: item.gstBps,
      })),
    );
    setNotes(p.notes);
    setPayNow(false);
    setPayAmountStr('');
    setEditorOpen(true);
  };

  const handleSupplierChange = (newSupplierId: string) => {
    setSupplierId(newSupplierId);
    const supp = suppliers.find((s) => s.id === Number(newSupplierId));
    if (supp) {
      setSupplyTypeOverride(determineSupplyType(settings?.stateCode, supp.stateCode));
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

  const handleSavePurchase = async (finalize: boolean) => {
    if (!supplierId || lines.length === 0) return;
    setSaving(true);
    try {
      await unwrapApi(
        window.api.purchases.save({
          id: editingDraftId,
          supplierId: Number(supplierId),
          supplierInvoiceNo,
          purchaseDate,
          dueDate: dueDate || null,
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
        finalize ? 'Purchase received & stock updated' : 'Purchase draft saved',
      );
      setEditorOpen(false);
      await loadAll();
    } catch (err) {
      toast.error('Failed to save purchase', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleCancelPurchase = async (reason?: string) => {
    if (!cancelTarget || !reason) return;
    await unwrapApi(window.api.purchases.cancel({ id: cancelTarget.id, reason }));
    toast.success('Purchase cancelled and stock reversed');
    setCancelTarget(null);
    await loadAll();
  };

  const handleDeleteDraft = async (id: number) => {
    try {
      await unwrapApi(window.api.purchases.deleteDraft(id));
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
          <h2 className="text-lg font-semibold text-slate-900">Purchase Management</h2>
          <p className="text-xs text-slate-500">
            Record incoming stock from suppliers, input GST, and track supplier payables.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openNewPurchase}>
          Record Purchase
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search purchase #, supplier bill #, or supplier..."
            className="w-72 flex-1 min-w-[220px]"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">All Statuses</option>
            <option value="RECEIVED">Received</option>
            <option value="DRAFT">Draft</option>
            <option value="CANCELLED">Cancelled</option>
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
          <div className="py-12 text-center text-sm text-slate-500">Loading purchases...</div>
        ) : purchases.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="h-6 w-6" />}
            title="No purchase records found"
            description="Record supplier purchases to automatically add inventory and track payables."
            action={<Button onClick={openNewPurchase}>Record First Purchase</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Purchase #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold text-slate-900">{p.purchaseNumber}</p>
                      {p.supplierInvoiceNo && (
                        <p className="text-[11px] text-slate-500">Bill: {p.supplierInvoiceNo}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.purchaseDate.slice(0, 10)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{p.supplierName}</td>
                    <td className="px-4 py-3">
                      <Badge tone={p.status === 'RECEIVED' ? 'green' : p.status === 'DRAFT' ? 'blue' : 'red'}>
                        {p.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          p.paymentStatus === 'PAID'
                            ? 'green'
                            : p.paymentStatus === 'PARTIAL'
                              ? 'amber'
                              : 'slate'
                        }
                      >
                        {p.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatINR(p.grandTotalPaise)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-rose-700">
                      {formatINR(p.balancePaise)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {p.status === 'DRAFT' ? (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => openDraftEditor(p)}>
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Trash2 className="h-3.5 w-3.5 text-rose-600" />}
                              onClick={() => handleDeleteDraft(p.id)}
                            />
                          </>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Eye className="h-3.5 w-3.5" />}
                              onClick={() => setViewPurchase(p)}
                            >
                              View
                            </Button>
                            {p.status === 'RECEIVED' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Ban className="h-3.5 w-3.5 text-rose-600" />}
                                onClick={() => setCancelTarget(p)}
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

      {/* Purchase Editor Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingDraftId ? 'Edit Draft Purchase' : 'Record New Purchase'}
        subtitle="Receiving a purchase increases product stock and records input GST atomically"
        maxWidthClass="max-w-5xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditorOpen(false)} disabled={saving}>
              Close
            </Button>
            <Button
              variant="secondary"
              onClick={() => handleSavePurchase(false)}
              loading={saving}
            >
              Save as Draft
            </Button>
            <Button onClick={() => handleSavePurchase(true)} loading={saving}>
              Receive & Update Stock
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
            <div className="md:col-span-2">
              <Select
                label="Supplier"
                required
                value={supplierId}
                onChange={(e) => handleSupplierChange(e.target.value)}
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.stateCode ? `(${s.stateCode})` : ''}
                  </option>
                ))}
              </Select>
            </div>
            <Input
              label="Supplier Bill #"
              value={supplierInvoiceNo}
              onChange={(e) => setSupplierInvoiceNo(e.target.value)}
              placeholder="e.g. SUP-4421"
            />
            <Input
              label="Purchase Date"
              type="date"
              required
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
            <Select
              label="GST Supply Type"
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
                  <th className="px-3 py-2.5">Product</th>
                  <th className="w-24 px-2 py-2.5">Qty</th>
                  <th className="w-28 px-2 py-2.5">Cost / Unit (₹)</th>
                  <th className="w-24 px-2 py-2.5">Disc (₹)</th>
                  <th className="w-24 px-2 py-2.5">GST %</th>
                  <th className="w-28 px-3 py-2.5 text-right">Line Total</th>
                  <th className="w-10 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => {
                  const calc = computedLines[idx];
                  return (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <select
                          value={line.productId}
                          onChange={(e) => {
                            const prod = productMap.get(Number(e.target.value));
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx && prod
                                  ? {
                                      ...row,
                                      productId: prod.id,
                                      unitCostStr: paiseToDecimalString(prod.purchasePricePaise),
                                      gstBps: prod.gstBps,
                                    }
                                  : row,
                              ),
                            );
                          }}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.sku}) [{p.unit}]
                            </option>
                          ))}
                        </select>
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
                          value={line.unitCostStr}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, unitCostStr: e.target.value } : row,
                              ),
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
                          value={line.discountStr}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, discountStr: e.target.value } : row,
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
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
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
                  const first = products[0];
                  if (!first) return;
                  setLines((prev) => [
                    ...prev,
                    {
                      productId: first.id,
                      qtyStr: '1',
                      unitCostStr: paiseToDecimalString(first.purchasePricePaise),
                      discountStr: '0',
                      gstBps: first.gstBps,
                    },
                  ]);
                }}
              >
                Add Item Line
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={payNow}
                  onChange={(e) => {
                    setPayNow(e.target.checked);
                    if (e.target.checked && !payAmountStr) {
                      setPayAmountStr(paiseToDecimalString(docTotals.grandTotalPaise));
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                />
                Record Supplier Payment Now
              </label>
              {payNow && (
                <div className="grid grid-cols-3 gap-2.5 pt-1">
                  <Input
                    label="Paid (₹)"
                    type="number"
                    step="0.01"
                    value={payAmountStr}
                    onChange={(e) => setPayAmountStr(e.target.value)}
                  />
                  <Select
                    label="Mode"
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
              <Input
                label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Transport / LR number or remarks..."
              />
            </div>

            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-4 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatINR(docTotals.subtotalPaise)}</span>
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
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                <span>Grand Total</span>
                <span className="tabular-nums">{formatINR(docTotals.grandTotalPaise)}</span>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {/* View Purchase Details */}
      <Modal
        open={!!viewPurchase}
        onClose={() => setViewPurchase(null)}
        title={`Purchase ${viewPurchase?.purchaseNumber ?? ''}`}
        subtitle={viewPurchase ? `${viewPurchase.supplierName} • ${viewPurchase.purchaseDate.slice(0, 10)}` : ''}
        maxWidthClass="max-w-3xl"
      >
        {viewPurchase && (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Product</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Cost</th>
                    <th className="px-3 py-2 text-right">GST</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {viewPurchase.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-medium">{item.productName}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQty(item.qtyMilli, item.unit)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatINR(item.unitCostPaise)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatINR(item.totalTaxPaise)}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatINR(item.lineTotalPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-between rounded-lg bg-slate-50 p-3 text-sm font-semibold">
              <span>Grand Total: {formatINR(viewPurchase.grandTotalPaise)}</span>
              <span>Paid: {formatINR(viewPurchase.paidPaise)}</span>
              <span className="text-rose-700">Balance: {formatINR(viewPurchase.balancePaise)}</span>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleCancelPurchase}
        title="Cancel Purchase Bill?"
        message={`Cancelling "${cancelTarget?.purchaseNumber}" reverses all purchased stock quantities. Requires zero active payments linked.`}
        confirmLabel="Cancel Purchase"
        requireReason
        reasonLabel="Cancellation Reason"
      />
    </div>
  );
};
