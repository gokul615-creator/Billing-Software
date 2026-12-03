import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { extractStateCodeFromGstin, INDIAN_STATES } from '@shared/constants/gst';
import { BusinessSettingsDTO } from '@shared/types/api';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

interface SettingsPageProps {
  onSettingsSaved?: (settings: BusinessSettingsDTO) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onSettingsSaved }) => {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<BusinessSettingsDTO | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await unwrapApi(window.api.settings.get());
        setForm(data);
      } catch (err) {
        toast.error('Failed to load business settings', err instanceof Error ? err.message : undefined);
      } finally {
        setLoading(false);
      }
    })();
  }, [toast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const updated = await unwrapApi(window.api.settings.update(form));
      setForm(updated);
      onSettingsSaved?.(updated);
      toast.success('Business settings saved', 'Company profile, GST & numbering preferences updated.');
    } catch (err) {
      toast.error('Unable to save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !form) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        Loading business settings...
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Business & GST Configuration</h2>
          <p className="text-xs text-slate-500">
            These details appear on GST Tax Invoices and determine Intra-state vs Inter-state tax rules.
          </p>
        </div>
        <Button type="submit" loading={saving} icon={<Save className="h-4 w-4" />}>
          Save Settings
        </Button>
      </div>

      <Card title="Company Profile & Tax Registration" subtitle="Legal entity, GSTIN, and place of business">
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Trading / Business Name"
            required
            value={form.businessName}
            onChange={(e) => setForm({ ...form, businessName: e.target.value })}
          />
          <Input
            label="Legal Name (if different)"
            value={form.legalName}
            onChange={(e) => setForm({ ...form, legalName: e.target.value })}
          />
          <Input
            label="Business Tagline"
            value={form.tagline}
            onChange={(e) => setForm({ ...form, tagline: e.target.value })}
            placeholder="e.g. Wholesale Distributors & Traders"
          />
          <Input
            label="GSTIN"
            value={form.gstin}
            maxLength={15}
            placeholder="33ABCDE1234F1Z5"
            className="font-mono uppercase"
            onChange={(e) => {
              const gstin = e.target.value.toUpperCase();
              const detectedCode = extractStateCodeFromGstin(gstin);
              const detectedState = INDIAN_STATES.find((s) => s.code === detectedCode);
              setForm({
                ...form,
                gstin,
                ...(detectedCode
                  ? { stateCode: detectedCode, stateName: detectedState?.name ?? form.stateName }
                  : {}),
              });
            }}
          />
          <Input
            label="PAN"
            value={form.pan}
            maxLength={10}
            className="font-mono uppercase"
            onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
          />
          <Select
            label="Business State (Place of Origin)"
            required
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
            label="Website"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
          />

          <div className="md:col-span-2">
            <Input
              label="Registered Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="City"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
            />
            <Input
              label="Pincode"
              value={form.pincode}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
            />
          </div>
        </div>
      </Card>

      <Card title="Bank & Payment Collection Details" subtitle="Printed on invoices for NEFT / RTGS / UPI settlements">
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-3">
          <Input
            label="Bank Name"
            value={form.bankName}
            onChange={(e) => setForm({ ...form, bankName: e.target.value })}
          />
          <Input
            label="Account Number"
            value={form.bankAccountNumber}
            className="font-mono"
            onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
          />
          <Input
            label="IFSC Code"
            value={form.bankIfsc}
            className="font-mono uppercase"
            onChange={(e) => setForm({ ...form, bankIfsc: e.target.value.toUpperCase() })}
          />
          <Input
            label="Branch"
            value={form.bankBranch}
            onChange={(e) => setForm({ ...form, bankBranch: e.target.value })}
          />
          <Input
            label="UPI ID"
            value={form.upiId}
            placeholder="business@upi"
            onChange={(e) => setForm({ ...form, upiId: e.target.value })}
          />
        </div>
      </Card>

      <Card title="Document Numbering & Billing Rules" subtitle="Prefixes, sequence counters, and invoice defaults">
        <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-4">
          <Input
            label="Sales Invoice Prefix"
            required
            value={form.invoicePrefix}
            className="font-mono uppercase"
            onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })}
          />
          <Input
            label="Next Invoice Seq #"
            type="number"
            min={1}
            required
            value={form.nextInvoiceNumber}
            onChange={(e) => setForm({ ...form, nextInvoiceNumber: Number(e.target.value) || 1 })}
          />
          <Input
            label="Purchase Prefix"
            required
            value={form.purchasePrefix}
            className="font-mono uppercase"
            onChange={(e) => setForm({ ...form, purchasePrefix: e.target.value.toUpperCase() })}
          />
          <Input
            label="Next Purchase Seq #"
            type="number"
            min={1}
            required
            value={form.nextPurchaseNumber}
            onChange={(e) => setForm({ ...form, nextPurchaseNumber: Number(e.target.value) || 1 })}
          />
          <Input
            label="Payment Receipt Prefix"
            required
            value={form.paymentPrefix}
            className="font-mono uppercase"
            onChange={(e) => setForm({ ...form, paymentPrefix: e.target.value.toUpperCase() })}
          />
          <Input
            label="Next Receipt Seq #"
            type="number"
            min={1}
            required
            value={form.nextPaymentNumber}
            onChange={(e) => setForm({ ...form, nextPaymentNumber: Number(e.target.value) || 1 })}
          />
          <Input
            label="Expense Prefix"
            required
            value={form.expensePrefix}
            className="font-mono uppercase"
            onChange={(e) => setForm({ ...form, expensePrefix: e.target.value.toUpperCase() })}
          />
          <Input
            label="Next Expense Seq #"
            type="number"
            min={1}
            required
            value={form.nextExpenseNumber}
            onChange={(e) => setForm({ ...form, nextExpenseNumber: Number(e.target.value) || 1 })}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-slate-100 p-5 md:grid-cols-2">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Default Invoice Terms & Conditions</label>
            <textarea
              rows={3}
              value={form.defaultTerms}
              onChange={(e) => setForm({ ...form, defaultTerms: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>
          <div className="space-y-3">
            <Input
              label="Invoice Footer Note"
              value={form.invoiceFooterNote}
              onChange={(e) => setForm({ ...form, invoiceFooterNote: e.target.value })}
            />
            <div className="flex flex-wrap gap-6 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.enableRoundOff}
                  onChange={(e) => setForm({ ...form, enableRoundOff: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                Auto Round-Off Invoice Grand Total to Nearest ₹1
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.autoBackupOnExit}
                  onChange={(e) => setForm({ ...form, autoBackupOnExit: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                Create Auto-Backup on App Exit
              </label>
            </div>
          </div>
        </div>
      </Card>
    </form>
  );
};
