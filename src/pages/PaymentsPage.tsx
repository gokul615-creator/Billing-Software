import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Ban, CreditCard, Plus } from 'lucide-react';
import { PAYMENT_MODES, PaymentMode } from '@shared/constants/gst';
import {
  CustomerDTO,
  PaymentDTO,
  PurchaseDTO,
  SalesInvoiceDTO,
  SupplierDTO,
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
import { unwrapApi } from '../lib/api';

export const PaymentsPage: React.FC = () => {
  const toast = useToast();
  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [partyType, setPartyType] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');
  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amountPaise, setAmountPaise] = useState(0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [openBills, setOpenBills] = useState<Array<{ id: number; number: string; date: string; balancePaise: number; allocStr: string }>>([]);
  const [saving, setSaving] = useState(false);

  const [voidTarget, setVoidTarget] = useState<PaymentDTO | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pays, custs, supps] = await Promise.all([
        unwrapApi(
          window.api.payments.list({
            search: search || undefined,
            partyType: (partyFilter || undefined) as 'CUSTOMER' | 'SUPPLIER' | undefined,
            paymentMode: (modeFilter || undefined) as PaymentMode | undefined,
          }),
        ),
        unwrapApi(window.api.customers.list()),
        unwrapApi(window.api.suppliers.list()),
      ]);
      setPayments(pays);
      setCustomers(custs);
      setSuppliers(supps);
    } catch (err) {
      toast.error('Failed to load payments', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, partyFilter, modeFilter, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 150);
    return () => clearTimeout(t);
  }, [loadAll]);

  const loadOpenBillsForParty = useCallback(
    async (type: 'CUSTOMER' | 'SUPPLIER', idStr: string) => {
      if (!idStr) {
        setOpenBills([]);
        return;
      }
      const id = Number(idStr);
      if (type === 'CUSTOMER') {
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
      } else {
        const purs: PurchaseDTO[] = await unwrapApi(
          window.api.purchases.list({ supplierId: id, status: 'RECEIVED' }),
        );
        setOpenBills(
          purs
            .filter((p) => p.balancePaise > 0)
            .map((p) => ({
              id: p.id,
              number: p.purchaseNumber,
              date: p.purchaseDate.slice(0, 10),
              balancePaise: p.balancePaise,
              allocStr: '',
            })),
        );
      }
    },
    [],
  );

  const openModal = (type: 'CUSTOMER' | 'SUPPLIER') => {
    const list = type === 'CUSTOMER' ? customers : suppliers;
    if (list.length === 0) {
      toast.info('Party required', `Add a ${type.toLowerCase()} first before recording a payment.`);
      return;
    }
    const firstId = String(list[0].id);
    setPartyType(type);
    setPartyId(firstId);
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setAmountPaise(0);
    setPaymentMode('UPI');
    setReferenceNo('');
    setNotes('');
    setModalOpen(true);
    loadOpenBillsForParty(type, firstId);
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
    if (!partyId || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a payment amount greater than ₹0.');
      return;
    }
    const allocations = openBills
      .map((b) => ({
        ...(partyType === 'CUSTOMER' ? { invoiceId: b.id } : { purchaseId: b.id }),
        allocatedPaise: rupeesToPaise(b.allocStr || '0'),
      }))
      .filter((a) => a.allocatedPaise > 0);

    setSaving(true);
    try {
      await unwrapApi(
        window.api.payments.create({
          partyType,
          customerId: partyType === 'CUSTOMER' ? Number(partyId) : undefined,
          supplierId: partyType === 'SUPPLIER' ? Number(partyId) : undefined,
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
    toast.success('Payment voided', 'Allocated invoice/purchase balances restored.');
    setVoidTarget(null);
    await loadAll();
  };

  const activePayments = payments.filter((p) => p.status === 'ACTIVE');
  const totalReceived = activePayments
    .filter((p) => p.direction === 'RECEIVED')
    .reduce((s, p) => s + p.amountPaise, 0);
  const totalPaid = activePayments
    .filter((p) => p.direction === 'PAID')
    .reduce((s, p) => s + p.amountPaise, 0);
  const totalReceivable = customers.reduce((s, c) => s + Math.max(0, c.outstandingPaise), 0);
  const totalPayable = suppliers.reduce((s, sup) => s + Math.max(0, sup.outstandingPaise), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Payment Management</h2>
          <p className="text-xs text-slate-500">
            Record customer receipts & supplier payouts, track partial settlements, and monitor balances.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="success"
            icon={<ArrowDownLeft className="h-4 w-4" />}
            onClick={() => openModal('CUSTOMER')}
          >
            Receive from Customer
          </Button>
          <Button
            variant="secondary"
            icon={<ArrowUpRight className="h-4 w-4" />}
            onClick={() => openModal('SUPPLIER')}
          >
            Pay Supplier
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Collected (Shown)</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">{formatINR(totalReceived)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Paid Out (Shown)</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{formatINR(totalPaid)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Customer Receivables</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-amber-700">{formatINR(totalReceivable)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Supplier Payables</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-rose-700">{formatINR(totalPayable)}</p>
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search receipt #, reference, or party..."
            className="w-72 flex-1 min-w-[220px]"
          />
          <select
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">All Parties</option>
            <option value="CUSTOMER">Customer Receipts</option>
            <option value="SUPPLIER">Supplier Payments</option>
          </select>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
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
          <div className="py-12 text-center text-sm text-slate-500">Loading payments...</div>
        ) : payments.length === 0 ? (
          <EmptyState
            icon={<CreditCard className="h-6 w-6" />}
            title="No payment transactions yet"
            description="Record customer collections or supplier settlements to reconcile outstanding bills."
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => openModal('CUSTOMER')}>
                Record Receipt
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Receipt #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Party</th>
                  <th className="px-4 py-3">Mode / Ref</th>
                  <th className="px-4 py-3">Bill Allocations</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                      {p.receiptNumber}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.paymentDate.slice(0, 10)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={p.direction === 'RECEIVED' ? 'green' : 'blue'}>
                        {p.direction === 'RECEIVED' ? 'Received' : 'Paid Out'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {p.customerName || p.supplierName || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p className="font-medium">{p.paymentMode}</p>
                      {p.referenceNo && <p className="font-mono text-[11px] text-slate-400">{p.referenceNo}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {p.allocations.length === 0 ? (
                        <span className="text-slate-400">On Account</span>
                      ) : (
                        p.allocations.map((a) => (
                          <div key={a.id} className="font-mono text-[11px]">
                            {a.invoiceNumber || a.purchaseNumber}: {formatINR(a.allocatedPaise)}
                          </div>
                        ))
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatINR(p.amountPaise)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={p.status === 'ACTIVE' ? 'green' : 'red'}>{p.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {p.status === 'ACTIVE' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Ban className="h-3.5 w-3.5 text-rose-600" />}
                          onClick={() => setVoidTarget(p)}
                        >
                          Void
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={partyType === 'CUSTOMER' ? 'Record Customer Payment Receipt' : 'Record Supplier Payment'}
        subtitle="Allocate full or partial amounts against pending bills or record on-account"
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
              label={partyType === 'CUSTOMER' ? 'Customer' : 'Supplier'}
              required
              value={partyId}
              onChange={(e) => {
                setPartyId(e.target.value);
                loadOpenBillsForParty(partyType, e.target.value);
              }}
            >
              {(partyType === 'CUSTOMER' ? customers : suppliers).map((party) => (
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
              label="Total Amount (₹)"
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
              label="Reference / UTR / Cheque #"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
            />
            <Input
              label="Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="rounded-lg border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-xs font-semibold text-slate-700">
                Open Unpaid / Partial {partyType === 'CUSTOMER' ? 'Invoices' : 'Purchase Bills'} ({openBills.length})
              </span>
              {openBills.length > 0 && amountPaise > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={() => autoAllocateFifo(amountPaise)}>
                  Auto-Allocate
                </Button>
              )}
            </div>
            {openBills.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-400">
                No unpaid bills for this party — payment will be recorded as On-Account credit.
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Bill #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2 text-right">Balance Due</th>
                      <th className="w-36 px-3 py-2 text-right">Allocate (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {openBills.map((bill, idx) => (
                      <tr key={bill.id}>
                        <td className="px-3 py-2 font-mono font-medium">{bill.number}</td>
                        <td className="px-3 py-2">{bill.date}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-amber-700">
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
                                prev.map((row, i) => (i === idx ? { ...row, allocStr: e.target.value } : row)),
                              )
                            }
                            placeholder="0.00"
                            className="w-full rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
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
        message={`Voiding "${voidTarget?.receiptNumber}" (${formatINR(voidTarget?.amountPaise ?? 0)}) reverses its bill allocations and restores outstanding balances.`}
        confirmLabel="Void Payment"
        requireReason
        reasonLabel="Void Reason"
      />
    </div>
  );
};
