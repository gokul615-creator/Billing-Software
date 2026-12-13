import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, Ban, CreditCard, Plus } from 'lucide-react';
import { PAYMENT_MODES, PaymentMode } from '@shared/constants/gst';
import { hasPermission } from '@shared/constants/permissions';
import {
  AuthUserDTO,
  CustomerDTO,
  PaymentDTO,
  SalesInvoiceDTO,
} from '@shared/types/api';
import { formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
import { SearchInput } from '../components/common/SearchInput';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { CurrencyInput } from '../components/ui/CurrencyInput';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { useToast } from '../hooks/useToast';
import { formatLocalDateInput, unwrapApi } from '../lib/api';

export const PaymentsPage: React.FC<{ currentUser: AuthUserDTO }> = ({ currentUser }) => {
  const canVoid = hasPermission(currentUser.role, 'payments.void');
  const toast = useToast();
  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState('');

  // Payment Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => formatLocalDateInput());
  const [amountPaise, setAmountPaise] = useState(0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [openBills, setOpenBills] = useState<
    Array<{ id: number; number: string; date: string; balancePaise: number; allocStr: string }>
  >([]);
  const [saving, setSaving] = useState(false);

  const [voidTarget, setVoidTarget] = useState<PaymentDTO | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pays, custs] = await Promise.all([
        unwrapApi(
          window.api.payments.list({
            search: search || undefined,
            partyType: 'CUSTOMER',
            paymentMode: (modeFilter || undefined) as PaymentMode | undefined,
          }),
        ),
        unwrapApi(window.api.customers.list()),
      ]);
      setPayments(pays);
      setCustomers(custs);
    } catch (err) {
      toast.error('Failed to load payments', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, modeFilter, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 150);
    return () => clearTimeout(t);
  }, [loadAll]);

  const loadOpenBillsForCustomer = useCallback(async (idStr: string) => {
    if (!idStr) {
      setOpenBills([]);
      return;
    }
    const id = Number(idStr);
    const invs: SalesInvoiceDTO[] = await unwrapApi(
      window.api.invoices.list({ customerId: id, status: 'FINALIZED' }),
    );
    setOpenBills(
      invs
        .filter((i) => i.balancePaise > 0)
        .map((i) => ({
          id: i.id,
          number: i.invoiceNumber,
          date: i.invoiceDate.slice(0, 10),
          balancePaise: i.balancePaise,
          allocStr: '',
        })),
    );
  }, []);

  const openModal = (preselectId?: number) => {
    if (customers.length === 0) {
      toast.info('Customer required', 'Add a customer first before recording a payment.');
      return;
    }
    const targetId = String(preselectId ?? customers[0].id);
    setPartyId(targetId);
    setPaymentDate(formatLocalDateInput());
    setAmountPaise(0);
    setPaymentMode('UPI');
    setReferenceNo('');
    setNotes('');
    setModalOpen(true);
    void loadOpenBillsForCustomer(targetId);
  };

  const autoAllocateFifo = (totalPaise: number) => {
    let remaining = totalPaise;
    setOpenBills((prev) =>
      prev.map((bill) => {
        if (remaining <= 0) return { ...bill, allocStr: '' };
        const take = Math.min(remaining, bill.balancePaise);
        remaining -= take;
        return { ...bill, allocStr: take > 0 ? paiseToDecimalString(take) : '' };
      }),
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!partyId || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a payment amount greater than ₹0.');
      return;
    }
    const allocations = openBills
      .map((b) => ({
        invoiceId: b.id,
        allocatedPaise: rupeesToPaise(b.allocStr || '0'),
      }))
      .filter((a) => a.allocatedPaise > 0);

    setSaving(true);
    try {
      await unwrapApi(
        window.api.payments.create({
          partyType: 'CUSTOMER',
          customerId: Number(partyId),
          paymentDate,
          amountPaise,
          paymentMode,
          referenceNo,
          notes,
          allocations,
        }),
      );
      toast.success('Payment recorded', 'Balances and bill statuses updated.');
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error('Payment failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleVoid = async (reason?: string) => {
    if (!voidTarget || !reason) return;
    await unwrapApi(window.api.payments.voidPayment({ id: voidTarget.id, reason }));
    toast.success('Payment voided', 'Bill balances restored.');
    setVoidTarget(null);
    await loadAll();
  };

  const customersWithBalance = customers.filter(
    (c) => c.outstandingPaise > 0 || c.totalPaidPaise > 0,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-olive-dark">Payments</h2>
          <p className="text-xs text-olive-muted">
            Record customer payments, allocate partial invoice settlements, and track balances.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button icon={<ArrowDownLeft className="h-4 w-4" />} onClick={() => openModal()}>
            Receive Customer Payment
          </Button>
        </div>
      </div>

      {/* Customer Receivables */}
      <Card
        title="Customer Receivables"
        subtitle="Pending customer balances and total amounts received"
      >
        {customersWithBalance.length === 0 ? (
          <div className="p-6 text-center text-xs text-olive-muted">
            No pending customer balances.
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-olive-border bg-olive-pale/70 font-semibold uppercase text-olive-muted">
                <tr>
                  <th className="px-4 py-2.5">Customer Name</th>
                  <th className="px-4 py-2.5 text-right">Amount Received</th>
                  <th className="px-4 py-2.5 text-right">Total Outstanding</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {customersWithBalance.map((c) => (
                  <tr key={c.id} className="hover:bg-olive-pale/40">
                    <td className="px-4 py-2.5 font-medium text-olive-ink">{c.name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-olive-success">
                      {formatINR(c.totalPaidPaise)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-olive-warning">
                      {formatINR(Math.max(0, c.outstandingPaise))}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {c.outstandingPaise > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openModal(c.id)}
                        >
                          Receive
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Payment History */}
      <Card title="Payment History">
        <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search receipt #, reference, or customer..."
            className="w-72 flex-1 min-w-[220px]"
          />
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="h-9 rounded-[8px] border border-olive-border bg-white px-3 text-sm text-olive-ink"
          >
            <option value="">All Modes</option>
            {PAYMENT_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-olive-muted">Loading payment history...</div>
        ) : payments.length === 0 ? (
          <EmptyState
            icon={<CreditCard className="h-6 w-6" />}
            title="No payment records yet"
            description="Record customer collections to update invoice balances."
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => openModal()}>
                Record Payment
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-xs font-semibold uppercase tracking-wide text-olive-muted">
                <tr>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Mode / Ref</th>
                  <th className="px-4 py-3">Allocations</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  {canVoid && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-olive-pale/40">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-olive-dark">
                      {p.receiptNumber}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-olive-muted">
                      {p.paymentDate.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="green">Received</Badge>
                    </td>
                    <td className="px-4 py-3 font-medium text-olive-ink">
                      {p.customerName || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-olive-muted">
                      <p className="font-medium text-olive-ink">{p.paymentMode}</p>
                      {p.referenceNo && <p className="font-mono text-[11px]">{p.referenceNo}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-olive-muted">
                      {p.allocations.length === 0 ? (
                        <span>On Account</span>
                      ) : (
                        p.allocations.map((a) => (
                          <div key={a.id} className="font-mono text-[11px]">
                            {a.invoiceNumber || a.purchaseNumber}: {formatINR(a.allocatedPaise)}
                          </div>
                        ))
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-olive-dark">
                      {formatINR(p.amountPaise)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={p.status === 'ACTIVE' ? 'green' : 'red'}>{p.status}</Badge>
                    </td>
                    {canVoid && (
                      <td className="px-4 py-3 text-right">
                        {p.status === 'ACTIVE' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Ban className="h-3.5 w-3.5 text-olive-error" />}
                            onClick={() => setVoidTarget(p)}
                          >
                            Void
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Record Payment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Receive Customer Payment"
        subtitle="Enter amount and optionally allocate against unpaid customer invoices"
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="payment-form" loading={saving}>
              Save Payment
            </Button>
          </>
        }
      >
        <form id="payment-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Select
              label="Customer"
              required
              value={partyId}
              onChange={(e) => {
                setPartyId(e.target.value);
                void loadOpenBillsForCustomer(e.target.value);
              }}
            >
              {customers.map((party) => (
                <option key={party.id} value={party.id}>
                  {party.name} (Bal: {formatINR(party.outstandingPaise)})
                </option>
              ))}
            </Select>
            <Input
              label="Payment Date"
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
            <CurrencyInput
              label="Amount (₹)"
              required
              valuePaise={amountPaise}
              onChangePaise={(p) => setAmountPaise(p)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Select
              label="Payment Mode"
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
            <Input
              label="Reference / UTR #"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="Optional"
            />
            <Input
              label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional"
            />
          </div>

          <div className="rounded-[10px] border border-olive-border">
            <div className="flex items-center justify-between border-b border-olive-border bg-olive-pale/60 px-3 py-2">
              <span className="text-xs font-semibold text-olive-dark">
                Pending Invoices ({openBills.length})
              </span>
              {openBills.length > 0 && amountPaise > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => autoAllocateFifo(amountPaise)}
                >
                  Auto-Allocate
                </Button>
              )}
            </div>
            {openBills.length === 0 ? (
              <p className="p-4 text-center text-xs text-olive-muted">
                No unpaid bills — payment will be recorded on account.
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-olive-border text-olive-muted">
                    <tr>
                      <th className="px-3 py-2">Bill #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2 text-right">Balance Due</th>
                      <th className="w-36 px-3 py-2 text-right">Allocate (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-olive-border/60">
                    {openBills.map((bill, idx) => (
                      <tr key={bill.id}>
                        <td className="px-3 py-2 font-mono font-medium text-olive-dark">
                          {bill.number}
                        </td>
                        <td className="px-3 py-2 text-olive-muted">{bill.date}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-olive-warning">
                          {formatINR(bill.balancePaise)}
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max={paiseToDecimalString(bill.balancePaise)}
                            value={bill.allocStr}
                            onChange={(e) =>
                              setOpenBills((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, allocStr: e.target.value } : row,
                                ),
                              )
                            }
                            placeholder="0.00"
                            className="w-full rounded-[6px] border border-olive-border px-2 py-1 text-right tabular-nums"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!voidTarget}
        onClose={() => setVoidTarget(null)}
        onConfirm={handleVoid}
        title="Void Payment Entry?"
        message={`Voiding "${voidTarget?.receiptNumber}" (${formatINR(voidTarget?.amountPaise ?? 0)}) reverses its allocations and restores balances.`}
        confirmLabel="Void Payment"
        requireReason
        reasonLabel="Void Reason"
      />
    </div>
  );
};
