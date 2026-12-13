import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Eye, Plus, Power, Trash2, Users } from 'lucide-react';
import { extractStateCodeFromGstin, INDIAN_STATES } from '@shared/constants/gst';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO, CustomerDTO, PaymentDTO, SalesInvoiceDTO } from '@shared/types/api';
import { formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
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

interface CustomerFormState {
  id?: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  stateName: string;
  stateCode: string;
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
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<CustomerDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerDTO | null>(null);

  const [ledgerCustomer, setLedgerCustomer] = useState<CustomerDTO | null>(null);
  const [ledgerInvoices, setLedgerInvoices] = useState<SalesInvoiceDTO[]>([]);
  const [ledgerPayments, setLedgerPayments] = useState<PaymentDTO[]>([]);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await unwrapApi(window.api.customers.list(search || undefined));
      setCustomers(data);
    } catch (err) {
      toast.error('Failed to load customers', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, toast]);

  useEffect(() => {
    const t = setTimeout(loadCustomers, 160);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  const openCreate = useCallback(() => {
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }, []);

  useEffect(() => {
    if (openNewOnMount && !loading) {
      openCreate();
      onConsumedOpenNew?.();
    }
  }, [openNewOnMount, loading, openCreate, onConsumedOpenNew]);

  const openEdit = (c: CustomerDTO) => {
    setForm({
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      address: c.address,
      gstin: c.gstin,
      stateName: c.stateName,
      stateCode: c.stateCode,
      openingBalanceStr: paiseToDecimalString(c.openingBalancePaise),
    });
    setModalOpen(true);
  };

  const openLedger = async (c: CustomerDTO) => {
    setLedgerCustomer(c);
    try {
      const [invs, pays] = await Promise.all([
        unwrapApi(window.api.invoices.list({ customerId: c.id })),
        unwrapApi(window.api.payments.list({ partyType: 'CUSTOMER', customerId: c.id })),
      ]);
      setLedgerInvoices(invs);
      setLedgerPayments(pays);
    } catch (err) {
      toast.error('Failed to load customer history', err instanceof Error ? err.message : undefined);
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
        notes: '',
      };
      if (form.id) {
        await unwrapApi(window.api.customers.update({ ...payload, id: form.id }));
        toast.success('Customer updated');
      } else {
        await unwrapApi(window.api.customers.create(payload));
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
    await unwrapApi(window.api.customers.toggleActive(toggleTarget.id, !toggleTarget.isActive));
    toast.success(toggleTarget.isActive ? 'Customer deactivated' : 'Customer reactivated');
    setToggleTarget(null);
    await loadCustomers();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await unwrapApi(window.api.customers.delete(deleteTarget.id));
    toast.success('Customer deleted');
    setDeleteTarget(null);
    await loadCustomers();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-olive-dark">Customers</h2>
          <p className="text-xs text-olive-muted">
            Manage wholesale buyers, contact numbers, GST details, and pending customer balances.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
          Add Customer
        </Button>
      </div>

      <Card>
        <div className="border-b border-olive-border p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search customers by name, mobile, or GSTIN..."
            className="max-w-md"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-olive-muted">Loading customers...</div>
        ) : customers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No customers found"
            description="Add your wholesale customers to quickly select them while creating bills."
            action={<Button onClick={openCreate}>Add Customer</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-xs font-semibold uppercase tracking-wide text-olive-muted">
                <tr>
                  <th className="px-4 py-3">Customer Name</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Address &amp; State</th>
                  <th className="px-4 py-3">GSTIN</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-olive-pale/40">
                    <td className="px-4 py-3 font-medium text-olive-ink">{c.name}</td>
                    <td className="px-4 py-3 text-xs text-olive-muted">{c.phone || '—'}</td>
                    <td className="px-4 py-3 text-xs text-olive-muted">
                      <p className="max-w-xs truncate">{c.address || '—'}</p>
                      {c.stateName && (
                        <p className="text-[11px]">
                          {c.stateCode} — {c.stateName}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-olive-muted">
                      {c.gstin || '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      <span
                        className={
                          c.outstandingPaise > 0 ? 'text-olive-warning' : 'text-olive-success'
                        }
                      >
                        {formatINR(c.outstandingPaise)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={c.isActive ? 'green' : 'slate'}>
                        {c.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Eye className="h-3.5 w-3.5" />}
                          onClick={() => openLedger(c)}
                        >
                          History
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Edit2 className="h-3.5 w-3.5" />}
                          onClick={() => openEdit(c)}
                        >
                          Edit
                        </Button>
                        {canDeleteCustomer && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Power className="h-3.5 w-3.5" />}
                              onClick={() => setToggleTarget(c)}
                              title={c.isActive ? 'Deactivate' : 'Activate'}
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={<Trash2 className="h-3.5 w-3.5 text-olive-error" />}
                              onClick={() => setDeleteTarget(c)}
                              title="Delete Customer"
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
        title={form.id ? 'Edit Customer' : 'Add Customer'}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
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
        </form>
      </Modal>

      {/* Customer Transaction History Modal */}
      <Modal
        open={!!ledgerCustomer}
        onClose={() => setLedgerCustomer(null)}
        title={`Customer History — ${ledgerCustomer?.name ?? ''}`}
        subtitle={`Outstanding Balance: ${formatINR(ledgerCustomer?.outstandingPaise ?? 0)}`}
        maxWidthClass="max-w-4xl"
      >
        {ledgerCustomer && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-4 rounded-[10px] border border-olive-border bg-olive-pale/60 p-4 text-xs">
              <div>
                <p className="text-olive-muted">Total Sales</p>
                <p className="mt-1 text-base font-bold tabular-nums text-olive-dark">
                  {formatINR(ledgerCustomer.totalSalesPaise)}
                </p>
              </div>
              <div>
                <p className="text-olive-muted">Total Paid</p>
                <p className="mt-1 text-base font-bold tabular-nums text-olive-success">
                  {formatINR(ledgerCustomer.totalPaidPaise)}
                </p>
              </div>
              <div>
                <p className="text-olive-muted">Outstanding Balance</p>
                <p className="mt-1 text-base font-bold tabular-nums text-olive-warning">
                  {formatINR(ledgerCustomer.outstandingPaise)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-[10px] border border-olive-border">
                <div className="border-b border-olive-border bg-olive-pale/60 px-4 py-2.5 text-xs font-semibold text-olive-dark">
                  Invoices ({ledgerInvoices.length})
                </div>
                <div className="max-h-64 divide-y divide-olive-border/60 overflow-y-auto text-xs">
                  {ledgerInvoices.length === 0 ? (
                    <p className="p-4 text-center text-olive-muted">No invoices yet</p>
                  ) : (
                    ledgerInvoices.map((inv) => (
                      <div key={inv.id} className="flex items-center justify-between px-4 py-2.5">
                        <div>
                          <p className="font-mono font-semibold text-olive-dark">
                            {inv.invoiceNumber}
                          </p>
                          <p className="text-olive-muted">
                            {inv.invoiceDate.slice(0, 10)} • {inv.status}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">
                            {formatINR(inv.grandTotalPaise)}
                          </p>
                          <p className="text-olive-warning tabular-nums">
                            Bal: {formatINR(inv.balancePaise)}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-[10px] border border-olive-border">
                <div className="border-b border-olive-border bg-olive-pale/60 px-4 py-2.5 text-xs font-semibold text-olive-dark">
                  Payments Received ({ledgerPayments.length})
                </div>
                <div className="max-h-64 divide-y divide-olive-border/60 overflow-y-auto text-xs">
                  {ledgerPayments.length === 0 ? (
                    <p className="p-4 text-center text-olive-muted">No payments yet</p>
                  ) : (
                    ledgerPayments.map((pay) => (
                      <div key={pay.id} className="flex items-center justify-between px-4 py-2.5">
                        <div>
                          <p className="font-mono font-semibold text-olive-dark">
                            {pay.receiptNumber}
                          </p>
                          <p className="text-olive-muted">
                            {pay.paymentDate.slice(0, 10)} • {pay.paymentMode}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums text-olive-success">
                            {formatINR(pay.amountPaise)}
                          </p>
                          <Badge tone={pay.status === 'ACTIVE' ? 'green' : 'red'}>
                            {pay.status}
                          </Badge>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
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
