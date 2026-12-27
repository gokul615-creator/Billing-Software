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
import { Badge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { CurrencyInput } from '../components/ui/CurrencyInput';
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

type PaymentsTab = 'receivables' | 'history';

export const PaymentsPage: React.FC<{ currentUser: AuthUserDTO }> = ({ currentUser }) => {
  const canVoid = hasPermission(currentUser.role, 'payments.void');
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<PaymentsTab>('receivables');
  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [receivablesSearch, setReceivablesSearch] = useState('');
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [recSortBy, setRecSortBy] = useState<'name' | 'outstandingPaise'>('outstandingPaise');
  const [recSortDir, setRecSortDir] = useState<SortDirection>('desc');

  // Payment Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => formatLocalDateInput());
  const [paymentDateValid, setPaymentDateValid] = useState(true);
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
    setLoadError(null);
    try {
      const [pays, custs] = await Promise.all([
        unwrapApi(
          apiClient.payments.list({
            search: search || undefined,
            partyType: 'CUSTOMER',
            paymentMode: (modeFilter || undefined) as PaymentMode | undefined,
          }),
        ),
        unwrapApi(apiClient.customers.list()),
      ]);
      setPayments(pays);
      setCustomers(custs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load payments';
      setLoadError(msg);
      toast.error('Failed to load payments', msg);
    } finally {
      setLoading(false);
    }
  }, [search, modeFilter, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 150);
    return () => clearTimeout(t);
  }, [loadAll]);

  const loadOpenBillsForCustomer = useCallback(
    async (idStr: string) => {
      if (!idStr) {
        setOpenBills([]);
        return;
      }
      try {
        const id = Number(idStr);
        const invs: SalesInvoiceDTO[] = await unwrapApi(
          apiClient.invoices.list({ customerId: id, status: 'FINALIZED' }),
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
      } catch (err) {
        setOpenBills([]);
        toast.error(
          'Unable to load customer invoices',
          err instanceof Error ? err.message : undefined,
        );
      }
    },
    [toast],
  );

  const openModal = (preselectId?: number) => {
    if (customers.length === 0) {
      toast.info('Customer required', 'Add a customer first before recording a payment.');
      return;
    }
    const targetId = String(preselectId ?? customers[0].id);
    setPartyId(targetId);
    setPaymentDate(formatLocalDateInput());
    setPaymentDateValid(true);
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

  const totalAllocatedPaise = openBills.reduce(
    (sum, b) => sum + rupeesToPaise(b.allocStr || '0'),
    0,
  );
  const unallocatedPaise = Math.max(0, amountPaise - totalAllocatedPaise);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!paymentDateValid) {
      toast.error('Invalid date', 'Enter a valid payment date using DD/MM/YYYY.');
      return;
    }
    if (!partyId || amountPaise <= 0) {
      toast.error('Invalid amount', 'Enter a payment amount greater than ₹0.');
      return;
    }
    if (totalAllocatedPaise > amountPaise) {
      toast.error(
        'Allocation exceeds payment',
        'Allocated invoice total cannot exceed the received payment amount.',
      );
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
        apiClient.payments.create({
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
    await unwrapApi(apiClient.payments.voidPayment({ id: voidTarget.id, reason }));
    toast.success('Payment voided', 'Bill balances restored.');
    setVoidTarget(null);
    await loadAll();
  };

  const customersWithBalance = customers.filter(
    (c) =>
      (c.outstandingPaise > 0 || c.totalPaidPaise > 0) &&
      (!receivablesSearch.trim() ||
        c.name.toLowerCase().includes(receivablesSearch.trim().toLowerCase()) ||
        c.phone.includes(receivablesSearch.trim())),
  );

  const pendingReceivableCount = customers.filter((c) => c.outstandingPaise > 0).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        subtitle="Track pending customer receivables, receive collections, and allocate invoice settlements."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel="Payments view"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                {
                  value: 'receivables',
                  label: 'Receivables',
                  badge: pendingReceivableCount > 0 ? pendingReceivableCount : undefined,
                },
                {
                  value: 'history',
                  label: 'History',
                  badge: payments.length > 0 ? payments.length : undefined,
                },
              ]}
            />
            <Button
              icon={<ArrowDownLeft strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              onClick={() => openModal()}
            >
              Receive Payment
            </Button>
          </div>
        }
      />

      {activeTab === 'receivables' ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-olive-border p-4">
            <SearchInput
              value={receivablesSearch}
              onChange={setReceivablesSearch}
              placeholder="Search customer name or mobile..."
              className="max-w-md flex-1"
            />
            <p className="text-[12px] text-olive-muted">
              Showing {customersWithBalance.length} customer accounts
            </p>
          </div>

          {loading ? (
            <LoadingState label="Loading customer receivables..." />
          ) : loadError ? (
            <div className="p-4">
              <ErrorState message={loadError} onRetry={() => void loadAll()} />
            </div>
          ) : customersWithBalance.length === 0 ? (
            <EmptyState
              icon={<CreditCard strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              title={
                receivablesSearch.trim()
                  ? 'No matching customer accounts'
                  : 'No pending customer receivables'
              }
              description={
                receivablesSearch.trim()
                  ? 'Clear your search filter to view all customer accounts.'
                  : 'Customers with sales history or pending invoice dues appear here.'
              }
              action={
                receivablesSearch.trim() ? (
                  <Button variant="secondary" onClick={() => setReceivablesSearch('')}>
                    Clear Search
                  </Button>
                ) : (
                  <Button icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />} onClick={() => openModal()}>
                    Receive Payment
                  </Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table text-[13px]">
                <thead>
                  <tr>
                    <SortableHeader
                      label="Customer Name"
                      active={recSortBy === 'name'}
                      direction={recSortDir}
                      onClick={() => {
                        if (recSortBy === 'name')
                          setRecSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        else {
                          setRecSortBy('name');
                          setRecSortDir('asc');
                        }
                      }}
                    />
                    <th>Mobile</th>
                    <th className="text-right">Total Billed</th>
                    <th className="text-right">Amount Received</th>
                    <SortableHeader
                      label="Outstanding"
                      align="right"
                      active={recSortBy === 'outstandingPaise'}
                      direction={recSortDir}
                      onClick={() => {
                        if (recSortBy === 'outstandingPaise')
                          setRecSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        else {
                          setRecSortBy('outstandingPaise');
                          setRecSortDir('desc');
                        }
                      }}
                      className="text-right"
                    />
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {[...customersWithBalance]
                    .sort((a, b) => {
                      const cmp =
                        recSortBy === 'name'
                          ? a.name.localeCompare(b.name)
                          : a.outstandingPaise - b.outstandingPaise;
                      return recSortDir === 'asc' ? cmp : -cmp;
                    })
                    .map((c) => (
                    <tr key={c.id}>
                      <td>
                        <span
                          className="block max-w-[240px] truncate font-semibold text-olive-ink"
                          title={c.name}
                        >
                          {c.name}
                        </span>
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-olive-muted">
                        {c.phone || '—'}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums text-olive-muted">
                        {formatINR(c.totalSalesPaise)}
                      </td>
                      <td className="whitespace-nowrap text-right font-medium tabular-nums text-olive-success">
                        {formatINR(c.totalPaidPaise)}
                      </td>
                      <td className="whitespace-nowrap text-right font-bold tabular-nums">
                        <span
                          className={
                            c.outstandingPaise > 0 ? 'text-olive-warning' : 'text-olive-success'
                          }
                        >
                          {formatINR(Math.max(0, c.outstandingPaise))}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-right">
                        {c.outstandingPaise > 0 ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openModal(c.id)}
                          >
                            Receive
                          </Button>
                        ) : (
                          <StatusBadge status="PAID" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search receipt #, reference, or customer..."
              className="min-w-[220px] flex-1"
            />
            <select
              aria-label="Filter by payment mode"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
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
            <LoadingState label="Loading payment history..." />
          ) : loadError ? (
            <div className="p-4">
              <ErrorState message={loadError} onRetry={() => void loadAll()} />
            </div>
          ) : payments.length === 0 ? (
            <EmptyState
              icon={<CreditCard strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              title="No payment records yet"
              description="Record customer collections to track receipts and invoice settlements."
              action={
                <Button icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />} onClick={() => openModal()}>
                  Record Payment
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table text-[13px]">
                <thead>
                  <tr>
                    <th>Receipt #</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th>Mode / Ref</th>
                    <th>Allocations</th>
                    <th className="text-right">Amount</th>
                    <th>Status</th>
                    {canVoid && <th className="text-right">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap font-mono text-[13px] font-semibold text-olive-dark">
                        {p.receiptNumber}
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-olive-muted">
                        {formatDateDDMMYYYY(p.paymentDate)}
                      </td>
                      <td>
                        <span
                          className="block max-w-[180px] truncate font-medium text-olive-ink"
                          title={p.customerName || undefined}
                        >
                          {p.customerName || '—'}
                        </span>
                      </td>
                      <td className="text-[12px] text-olive-muted">
                        <p className="font-semibold text-olive-ink">{p.paymentMode}</p>
                        {p.referenceNo && <p className="font-mono text-[11px]">{p.referenceNo}</p>}
                      </td>
                      <td>
                        {p.allocations.length === 0 ? (
                          <Badge tone="slate">On Account</Badge>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {p.allocations.map((a) => (
                              <Badge key={a.id} tone="olive" className="font-mono text-[11px]">
                                {a.invoiceNumber || a.purchaseNumber}: {formatINR(a.allocatedPaise)}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-right font-semibold tabular-nums text-olive-dark">
                        {formatINR(p.amountPaise)}
                      </td>
                      <td>
                        <StatusBadge status={p.status === 'ACTIVE' ? 'ACTIVE' : 'CANCELLED'} />
                      </td>
                      {canVoid && (
                        <td className="whitespace-nowrap text-right">
                          {p.status === 'ACTIVE' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={
                                <Ban
                                  strokeWidth={1.75}
                                  className="h-[18px] w-[18px] text-olive-danger"
                                />
                              }
                              onClick={() => setVoidTarget(p)}
                              title="Void Payment"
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
      )}

      {/* Record Payment & Clear Allocation Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        hasUnsavedChanges={Boolean(amountPaise > 0 || referenceNo.trim() || notes.trim())}
        title="Receive Customer Payment"
        subtitle="Enter payment details and allocate against unpaid customer invoices."
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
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
            <DateInput
              label="Payment Date"
              required
              value={paymentDate}
              onValidityChange={setPaymentDateValid}
              onChange={setPaymentDate}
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

          <div className="overflow-hidden rounded-[12px] border border-olive-border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-olive-border bg-olive-pale/60 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-3 text-[12px]">
                <span className="font-semibold text-olive-ink">
                  Pending Invoices ({openBills.length})
                </span>
                <span className="tabular-nums text-olive-muted">
                  Allocated:{' '}
                  <strong className="text-olive-dark">{formatINR(totalAllocatedPaise)}</strong>
                </span>
                {amountPaise > 0 && (
                  <span className="tabular-nums text-olive-muted">
                    On Account:{' '}
                    <strong className="text-olive-primary">{formatINR(unallocatedPaise)}</strong>
                  </span>
                )}
              </div>
              {openBills.length > 0 && amountPaise > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => autoAllocateFifo(amountPaise)}
                >
                  Auto-Allocate
                </Button>
              )}
            </div>
            {openBills.length === 0 ? (
              <p className="p-6 text-center text-[13px] text-olive-muted">
                No unpaid invoices — payment will be recorded on account.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto">
                <table className="ui-table text-[12px]">
                  <thead>
                    <tr>
                      <th>Bill #</th>
                      <th>Date</th>
                      <th className="text-right">Balance Due</th>
                      <th className="w-40 text-right">Allocate (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openBills.map((bill, idx) => (
                      <tr key={bill.id}>
                        <td className="font-mono font-semibold text-olive-dark">{bill.number}</td>
                        <td className="tabular-nums text-olive-muted">
                          {formatDateDDMMYYYY(bill.date)}
                        </td>
                        <td className="text-right font-semibold tabular-nums text-olive-warning">
                          {formatINR(bill.balancePaise)}
                        </td>
                        <td className="py-1.5">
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
                            className="h-9 w-full rounded-[8px] border border-olive-border bg-white px-2.5 text-right text-[13px] tabular-nums focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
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
