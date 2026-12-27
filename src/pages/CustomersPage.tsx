import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Eye, Plus, Power, Trash2, Users } from 'lucide-react';
import { extractStateCodeFromGstin, INDIAN_STATES } from '@shared/constants/gst';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO, CustomerDTO, PaymentDTO, SalesInvoiceDTO } from '@shared/types/api';
import { formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
import { PriceType } from '@shared/utils/gst';
import { SearchInput } from '../components/common/SearchInput';
import { Badge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Input } from '../components/ui/Input';
import { LoadingState } from '../components/ui/LoadingState';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { Select } from '../components/ui/Select';
import { SortableHeader, SortDirection } from '../components/ui/SortableHeader';
import { useToast } from '../hooks/useToast';
import { apiClient, formatDateDDMMYYYY, unwrapApi } from '../lib/api';

interface CustomerFormState {
  id?: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  stateName: string;
  stateCode: string;
  defaultPriceType: PriceType;
  openingBalanceStr: string;
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  phone: '',
  email: '',
  address: '',
  gstin: '',
  stateName: 'Tamil Nadu',
  stateCode: '33',
  defaultPriceType: 'WHOLESALE',
  openingBalanceStr: '0',
};

interface CustomersPageProps {
  currentUser: AuthUserDTO;
  openNewOnMount?: boolean;
  onConsumedOpenNew?: () => void;
}

export const CustomersPage: React.FC<CustomersPageProps> = ({
  currentUser,
  openNewOnMount,
  onConsumedOpenNew,
}) => {
  const canDeleteCustomer = hasPermission(currentUser.role, 'customers.delete');
  const toast = useToast();
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [priceTypeFilter, setPriceTypeFilter] = useState<'' | PriceType>('');
  const [sortBy, setSortBy] = useState<'name' | 'defaultPriceType' | 'outstandingPaise'>('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<CustomerFormState>(EMPTY_FORM);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<CustomerDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerDTO | null>(null);

  const [ledgerCustomer, setLedgerCustomer] = useState<CustomerDTO | null>(null);
  const [ledgerInvoices, setLedgerInvoices] = useState<SalesInvoiceDTO[]>([]);
  const [ledgerPayments, setLedgerPayments] = useState<PaymentDTO[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await unwrapApi(
        apiClient.customers.list({
          search: search || undefined,
          defaultPriceType: priceTypeFilter || undefined,
        }),
      );
      setCustomers(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load customers';
      setLoadError(msg);
      toast.error('Failed to load customers', msg);
    } finally {
      setLoading(false);
    }
  }, [search, priceTypeFilter, toast]);

  useEffect(() => {
    const t = setTimeout(loadCustomers, 160);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  const openCreate = useCallback(() => {
    setForm(EMPTY_FORM);
    setInitialFormSnapshot(EMPTY_FORM);
    setModalOpen(true);
  }, []);

  useEffect(() => {
    if (openNewOnMount && !loading) {
      openCreate();
      onConsumedOpenNew?.();
    }
  }, [openNewOnMount, loading, openCreate, onConsumedOpenNew]);

  const openEdit = (c: CustomerDTO) => {
    const loaded: CustomerFormState = {
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      address: c.address,
      gstin: c.gstin,
      stateName: c.stateName,
      stateCode: c.stateCode,
      defaultPriceType: c.defaultPriceType,
      openingBalanceStr: paiseToDecimalString(c.openingBalancePaise),
    };
    setForm(loaded);
    setInitialFormSnapshot(loaded);
    setModalOpen(true);
  };

  const openLedger = async (c: CustomerDTO) => {
    setLedgerCustomer(c);
    setLedgerLoading(true);
    try {
      const [invs, pays] = await Promise.all([
        unwrapApi(apiClient.invoices.list({ customerId: c.id })),
        unwrapApi(apiClient.payments.list({ partyType: 'CUSTOMER', customerId: c.id })),
      ]);
      setLedgerInvoices(invs);
      setLedgerPayments(pays);
    } catch (err) {
      toast.error('Failed to load customer history', err instanceof Error ? err.message : undefined);
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        contactPerson: '',
        phone: form.phone,
        email: form.email,
        gstin: form.gstin,
        address: form.address,
        city: '',
        stateName: form.stateName,
        stateCode: form.stateCode,
        pincode: '',
        openingBalancePaise: rupeesToPaise(form.openingBalanceStr || '0'),
        creditLimitPaise: null,
        defaultPriceType: form.defaultPriceType,
        notes: '',
      };
      if (form.id) {
        await unwrapApi(apiClient.customers.update({ ...payload, id: form.id }));
        toast.success('Customer updated');
      } else {
        await unwrapApi(apiClient.customers.create(payload));
        toast.success('Customer added');
      }
      setModalOpen(false);
      await loadCustomers();
    } catch (err) {
      toast.error('Failed to save customer', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async () => {
    if (!toggleTarget) return;
    await unwrapApi(apiClient.customers.toggleActive(toggleTarget.id, !toggleTarget.isActive));
    toast.success(toggleTarget.isActive ? 'Customer deactivated' : 'Customer reactivated');
    setToggleTarget(null);
    await loadCustomers();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await unwrapApi(apiClient.customers.delete(deleteTarget.id));
    toast.success('Customer deleted');
    setDeleteTarget(null);
    await loadCustomers();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        subtitle="Manage wholesale buyers, contact numbers, GST details, and outstanding customer balances."
        actions={
          <Button
            icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />}
            onClick={openCreate}
          >
            Add Customer
          </Button>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search customers by name, mobile, or GSTIN..."
            className="min-w-[220px] flex-1 max-w-md"
          />
          <select
            aria-label="Filter by customer price type"
            value={priceTypeFilter}
            onChange={(e) => setPriceTypeFilter(e.target.value as '' | PriceType)}
            className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
          >
            <option value="">All Price Types</option>
            <option value="WHOLESALE">Wholesale</option>
            <option value="RETAIL">Retail</option>
          </select>
        </div>

        {loading ? (
          <LoadingState label="Loading customers..." />
        ) : loadError ? (
          <div className="p-4">
            <ErrorState message={loadError} onRetry={() => void loadCustomers()} />
          </div>
        ) : customers.length === 0 ? (
          (() => {
            const hasFilters = Boolean(search || priceTypeFilter);
            return (
              <EmptyState
                icon={<Users strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title={hasFilters ? 'No matching customers' : 'No customers found'}
                description={
                  hasFilters
                    ? 'Clear your search or price-type filter to see all customers.'
                    : 'Add your wholesale customers to select them quickly while creating bills.'
                }
                action={
                  hasFilters ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSearch('');
                        setPriceTypeFilter('');
                      }}
                    >
                      Clear Filters
                    </Button>
                  ) : (
                    <Button onClick={openCreate}>Add Customer</Button>
                  )
                }
              />
            );
          })()
        ) : (
          <div className="overflow-x-auto">
            <table className="ui-table text-[13px]">
              <thead>
                <tr>
                  <SortableHeader
                    label="Customer Name"
                    active={sortBy === 'name'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'name') setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('name');
                        setSortDir('asc');
                      }
                    }}
                    className="!px-2.5"
                  />
                  <SortableHeader
                    label="Price List"
                    active={sortBy === 'defaultPriceType'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'defaultPriceType')
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('defaultPriceType');
                        setSortDir('asc');
                      }
                    }}
                    className="!px-2"
                  />
                  <th className="!px-2">Mobile</th>
                  <th className="!px-2">Address &amp; State</th>
                  <th className="!px-2">GSTIN</th>
                  <SortableHeader
                    label="Outstanding"
                    align="right"
                    active={sortBy === 'outstandingPaise'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'outstandingPaise')
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('outstandingPaise');
                        setSortDir('desc');
                      }
                    }}
                    className="!px-2 text-right"
                  />
                  <th className="!px-2">Status</th>
                  <th className="!px-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {[...customers]
                  .sort((a, b) => {
                    let cmp = 0;
                    if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
                    else if (sortBy === 'defaultPriceType')
                      cmp = a.defaultPriceType.localeCompare(b.defaultPriceType);
                    else cmp = a.outstandingPaise - b.outstandingPaise;
                    return sortDir === 'asc' ? cmp : -cmp;
                  })
                  .map((c) => (
                  <tr key={c.id}>
                    <td className="!px-2.5">
                      <span
                        className="block max-w-[165px] truncate font-semibold text-olive-ink"
                        title={c.name}
                      >
                        {c.name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap !px-2">
                      <Badge tone={c.defaultPriceType === 'RETAIL' ? 'green' : 'olive'}>
                        {c.defaultPriceType === 'RETAIL' ? 'Retail' : 'Wholesale'}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap !px-2 tabular-nums text-olive-muted">
                      {c.phone || '—'}
                    </td>
                    <td className="!px-2">
                      <p
                        className="max-w-[175px] truncate text-[13px] text-olive-muted"
                        title={c.address || undefined}
                      >
                        {c.address || '—'}
                      </p>
                      {c.stateName && (
                        <p className="text-[11px] text-olive-muted">
                          {c.stateCode} — {c.stateName}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap !px-2 font-mono text-[12px] text-olive-muted">
                      {c.gstin || '—'}
                    </td>
                    <td className="whitespace-nowrap !px-2 text-right font-bold tabular-nums">
                      <span
                        className={`text-[14px] ${
                          c.outstandingPaise > 0 ? 'text-olive-warning' : 'text-olive-success'
                        }`}
                      >
                        {formatINR(c.outstandingPaise)}
                      </span>
                    </td>
                    <td className="!px-2">
                      <StatusBadge status={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="whitespace-nowrap !px-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Eye strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                          onClick={() => void openLedger(c)}
                          title={`View ${c.name} ledger`}
                        >
                          Ledger
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Edit2 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                          onClick={() => openEdit(c)}
                          title={`Edit ${c.name}`}
                        >
                          Edit
                        </Button>
                        {canDeleteCustomer && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Power strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                              onClick={() => setToggleTarget(c)}
                              title={c.isActive ? 'Deactivate Customer' : 'Activate Customer'}
                              aria-label={c.isActive ? 'Deactivate Customer' : 'Activate Customer'}
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={
                                <Trash2
                                  strokeWidth={1.75}
                                  className="h-[18px] w-[18px] text-olive-danger"
                                />
                              }
                              onClick={() => setDeleteTarget(c)}
                              title="Delete Customer"
                              aria-label="Delete Customer"
                            />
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

      {/* Add / Edit Customer Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        hasUnsavedChanges={JSON.stringify(form) !== JSON.stringify(initialFormSnapshot)}
        title={form.id ? 'Edit Customer' : 'Add Customer'}
        subtitle="Customer contact, billing address, GSTIN, and opening balance."
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="customer-form" loading={saving}>
              {form.id ? 'Save Changes' : 'Save Customer'}
            </Button>
          </>
        }
      >
        <form id="customer-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Customer Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Sri Balaji Bakers & Mart"
            />
            <Input
              label="Mobile Number"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="e.g. 9876543210"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Street, area, city"
            />
            <Input
              label="Email (Optional)"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="billing@customer.com"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Input
              label="GSTIN (Optional)"
              value={form.gstin}
              maxLength={15}
              className="font-mono uppercase"
              placeholder="33ABCDE1234F1Z5"
              onChange={(e) => {
                const gstin = e.target.value.toUpperCase();
                const code = extractStateCodeFromGstin(gstin);
                const state = INDIAN_STATES.find((s) => s.code === code);
                setForm({
                  ...form,
                  gstin,
                  ...(code ? { stateCode: code, stateName: state?.name ?? form.stateName } : {}),
                });
              }}
            />
            <Select
              label="State"
              value={form.stateCode}
              onChange={(e) => {
                const code = e.target.value;
                const st = INDIAN_STATES.find((s) => s.code === code);
                setForm({ ...form, stateCode: code, stateName: st?.name ?? '' });
              }}
            >
              <option value="">Select State...</option>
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
              value={form.openingBalanceStr}
              onChange={(e) => setForm({ ...form, openingBalanceStr: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Select
              label="Default Price Type"
              value={form.defaultPriceType}
              onChange={(e) =>
                setForm({ ...form, defaultPriceType: e.target.value as PriceType })
              }
            >
              <option value="WHOLESALE">Wholesale</option>
              <option value="RETAIL">Retail</option>
            </Select>
          </div>
        </form>
      </Modal>

      {/* Customer Ledger Modal */}
      <Modal
        open={!!ledgerCustomer}
        onClose={() => setLedgerCustomer(null)}
        title={`Customer Ledger — ${ledgerCustomer?.name ?? ''}`}
        subtitle={
          ledgerCustomer
            ? `${ledgerCustomer.phone || 'No mobile'} • GSTIN: ${ledgerCustomer.gstin || 'Unregistered'}`
            : undefined
        }
        maxWidthClass="max-w-4xl"
        footer={
          <Button variant="secondary" onClick={() => setLedgerCustomer(null)}>
            Close
          </Button>
        }
      >
        {ledgerCustomer && (
          <div className="space-y-5">
            {/* Ledger Top Summary Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-[12px] border border-olive-border bg-olive-pale/60 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Total Sales
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-dark">
                  {formatINR(ledgerCustomer.totalSalesPaise)}
                </p>
              </div>
              <div className="rounded-[12px] border border-olive-border bg-[#E9F2E6]/70 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Total Paid
                </p>
                <p className="mt-2 text-[22px] font-bold leading-none tabular-nums text-olive-success">
                  {formatINR(ledgerCustomer.totalPaidPaise)}
                </p>
              </div>
              <div
                className={`rounded-[12px] border p-4 ${
                  ledgerCustomer.outstandingPaise > 0
                    ? 'border-[#EED9A4] bg-olive-warningBg'
                    : 'border-olive-border bg-white'
                }`}
              >
                <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                  Outstanding Balance
                </p>
                <p
                  className={`mt-2 text-[22px] font-bold leading-none tabular-nums ${
                    ledgerCustomer.outstandingPaise > 0 ? 'text-olive-warning' : 'text-olive-success'
                  }`}
                >
                  {formatINR(ledgerCustomer.outstandingPaise)}
                </p>
              </div>
            </div>

            {ledgerLoading ? (
              <LoadingState label="Loading customer ledger..." />
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="overflow-hidden rounded-[12px] border border-olive-border bg-white">
                  <div className="border-b border-olive-border bg-olive-pale/60 px-4 py-2.5 text-[13px] font-semibold text-olive-ink">
                    Invoices ({ledgerInvoices.length})
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    {ledgerInvoices.length === 0 ? (
                      <p className="p-6 text-center text-[13px] text-olive-muted">
                        No sales invoices recorded yet.
                      </p>
                    ) : (
                      <table className="ui-table text-[12px]">
                        <thead>
                          <tr>
                            <th>Invoice #</th>
                            <th>Date</th>
                            <th className="text-right">Total</th>
                            <th className="text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ledgerInvoices.map((inv) => (
                            <tr key={inv.id}>
                              <td>
                                <p className="font-mono font-semibold text-olive-dark">
                                  {inv.invoiceNumber}
                                </p>
                                <StatusBadge status={inv.status} className="mt-0.5" />
                              </td>
                              <td className="whitespace-nowrap tabular-nums text-olive-muted">
                                {formatDateDDMMYYYY(inv.invoiceDate)}
                              </td>
                              <td className="whitespace-nowrap text-right font-semibold tabular-nums">
                                {formatINR(inv.grandTotalPaise)}
                              </td>
                              <td className="whitespace-nowrap text-right font-semibold tabular-nums text-olive-warning">
                                {formatINR(inv.balancePaise)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                <div className="overflow-hidden rounded-[12px] border border-olive-border bg-white">
                  <div className="border-b border-olive-border bg-olive-pale/60 px-4 py-2.5 text-[13px] font-semibold text-olive-ink">
                    Payments Received ({ledgerPayments.length})
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    {ledgerPayments.length === 0 ? (
                      <p className="p-6 text-center text-[13px] text-olive-muted">
                        No payments recorded yet.
                      </p>
                    ) : (
                      <table className="ui-table text-[12px]">
                        <thead>
                          <tr>
                            <th>Receipt #</th>
                            <th>Date</th>
                            <th className="text-right">Amount</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ledgerPayments.map((pay) => (
                            <tr key={pay.id}>
                              <td>
                                <p className="font-mono font-semibold text-olive-dark">
                                  {pay.receiptNumber}
                                </p>
                                <p className="text-[11px] text-olive-muted">{pay.paymentMode}</p>
                              </td>
                              <td className="whitespace-nowrap tabular-nums text-olive-muted">
                                {formatDateDDMMYYYY(pay.paymentDate)}
                              </td>
                              <td className="whitespace-nowrap text-right font-semibold tabular-nums text-olive-success">
                                {formatINR(pay.amountPaise)}
                              </td>
                              <td>
                                <StatusBadge
                                  status={pay.status === 'ACTIVE' ? 'ACTIVE' : 'CANCELLED'}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggle}
        title={toggleTarget?.isActive ? 'Deactivate Customer?' : 'Reactivate Customer?'}
        message={
          toggleTarget?.isActive
            ? `Deactivate "${toggleTarget.name}"? Past invoices and payments remain preserved.`
            : `Reactivate "${toggleTarget?.name}" for new sales bills?`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Customer?"
        message={`Permanently delete "${deleteTarget?.name}"? Customers with existing invoices or payments cannot be deleted and should be deactivated instead.`}
        confirmLabel="Delete Customer"
        variant="danger"
      />
    </div>
  );
};
