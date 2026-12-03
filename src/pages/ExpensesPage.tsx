import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Plus, Wallet } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  ExpenseCategory,
  PAYMENT_MODES,
  PaymentMode,
} from '@shared/constants/gst';
import { ExpenseDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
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

export const ExpensesPage: React.FC = () => {
  const toast = useToast();
  const [expenses, setExpenses] = useState<ExpenseDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>('TRANSPORT');
  const [title, setTitle] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [amountPaise, setAmountPaise] = useState(0);
  const [gstPaise, setGstPaise] = useState(0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [voidTarget, setVoidTarget] = useState<ExpenseDTO | null>(null);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const data = await unwrapApi(
        window.api.expenses.list({
          search: search || undefined,
          category: categoryFilter || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
      );
      setExpenses(data);
    } catch (err) {
      toast.error('Failed to load expenses', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, fromDate, toDate, toast]);

  useEffect(() => {
    const t = setTimeout(loadExpenses, 150);
    return () => clearTimeout(t);
  }, [loadExpenses]);

  const openModal = () => {
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setCategory('TRANSPORT');
    setTitle('');
    setVendorName('');
    setAmountPaise(0);
    setGstPaise(0);
    setPaymentMode('CASH');
    setReferenceNo('');
    setNotes('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amountPaise <= 0) {
      toast.error('Invalid amount', 'Expense amount must be greater than ₹0.');
      return;
    }
    setSaving(true);
    try {
      await unwrapApi(
        window.api.expenses.create({
          expenseDate,
          category,
          title,
          vendorName,
          amountPaise,
          gstPaise,
          paymentMode,
          referenceNo,
          notes,
        }),
      );
      toast.success('Expense recorded');
      setModalOpen(false);
      await loadExpenses();
    } catch (err) {
      toast.error('Failed to record expense', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleVoid = async (reason?: string) => {
    if (!voidTarget || !reason) return;
    await unwrapApi(window.api.expenses.voidExpense({ id: voidTarget.id, reason }));
    toast.success('Expense voided');
    setVoidTarget(null);
    await loadExpenses();
  };

  const activeExpenses = expenses.filter((e) => e.status === 'ACTIVE');
  const totalAmount = activeExpenses.reduce((s, e) => s + e.totalPaise, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Operating Expenses</h2>
          <p className="text-xs text-slate-500">
            Track warehouse rent, transport, staff salaries, electricity, and overheads for Profit & Loss reports.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openModal}>
          Add Expense
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Active Expenses (Filtered)</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{activeExpenses.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Expenditure</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-rose-700">{formatINR(totalAmount)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Input GST on Expenses</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
            {formatINR(activeExpenses.reduce((s, e) => s + e.gstPaise, 0))}
          </p>
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search expense #, title, or vendor..."
            className="w-72 flex-1 min-w-[220px]"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">All Categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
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
          <div className="py-12 text-center text-sm text-slate-500">Loading expenses...</div>
        ) : expenses.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title="No expenses recorded"
            description="Log business operating costs to calculate accurate net profit in financial reports."
            action={<Button onClick={openModal}>Record First Expense</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Expense #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Title / Vendor</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                      {exp.expenseNumber}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{exp.expenseDate.slice(0, 10)}</td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">{exp.category}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{exp.title}</p>
                      {exp.vendorName && <p className="text-xs text-slate-500">{exp.vendorName}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{exp.paymentMode}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatINR(exp.amountPaise)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-500">
                      {formatINR(exp.gstPaise)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {formatINR(exp.totalPaise)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={exp.status === 'ACTIVE' ? 'green' : 'red'}>{exp.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {exp.status === 'ACTIVE' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Ban className="h-3.5 w-3.5 text-rose-600" />}
                          onClick={() => setVoidTarget(exp)}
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
        title="Record Operating Expense"
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="expense-form" loading={saving}>
              Save Expense
            </Button>
          </>
        }
      >
        <form id="expense-form" onSubmit={handleSave} className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            label="Expense Date"
            type="date"
            required
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
          />
          <Select
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <div className="md:col-span-2">
            <Input
              label="Expense Description / Title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Monthly Godown Rent - November"
            />
          </div>
          <Input
            label="Paid To / Vendor"
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
          />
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
          <CurrencyInput
            label="Base Amount (₹)"
            required
            valuePaise={amountPaise}
            onChangePaise={setAmountPaise}
          />
          <CurrencyInput
            label="GST Amount (₹ Optional)"
            valuePaise={gstPaise}
            onChangePaise={setGstPaise}
          />
          <Input
            label="Ref / Voucher #"
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
          />
          <Input
            label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </form>
      </Modal>

      <ConfirmDialog
        open={!!voidTarget}
        onClose={() => setVoidTarget(null)}
        onConfirm={handleVoid}
        title="Void Expense Entry?"
        message={`Voiding "${voidTarget?.expenseNumber}" excludes it from Profit & Loss totals while keeping an audit trail.`}
        confirmLabel="Void Expense"
        requireReason
        reasonLabel="Void Reason"
      />
    </div>
  );
};
