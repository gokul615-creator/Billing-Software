import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Users } from 'lucide-react';
import { CustomerDTO, PaymentDTO, SalesInvoiceDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { apiClient, formatDateDDMMYYYY, unwrapApi } from '../../lib/api';
import { SearchInput } from '../common/SearchInput';
import { Badge, StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';
import { Modal } from '../ui/Modal';

export const MobileReceivablesView: React.FC = () => {
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyWithDue, setOnlyWithDue] = useState(true);

  const [ledgerCustomer, setLedgerCustomer] = useState<CustomerDTO | null>(null);
  const [ledgerInvoices, setLedgerInvoices] = useState<SalesInvoiceDTO[]>([]);
  const [ledgerPayments, setLedgerPayments] = useState<PaymentDTO[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await unwrapApi(apiClient.customers.list());
      setCustomers(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (onlyWithDue && c.outstandingPaise <= 0) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.gstin.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.outstandingPaise - a.outstandingPaise);
  }, [customers, onlyWithDue, search]);

  const totalOutstanding = useMemo(
    () => filtered.reduce((sum, c) => sum + c.outstandingPaise, 0),
    [filtered],
  );

  const openLedger = async (customer: CustomerDTO) => {
    setLedgerCustomer(customer);
    setLedgerLoading(true);
    setLedgerInvoices([]);
    setLedgerPayments([]);
    try {
      const [invs, pays] = await Promise.all([
        unwrapApi(apiClient.invoices.list({ customerId: customer.id })),
        unwrapApi(apiClient.payments.list({ partyType: 'CUSTOMER', customerId: customer.id })),
      ]);
      setLedgerInvoices(invs);
      setLedgerPayments(pays);
    } finally {
      setLedgerLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold leading-tight text-olive-ink">
            Receivables &amp; Ledgers
          </h1>
          <p className="text-[12px] text-olive-muted">Tap any customer to inspect their ledger</p>
        </div>
        <Button
          variant="secondary"
          className="min-h-[44px]"
          icon={<RefreshCw strokeWidth={1.75} className="h-[18px] w-[18px]" />}
          loading={loading}
          onClick={() => void loadCustomers()}
        >
          Refresh
        </Button>
      </div>

      {/* Summary Banner */}
      <div className="rounded-[12px] border border-olive-border bg-white p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-olive-muted">
          Total Receivable ({filtered.length} customers shown)
        </p>
        <p className="mt-1 text-[24px] font-bold leading-tight tabular-nums text-olive-dark">
          {formatINR(totalOutstanding)}
        </p>
      </div>

      {/* Filter Bar */}
      <div className="space-y-2.5 rounded-[12px] border border-olive-border bg-white p-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search customer name, phone, GSTIN..."
          aria-label="Search customers"
        />
        <div className="flex gap-2">
          <button
            type="button"
            aria-pressed={onlyWithDue}
            onClick={() => setOnlyWithDue(true)}
            className={`min-h-[44px] flex-1 rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
              onlyWithDue
                ? 'border-olive-primary bg-olive-primary text-white'
                : 'border-olive-border bg-white text-olive-ink hover:bg-olive-pale'
            }`}
          >
            Pending Due Only
          </button>
          <button
            type="button"
            aria-pressed={!onlyWithDue}
            onClick={() => setOnlyWithDue(false)}
            className={`min-h-[44px] flex-1 rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
              !onlyWithDue
                ? 'border-olive-primary bg-olive-primary text-white'
                : 'border-olive-border bg-white text-olive-ink hover:bg-olive-pale'
            }`}
          >
            All Customers ({customers.length})
          </button>
        </div>
      </div>

      {loading && customers.length === 0 ? (
        <LoadingState label="Loading customer receivables..." />
      ) : error && customers.length === 0 ? (
        <ErrorState message={error} onRetry={() => void loadCustomers()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Users strokeWidth={1.75} className="h-[18px] w-[18px]" />}
          title={onlyWithDue ? 'No pending customer dues' : 'No matching customers'}
          description={
            onlyWithDue
              ? 'Switch to All Customers to inspect cleared accounts or Walk-in Retail.'
              : 'Try clearing the search text.'
          }
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void openLedger(c)}
              className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[12px] border border-olive-border bg-white p-3.5 text-left transition-colors hover:bg-olive-pale/40"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-[14px] font-bold text-olive-ink">{c.name}</span>
                  <Badge tone={c.defaultPriceType === 'RETAIL' ? 'blue' : 'slate'}>
                    {c.defaultPriceType}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[12px] text-olive-muted">
                  {c.phone || 'No phone'} • {c.invoiceCount} bills
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[11px] font-medium text-olive-muted">Outstanding</p>
                <p
                  className={`text-[15px] font-bold tabular-nums ${
                    c.outstandingPaise > 0 ? 'text-olive-warning' : 'text-olive-success'
                  }`}
                >
                  {formatINR(c.outstandingPaise)}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* View-Only Ledger Modal */}
      <Modal
        open={Boolean(ledgerCustomer)}
        onClose={() => setLedgerCustomer(null)}
        title={ledgerCustomer ? ledgerCustomer.name : 'Customer Ledger'}
        subtitle={
          ledgerCustomer
            ? `${ledgerCustomer.phone || 'No phone'} • ${ledgerCustomer.stateName} (${ledgerCustomer.stateCode})`
            : undefined
        }
        maxWidthClass="max-w-lg"
        footer={
          <Button variant="secondary" onClick={() => setLedgerCustomer(null)}>
            Close
          </Button>
        }
      >
        {ledgerCustomer && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-[10px] border border-olive-border bg-olive-pale/50 p-3 text-[12px]">
              <div>
                <span className="text-olive-muted">Total Sales</span>
                <p className="text-[14px] font-bold tabular-nums text-olive-dark">
                  {formatINR(ledgerCustomer.totalSalesPaise)}
                </p>
              </div>
              <div>
                <span className="text-olive-muted">Total Paid</span>
                <p className="text-[14px] font-bold tabular-nums text-olive-success">
                  {formatINR(ledgerCustomer.totalPaidPaise)}
                </p>
              </div>
              <div>
                <span className="text-olive-muted">Opening Balance</span>
                <p className="text-[13px] font-semibold tabular-nums text-olive-ink">
                  {formatINR(ledgerCustomer.openingBalancePaise)}
                </p>
              </div>
              <div>
                <span className="text-olive-muted">Outstanding Due</span>
                <p className="text-[14px] font-bold tabular-nums text-olive-warning">
                  {formatINR(ledgerCustomer.outstandingPaise)}
                </p>
              </div>
            </div>

            {ledgerLoading ? (
              <LoadingState label="Loading ledger history..." />
            ) : (
              <>
                <div>
                  <h3 className="mb-2 text-[13px] font-bold text-olive-ink">
                    Invoices ({ledgerInvoices.length})
                  </h3>
                  {ledgerInvoices.length === 0 ? (
                    <p className="text-[12px] text-olive-muted">No invoices recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-olive-border rounded-[10px] border border-olive-border bg-white">
                      {ledgerInvoices.map((inv) => (
                        <div key={inv.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-[12px]">
                          <div>
                            <p className="font-mono font-bold text-olive-dark">{inv.invoiceNumber}</p>
                            <p className="tabular-nums text-olive-muted">
                              {formatDateDDMMYYYY(inv.invoiceDate)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-bold tabular-nums text-olive-ink">
                              {formatINR(inv.grandTotalPaise)}
                            </p>
                            <div className="mt-0.5 flex items-center justify-end gap-1.5">
                              {inv.balancePaise > 0 && (
                                <span className="text-[11px] tabular-nums text-olive-warning">
                                  Due {formatINR(inv.balancePaise)}
                                </span>
                              )}
                              <StatusBadge status={inv.status === 'CANCELLED' ? 'CANCELLED' : inv.paymentStatus} />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-[13px] font-bold text-olive-ink">
                    Payments ({ledgerPayments.length})
                  </h3>
                  {ledgerPayments.length === 0 ? (
                    <p className="text-[12px] text-olive-muted">No receipts recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-olive-border rounded-[10px] border border-olive-border bg-white">
                      {ledgerPayments.map((pay) => (
                        <div key={pay.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-[12px]">
                          <div>
                            <p className="font-mono font-bold text-olive-dark">{pay.receiptNumber}</p>
                            <p className="tabular-nums text-olive-muted">
                              {formatDateDDMMYYYY(pay.paymentDate)} • {pay.paymentMode}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-bold tabular-nums text-olive-success">
                              {formatINR(pay.amountPaise)}
                            </p>
                            {pay.status === 'VOIDED' && <Badge tone="red">Voided</Badge>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
