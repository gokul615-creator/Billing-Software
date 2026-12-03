import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Eye, Plus, Power, Users } from 'lucide-react';
import { extractStateCodeFromGstin, INDIAN_STATES } from '@shared/constants/gst';
import { CustomerDTO, PaymentDTO, SalesInvoiceDTO } from '@shared/types/api';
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
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  stateName: string;
  stateCode: string;
  pincode: string;
  openingBalanceStr: string;
  creditLimitStr: string;
  notes: string;
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  gstin: '',
  address: '',
  city: '',
  stateName: '',
  stateCode: '',
  pincode: '',
  openingBalanceStr: '0',
  creditLimitStr: '',
  notes: '',
};

export const CustomersPage: React.FC = () => {
  const toast = useToast();
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<CustomerDTO | null>(null);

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
    const t = setTimeout(loadCustomers, 180);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (c: CustomerDTO) => {
    setForm({
      id: c.id,
      name: c.name,
      contactPerson: c.contactPerson,
      phone: c.phone,
      email: c.email,
      gstin: c.gstin,
      address: c.address,
      city: c.city,
      stateName: c.stateName,
      stateCode: c.stateCode,
      pincode: c.pincode,
      openingBalanceStr: paiseToDecimalString(c.openingBalancePaise),
      creditLimitStr: c.creditLimitPaise !== null ? paiseToDecimalString(c.creditLimitPaise) : '',
      notes: c.notes,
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
        contactPerson: form.contactPerson,
        phone: form.phone,
        email: form.email,
        gstin: form.gstin,
        address: form.address,
        city: form.city,
        stateName: form.stateName,
        stateCode: form.stateCode,
        pincode: form.pincode,
        openingBalancePaise: rupeesToPaise(form.openingBalanceStr || '0'),
        creditLimitPaise: form.creditLimitStr.trim() ? rupeesToPaise(form.creditLimitStr) : null,
        notes: form.notes,
      };
      if (form.id) {
        await unwrapApi(window.api.customers.update({ ...payload, id: form.id }));
        toast.success('Customer updated');
      } else {
        await unwrapApi(window.api.customers.create(payload));
        toast.success('Customer created');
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Wholesale Customers</h2>
          <p className="text-xs text-slate-500">
            Track buyer GSTIN, state codes, credit limits, transaction history, and receivables.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
          Add Customer
        </Button>
      </div>

      <Card>
        <div className="border-b border-slate-100 p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search customers by name, phone, GSTIN, or city..."
            className="max-w-md"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading customers...</div>
        ) : customers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No customers found"
            description="Register your wholesale buyers and retail shop clients to issue GST invoices."
            action={<Button onClick={openCreate}>Add Customer</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Phone / City</th>
                  <th className="px-4 py-3">GSTIN / State</th>
                  <th className="px-4 py-3 text-right">Total Sales</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{c.name}</p>
                      {c.contactPerson && <p className="text-xs text-slate-500">{c.contactPerson}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{c.phone || '—'}</p>
                      <p className="text-slate-400">{c.city || ''}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-mono text-slate-700">{c.gstin || 'Unregistered'}</p>
                      <p className="text-slate-400">{c.stateName ? `${c.stateCode} - ${c.stateName}` : '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatINR(c.totalSalesPaise)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      <span className={c.outstandingPaise > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                        {formatINR(c.outstandingPaise)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={c.isActive ? 'green' : 'slate'}>{c.isActive ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="sm" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => openLedger(c)}>
                          Ledger
                        </Button>
                        <Button variant="ghost" size="sm" icon={<Edit2 className="h-3.5 w-3.5" />} onClick={() => openEdit(c)}>
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Power className="h-3.5 w-3.5" />}
                          onClick={() => setToggleTarget(c)}
                        />
                      </div>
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
        title={form.id ? 'Edit Customer' : 'Add Customer'}
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="customer-form" loading={saving}>
              {form.id ? 'Update Customer' : 'Save Customer'}
            </Button>
          </>
        }
      >
        <form id="customer-form" onSubmit={handleSave} className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <Input
              label="Customer / Business Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <Input
            label="Contact Person"
            value={form.contactPerson}
            onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
          />
          <Input
            label="Phone"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
          <Input
            label="Email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          <Input
            label="GSTIN"
            maxLength={15}
            className="font-mono uppercase"
            value={form.gstin}
            onChange={(e) => {
              const gstin = e.target.value.toUpperCase();
              const code = extractStateCodeFromGstin(gstin);
              const st = INDIAN_STATES.find((s) => s.code === code);
              setForm({
                ...form,
                gstin,
                ...(code ? { stateCode: code, stateName: st?.name ?? form.stateName } : {}),
              });
            }}
          />
          <Select
            label="State (Place of Supply)"
            value={form.stateCode}
            onChange={(e) => {
              const code = e.target.value;
              const st = INDIAN_STATES.find((s) => s.code === code);
              setForm({ ...form, stateCode: code, stateName: st?.name ?? '' });
            }}
          >
            <option value="">Same as Business (Default)</option>
            {INDIAN_STATES.map((s) => (
              <option key={s.code} value={s.code}>
                {s.code} — {s.name}
              </option>
            ))}
          </Select>
          <Input label="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          <Input
            label="Pincode"
            value={form.pincode}
            onChange={(e) => setForm({ ...form, pincode: e.target.value })}
          />
          <div className="md:col-span-3">
            <Input
              label="Billing Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <Input
            label="Opening Receivable Balance (₹)"
            type="number"
            step="0.01"
            value={form.openingBalanceStr}
            onChange={(e) => setForm({ ...form, openingBalanceStr: e.target.value })}
          />
          <Input
            label="Credit Limit (₹ Optional)"
            type="number"
            step="0.01"
            value={form.creditLimitStr}
            onChange={(e) => setForm({ ...form, creditLimitStr: e.target.value })}
          />
          <Input label="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </form>
      </Modal>

      <Modal
        open={!!ledgerCustomer}
        onClose={() => setLedgerCustomer(null)}
        title={`Customer Ledger — ${ledgerCustomer?.name ?? ''}`}
        subtitle={`Current Outstanding: ${formatINR(ledgerCustomer?.outstandingPaise ?? 0)}`}
        maxWidthClass="max-w-4xl"
      >
        {ledgerCustomer && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Total Billed</p>
                <p className="mt-1 text-base font-bold tabular-nums text-slate-900">
                  {formatINR(ledgerCustomer.totalSalesPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Total Received</p>
                <p className="mt-1 text-base font-bold tabular-nums text-emerald-700">
                  {formatINR(ledgerCustomer.totalPaidPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Net Outstanding</p>
                <p className="mt-1 text-base font-bold tabular-nums text-amber-700">
                  {formatINR(ledgerCustomer.outstandingPaise)}
                </p>
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Invoices ({ledgerInvoices.length})
              </h4>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Invoice #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgerInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                          No invoices recorded yet
                        </td>
                      </tr>
                    ) : (
                      ledgerInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-3 py-2 font-mono font-medium">{inv.invoiceNumber}</td>
                          <td className="px-3 py-2">{inv.invoiceDate.slice(0, 10)}</td>
                          <td className="px-3 py-2">
                            <Badge tone={inv.status === 'CANCELLED' ? 'red' : inv.paymentStatus === 'PAID' ? 'green' : 'amber'}>
                              {inv.status === 'CANCELLED' ? 'Cancelled' : inv.paymentStatus}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatINR(inv.grandTotalPaise)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatINR(inv.balancePaise)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Payment Receipts ({ledgerPayments.length})
              </h4>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Receipt #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Mode</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgerPayments.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                          No payments recorded yet
                        </td>
                      </tr>
                    ) : (
                      ledgerPayments.map((pay) => (
                        <tr key={pay.id}>
                          <td className="px-3 py-2 font-mono font-medium">{pay.receiptNumber}</td>
                          <td className="px-3 py-2">{pay.paymentDate.slice(0, 10)}</td>
                          <td className="px-3 py-2">{pay.paymentMode}</td>
                          <td className="px-3 py-2">
                            <Badge tone={pay.status === 'ACTIVE' ? 'green' : 'red'}>{pay.status}</Badge>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatINR(pay.amountPaise)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggle}
        title={toggleTarget?.isActive ? 'Deactivate Customer?' : 'Activate Customer?'}
        message={`Change active status for "${toggleTarget?.name}"? Existing invoices and balances remain intact.`}
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Activate'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
      />
    </div>
  );
};
