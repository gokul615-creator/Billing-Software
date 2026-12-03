import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Eye, Plus, Power, Truck } from 'lucide-react';
import { extractStateCodeFromGstin, INDIAN_STATES } from '@shared/constants/gst';
import { PaymentDTO, PurchaseDTO, SupplierDTO } from '@shared/types/api';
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

interface SupplierFormState {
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
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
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
  notes: '',
};

export const SuppliersPage: React.FC = () => {
  const toast = useToast();
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<SupplierDTO | null>(null);

  const [ledgerSupplier, setLedgerSupplier] = useState<SupplierDTO | null>(null);
  const [ledgerPurchases, setLedgerPurchases] = useState<PurchaseDTO[]>([]);
  const [ledgerPayments, setLedgerPayments] = useState<PaymentDTO[]>([]);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await unwrapApi(window.api.suppliers.list(search || undefined));
      setSuppliers(data);
    } catch (err) {
      toast.error('Failed to load suppliers', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, toast]);

  useEffect(() => {
    const t = setTimeout(loadSuppliers, 180);
    return () => clearTimeout(t);
  }, [loadSuppliers]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (s: SupplierDTO) => {
    setForm({
      id: s.id,
      name: s.name,
      contactPerson: s.contactPerson,
      phone: s.phone,
      email: s.email,
      gstin: s.gstin,
      address: s.address,
      city: s.city,
      stateName: s.stateName,
      stateCode: s.stateCode,
      pincode: s.pincode,
      openingBalanceStr: paiseToDecimalString(s.openingBalancePaise),
      notes: s.notes,
    });
    setModalOpen(true);
  };

  const openLedger = async (s: SupplierDTO) => {
    setLedgerSupplier(s);
    try {
      const [purs, pays] = await Promise.all([
        unwrapApi(window.api.purchases.list({ supplierId: s.id })),
        unwrapApi(window.api.payments.list({ partyType: 'SUPPLIER', supplierId: s.id })),
      ]);
      setLedgerPurchases(purs);
      setLedgerPayments(pays);
    } catch (err) {
      toast.error('Failed to load supplier history', err instanceof Error ? err.message : undefined);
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
        notes: form.notes,
      };
      if (form.id) {
        await unwrapApi(window.api.suppliers.update({ ...payload, id: form.id }));
        toast.success('Supplier updated');
      } else {
        await unwrapApi(window.api.suppliers.create(payload));
        toast.success('Supplier created');
      }
      setModalOpen(false);
      await loadSuppliers();
    } catch (err) {
      toast.error('Failed to save supplier', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async () => {
    if (!toggleTarget) return;
    await unwrapApi(window.api.suppliers.toggleActive(toggleTarget.id, !toggleTarget.isActive));
    toast.success(toggleTarget.isActive ? 'Supplier deactivated' : 'Supplier reactivated');
    setToggleTarget(null);
    await loadSuppliers();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Suppliers & Vendors</h2>
          <p className="text-xs text-slate-500">
            Manage wholesale suppliers, GSTIN, purchase history, and pending payables.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
          Add Supplier
        </Button>
      </div>

      <Card>
        <div className="border-b border-slate-100 p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search suppliers by name, phone, GSTIN, or city..."
            className="max-w-md"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading suppliers...</div>
        ) : suppliers.length === 0 ? (
          <EmptyState
            icon={<Truck className="h-6 w-6" />}
            title="No suppliers found"
            description="Add manufacturers and distributors you purchase inventory from."
            action={<Button onClick={openCreate}>Add Supplier</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Phone / City</th>
                  <th className="px-4 py-3">GSTIN / State</th>
                  <th className="px-4 py-3 text-right">Total Purchases</th>
                  <th className="px-4 py-3 text-right">Payable</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{s.name}</p>
                      {s.contactPerson && <p className="text-xs text-slate-500">{s.contactPerson}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{s.phone || '—'}</p>
                      <p className="text-slate-400">{s.city || ''}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-mono text-slate-700">{s.gstin || 'Unregistered'}</p>
                      <p className="text-slate-400">{s.stateName ? `${s.stateCode} - ${s.stateName}` : '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatINR(s.totalPurchasesPaise)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      <span className={s.outstandingPaise > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                        {formatINR(s.outstandingPaise)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={s.isActive ? 'green' : 'slate'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="sm" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => openLedger(s)}>
                          Ledger
                        </Button>
                        <Button variant="ghost" size="sm" icon={<Edit2 className="h-3.5 w-3.5" />} onClick={() => openEdit(s)}>
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Power className="h-3.5 w-3.5" />}
                          onClick={() => setToggleTarget(s)}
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
        title={form.id ? 'Edit Supplier' : 'Add Supplier'}
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="supplier-form" loading={saving}>
              {form.id ? 'Update Supplier' : 'Save Supplier'}
            </Button>
          </>
        }
      >
        <form id="supplier-form" onSubmit={handleSave} className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <Input
              label="Supplier / Company Name"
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
            label="State"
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
              label="Business Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <Input
            label="Opening Payable Balance (₹)"
            type="number"
            step="0.01"
            value={form.openingBalanceStr}
            onChange={(e) => setForm({ ...form, openingBalanceStr: e.target.value })}
          />
          <div className="md:col-span-2">
            <Input label="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </div>
        </form>
      </Modal>

      <Modal
        open={!!ledgerSupplier}
        onClose={() => setLedgerSupplier(null)}
        title={`Supplier Ledger — ${ledgerSupplier?.name ?? ''}`}
        subtitle={`Current Payable: ${formatINR(ledgerSupplier?.outstandingPaise ?? 0)}`}
        maxWidthClass="max-w-4xl"
      >
        {ledgerSupplier && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Total Purchased</p>
                <p className="mt-1 text-base font-bold tabular-nums text-slate-900">
                  {formatINR(ledgerSupplier.totalPurchasesPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Total Paid</p>
                <p className="mt-1 text-base font-bold tabular-nums text-emerald-700">
                  {formatINR(ledgerSupplier.totalPaidPaise)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Net Payable</p>
                <p className="mt-1 text-base font-bold tabular-nums text-rose-700">
                  {formatINR(ledgerSupplier.outstandingPaise)}
                </p>
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Purchase Bills ({ledgerPurchases.length})
              </h4>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Purchase #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgerPurchases.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                          No purchases recorded yet
                        </td>
                      </tr>
                    ) : (
                      ledgerPurchases.map((pur) => (
                        <tr key={pur.id}>
                          <td className="px-3 py-2 font-mono font-medium">{pur.purchaseNumber}</td>
                          <td className="px-3 py-2">{pur.purchaseDate.slice(0, 10)}</td>
                          <td className="px-3 py-2">
                            <Badge tone={pur.status === 'CANCELLED' ? 'red' : pur.paymentStatus === 'PAID' ? 'green' : 'amber'}>
                              {pur.status === 'CANCELLED' ? 'Cancelled' : pur.paymentStatus}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatINR(pur.grandTotalPaise)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatINR(pur.balancePaise)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Supplier Payments ({ledgerPayments.length})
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
                          No supplier payments recorded yet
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
        title={toggleTarget?.isActive ? 'Deactivate Supplier?' : 'Activate Supplier?'}
        message={`Change active status for "${toggleTarget?.name}"? Existing purchase history remains intact.`}
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Activate'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
      />
    </div>
  );
};
