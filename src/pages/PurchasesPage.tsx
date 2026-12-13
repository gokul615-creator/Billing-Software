import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Eye, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { GST_RATE_SLABS, PAYMENT_MODES, PaymentMode } from '@shared/constants/gst';
import {
  BusinessSettingsDTO,
  ProductDTO,
  PurchaseDTO,
} from '@shared/types/api';
import { formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
import {
  calculateDocumentTotals,
  calculateLineItem,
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
import { formatLocalDateInput, unwrapApi } from '../lib/api';

interface PurchaseLineDraft {
  productId: number;
  qtyStr: string;
  unitCostStr: string;
  discountStr: string;
  gstBps: number;
}

type PurchasePaymentChoice = 'PAID' | 'PARTIAL' | 'UNPAID';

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

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<number | undefined>(undefined);
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => formatLocalDateInput());
  const [supplyTypeOverride, setSupplyTypeOverride] = useState<SupplyType>('INTRA_STATE');
  const [lines, setLines] = useState<PurchaseLineDraft[]>([]);
  const [notes, setNotes] = useState('');
  const [paymentChoice, setPaymentChoice] = useState<PurchasePaymentChoice>('UNPAID');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [saving, setSaving] = useState(false);

  const [viewPurchase, setViewPurchase] = useState<PurchaseDTO | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PurchaseDTO | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [purs, prods, sett] = await Promise.all([
        unwrapApi(
          window.api.purchases.list({
            search: search || undefined,
            status: (statusFilter || undefined) as 'DRAFT' | 'RECEIVED' | 'CANCELLED' | undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          }),
        ),
        unwrapApi(window.api.products.list()),
        unwrapApi(window.api.settings.get()),
      ]);
      setPurchases(purs);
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

  const openNewPurchase = useCallback(() => {
    if (products.length === 0) {
      toast.info('Setup required', 'Add at least one active product first.');
      return;
    }
    const firstProd = products[0];
    setEditingDraftId(undefined);
    setSupplierInvoiceNo('');
    setPurchaseDate(formatLocalDateInput());
    setSupplyTypeOverride('INTRA_STATE');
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
    setPaymentChoice('UNPAID');
    setPayAmountStr('');
    setPayMode('BANK_TRANSFER');
    setPayRef('');
    setEditorOpen(true);
  }, [products, toast]);

  useEffect(() => {
    if (openNewOnMount && !loading && settings) {
      openNewPurchase();
      onConsumedOpenNew?.();
    }
  }, [openNewOnMount, loading, settings, openNewPurchase, onConsumedOpenNew]);

  const openDraftEditor = (p: PurchaseDTO) => {
    setEditingDraftId(p.id);
    setSupplierInvoiceNo(p.supplierInvoiceNo);
    setPurchaseDate(p.purchaseDate.slice(0, 10));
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
    setPaymentChoice('UNPAID');
    setPayAmountStr('');
    setEditorOpen(true);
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

  const handleSavePurchase = async (finalize: boolean) => {
    if (lines.length === 0) return;
    if (finalize && paymentChoice === 'PARTIAL' && effectivePaidPaise <= 0) {
      toast.error('Enter paid amount', 'Enter the partial amount paid or choose Unpaid.');
      return;
    }

    setSaving(true);
    try {
      await unwrapApi(
        window.api.purchases.save({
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
      toast.success(finalize ? 'Purchase saved & stock added' : 'Draft saved');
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
          <h2 className="text-lg font-semibold text-olive-dark">Purchases</h2>
          <p className="text-xs text-olive-muted">
            Record stock purchases, update available stock automatically, and manage purchase history.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openNewPurchase}>
          Record Purchase
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search purchase # or bill reference #..."
            className="w-72 flex-1 min-w-[220px]"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-[8px] border border-olive-border bg-white px-3 text-sm text-olive-ink"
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
          <div className="py-12 text-center text-sm text-olive-muted">Loading purchases...</div>
        ) : purchases.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="h-6 w-6" />}
            title="No purchases recorded yet"
            description="Record purchase bills to automatically add purchased quantities to stock."
            action={<Button onClick={openNewPurchase}>Record First Purchase</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-xs font-semibold uppercase tracking-wide text-olive-muted">
                <tr>
                  <th className="px-4 py-3">Purchase #</th>
                  <th className="px-4 py-3">Purchase Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total Amount</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Payment Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {purchases.map((p) => (
                  <tr key={p.id} className="hover:bg-olive-pale/40">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold text-olive-dark">
                        {p.purchaseNumber}
                      </p>
                      {p.supplierInvoiceNo && (
                        <p className="text-[11px] text-olive-muted">Ref: {p.supplierInvoiceNo}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-olive-muted">
                      {p.purchaseDate.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          p.status === 'RECEIVED' ? 'green' : p.status === 'DRAFT' ? 'olive' : 'red'
                        }
                      >
                        {p.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-olive-dark">
                      {formatINR(p.grandTotalPaise)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-olive-error">
                      {formatINR(p.balancePaise)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          p.paymentStatus === 'PAID'
                            ? 'green'
                            : p.paymentStatus === 'PARTIAL'
                              ? 'amber'
                              : 'red'
                        }
                      >
                        {p.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {p.status === 'DRAFT' ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openDraftEditor(p)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Trash2 className="h-3.5 w-3.5 text-olive-error" />}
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
                                icon={<Ban className="h-3.5 w-3.5 text-olive-error" />}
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
        title={editingDraftId ? 'Edit Draft Purchase' : 'Record Purchase'}
        subtitle="Receiving a purchase automatically adds stock to your inventory"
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
              Save Draft
            </Button>
            <Button onClick={() => handleSavePurchase(true)} loading={saving}>
              Save &amp; Receive Stock
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Input
              label="Reference / Bill #"
              value={supplierInvoiceNo}
              onChange={(e) => setSupplierInvoiceNo(e.target.value)}
              placeholder="Optional"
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

          <div className="overflow-x-auto rounded-[10px] border border-olive-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-olive-border bg-olive-pale/70 font-semibold uppercase text-olive-muted">
                <tr>
                  <th className="px-3 py-2.5">Product</th>
                  <th className="w-24 px-2 py-2.5">Qty</th>
                  <th className="w-28 px-2 py-2.5">Purchase Rate (₹)</th>
                  <th className="w-24 px-2 py-2.5">Disc (₹)</th>
                  <th className="w-24 px-2 py-2.5">GST %</th>
                  <th className="w-28 px-3 py-2.5 text-right">Line Total</th>
                  <th className="w-10 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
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
                          className="w-full rounded-[6px] border border-olive-border bg-white px-2 py-1.5 text-xs"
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
                          value={line.unitCostStr}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, unitCostStr: e.target.value } : row,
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
                          value={line.discountStr}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, discountStr: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full rounded-[6px] border border-olive-border px-2 py-1.5 text-right tabular-nums"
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
                          className="w-full rounded-[6px] border border-olive-border bg-white px-2 py-1.5"
                        >
                          {GST_RATE_SLABS.map((g) => (
                            <option key={g.bps} value={g.bps}>
                              {formatGstRate(g.bps)}
                            </option>
                          ))}
                        </select>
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
                Add Product
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-3 rounded-[10px] border border-olive-border bg-olive-pale/40 p-4">
              <div>
                <p className="mb-1.5 text-xs font-medium text-olive-ink">Payment Status</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: 'UNPAID', label: 'Credit (Unpaid)' },
                      { key: 'PARTIAL', label: 'Partial Pay' },
                      { key: 'PAID', label: 'Paid in Full' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setPaymentChoice(opt.key)}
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
                <div className="grid grid-cols-3 gap-2.5">
                  <Input
                    label="Paid (₹)"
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
                label="Notes (Optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Transport / remarks..."
              />
            </div>

            <div className="space-y-1.5 rounded-[10px] border border-olive-border bg-white p-4 text-xs">
              <div className="flex justify-between text-olive-muted">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatINR(docTotals.subtotalPaise)}</span>
              </div>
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
            </div>
          </div>
        </div>
      </Modal>

      {/* View Purchase Details */}
      <Modal
        open={!!viewPurchase}
        onClose={() => setViewPurchase(null)}
        title={`Purchase ${viewPurchase?.purchaseNumber ?? ''}`}
        subtitle={
          viewPurchase
            ? `${viewPurchase.supplierInvoiceNo ? `Ref ${viewPurchase.supplierInvoiceNo} • ` : ''}${viewPurchase.purchaseDate.slice(0, 10)}`
            : ''
        }
        maxWidthClass="max-w-3xl"
      >
        {viewPurchase && (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-[10px] border border-olive-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-olive-border bg-olive-pale text-olive-dark">
                  <tr>
                    <th className="px-3 py-2">Product</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">GST</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-border/60">
                  {viewPurchase.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 font-medium text-olive-ink">{item.productName}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatQty(item.qtyMilli, item.unit)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatINR(item.unitCostPaise)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatINR(item.totalTaxPaise)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {formatINR(item.lineTotalPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-between rounded-[10px] border border-olive-border bg-olive-pale/60 p-3 text-sm font-semibold">
              <span>Grand Total: {formatINR(viewPurchase.grandTotalPaise)}</span>
              <span>Paid: {formatINR(viewPurchase.paidPaise)}</span>
              <span className="text-olive-error">Balance: {formatINR(viewPurchase.balancePaise)}</span>
            </div>
          </div>
        )}
      </Modal>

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
