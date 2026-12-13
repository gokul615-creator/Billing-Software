import React, { useCallback, useEffect, useState } from 'react';
import {
  DatabaseBackup,
  Download,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { extractStateCodeFromGstin, INDIAN_STATES } from '@shared/constants/gst';
import { BackupLogDTO, BusinessSettingsDTO } from '@shared/types/api';
import { GarudaLogo } from '../components/common/GarudaLogo';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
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

  // Data Management / Backup state
  const [backups, setBackups] = useState<BackupLogDTO[]>([]);
  const [backupWorking, setBackupWorking] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreTargetPath, setRestoreTargetPath] = useState<string | undefined>(undefined);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sett, list] = await Promise.all([
        unwrapApi(window.api.settings.get()),
        unwrapApi(window.api.backup.list()),
      ]);
      setForm(sett);
      setBackups(list);
    } catch (err) {
      toast.error('Failed to load settings', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const updated = await unwrapApi(window.api.settings.update(form));
      setForm(updated);
      onSettingsSaved?.(updated);
      toast.success('Settings saved', 'GARUDA PACKS configuration updated.');
    } catch (err) {
      toast.error('Unable to save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !form) return;
    if (file.size > 400_000) {
      toast.error('Image too large', 'Please choose a logo image smaller than 400 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setForm({ ...form, logoDataUrl: result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateBackup = async () => {
    setBackupWorking(true);
    try {
      const created = await unwrapApi(
        window.api.backup.createNow('Manual backup from Settings'),
      );
      toast.success('Database backup created', created.fileName);
      setBackups(await unwrapApi(window.api.backup.list()));
    } catch (err) {
      toast.error('Backup failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBackupWorking(false);
    }
  };

  const handleExportBackup = async () => {
    setBackupWorking(true);
    try {
      const res = await unwrapApi(window.api.backup.exportToPath());
      if (res.filePath) {
        toast.success('Backup exported', res.filePath);
        setBackups(await unwrapApi(window.api.backup.list()));
      }
    } catch (err) {
      toast.error('Export failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBackupWorking(false);
    }
  };

  const handleRestoreConfirm = async () => {
    const res = await unwrapApi(window.api.backup.restoreFromFile(restoreTargetPath));
    toast.success(
      'Database restored',
      `Safety snapshot saved: ${res.preRestoreBackup}`,
    );
    setRestoreConfirmOpen(false);
    setRestoreTargetPath(undefined);
    await loadAll();
  };

  if (loading || !form) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-olive-muted">
        Loading settings...
      </div>
    );
  }

  const lastBackup = backups[0];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-olive-dark">Settings</h2>
            <p className="text-xs text-olive-muted">
              Manage GARUDA PACKS business profile, invoice settings, and database backups.
            </p>
          </div>
          <Button type="submit" loading={saving} icon={<Save className="h-4 w-4" />}>
            Save Settings
          </Button>
        </div>

        {/* 1. Business Profile */}
        <Card title="Business Profile" subtitle="Details shown on GARUDA PACKS invoices">
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-olive-border bg-olive-pale/50 p-3.5">
              <GarudaLogo logoDataUrl={form.logoDataUrl} size="lg" subtitle="Invoice & App Logo" />
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-olive-border bg-white px-3 py-1.5 text-xs font-medium text-olive-dark shadow-sm hover:bg-olive-pale">
                  <Upload className="h-3.5 w-3.5 text-olive-primary" />
                  Upload Logo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/svg+xml,image/webp"
                    onChange={handleLogoFileChange}
                    className="hidden"
                  />
                </label>
                {form.logoDataUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 className="h-3.5 w-3.5 text-olive-error" />}
                    onClick={() => setForm({ ...form, logoDataUrl: '' })}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Business Name"
                required
                value={form.businessName}
                onChange={(e) => setForm({ ...form, businessName: e.target.value })}
              />
              <Input
                label="Phone Number"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="e.g. 9876543210"
              />
            </div>

            <Input
              label="Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Shop / Godown address, city, pincode"
            />

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="GSTIN"
                value={form.gstin}
                maxLength={15}
                className="font-mono uppercase"
                placeholder="33ABCDE1234F1Z5"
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
              <Select
                label="State"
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
            </div>
          </div>
        </Card>

        {/* 2. Invoice Settings */}
        <Card title="Invoice Settings" subtitle="Invoice numbering, format, and stock rules">
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Input
                label="Invoice Prefix"
                required
                value={form.invoicePrefix}
                className="font-mono uppercase"
                onChange={(e) =>
                  setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })
                }
              />
              <Input
                label="Next Invoice Number"
                type="number"
                min={1}
                required
                value={form.nextInvoiceNumber}
                onChange={(e) =>
                  setForm({ ...form, nextInvoiceNumber: Number(e.target.value) || 1 })
                }
              />
              <Select
                label="Default Invoice Format"
                value={form.defaultInvoiceFormat}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultInvoiceFormat: e.target.value as 'A4_GST' | 'A4_COMPACT',
                  })
                }
              >
                <option value="A4_GST">A4 Standard GST Invoice</option>
                <option value="A4_COMPACT">A4 Compact Invoice</option>
              </Select>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-olive-ink">
                <input
                  type="checkbox"
                  checked={form.enableRoundOff}
                  onChange={(e) => setForm({ ...form, enableRoundOff: e.target.checked })}
                  className="h-4 w-4 rounded border-olive-border accent-olive-primary"
                />
                Round Off Invoice Total to Nearest Rupee
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-olive-ink">
                <input
                  type="checkbox"
                  checked={form.allowNegativeStock}
                  onChange={(e) => setForm({ ...form, allowNegativeStock: e.target.checked })}
                  className="h-4 w-4 rounded border-olive-border accent-olive-primary"
                />
                Allow Negative Stock (Not Recommended)
              </label>
            </div>
          </div>
        </Card>
      </form>

      {/* 3. Data Management */}
      <Card
        title="Data Management"
        subtitle="Create and restore local SQLite database backups"
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={handleExportBackup}
              loading={backupWorking}
            >
              Export (.db)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => {
                setRestoreTargetPath(undefined);
                setRestoreConfirmOpen(true);
              }}
            >
              Restore Backup
            </Button>
            <Button
              type="button"
              size="sm"
              icon={<DatabaseBackup className="h-3.5 w-3.5" />}
              onClick={handleCreateBackup}
              loading={backupWorking}
            >
              Create Backup
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <div className="flex items-center justify-between rounded-[10px] border border-olive-border bg-olive-pale/60 px-4 py-3 text-xs">
            <span className="font-medium text-olive-muted">Last Backup Date</span>
            <span className="font-semibold text-olive-dark">
              {lastBackup ? lastBackup.createdAt.slice(0, 19).replace('T', ' ') : 'No backups yet'}
            </span>
          </div>

          {backups.length > 0 && (
            <div className="max-h-56 overflow-y-auto rounded-[10px] border border-olive-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-olive-border bg-olive-pale/70 text-olive-muted">
                  <tr>
                    <th className="px-4 py-2">Date</th>
                    <th className="px-4 py-2">File</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-border/60">
                  {backups.slice(0, 10).map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-2 text-olive-muted">
                        {b.createdAt.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2 font-mono text-olive-dark">{b.fileName}</td>
                      <td className="px-4 py-2">
                        <Badge tone={b.type === 'PRE_RESTORE' ? 'amber' : 'green'}>
                          {b.type}
                        </Badge>
                      </td>
                      <td className="px-4 py-2 text-right">
                        {b.existsOnDisk ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setRestoreTargetPath(b.filePath);
                              setRestoreConfirmOpen(true);
                            }}
                          >
                            Restore
                          </Button>
                        ) : (
                          <span className="text-olive-muted">Moved</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <ConfirmDialog
        open={restoreConfirmOpen}
        onClose={() => {
          setRestoreConfirmOpen(false);
          setRestoreTargetPath(undefined);
        }}
        onConfirm={handleRestoreConfirm}
        title="Restore Database Backup?"
        message="Restoring replaces your current business data with the selected backup file. A safety snapshot of your current database is saved automatically first."
        confirmLabel="Restore Backup"
        variant="danger"
      />
    </div>
  );
};
