import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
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
import { ErrorState } from '../components/ui/ErrorState';
import { Input } from '../components/ui/Input';
import { LoadingState } from '../components/ui/LoadingState';
import { PageHeader } from '../components/ui/PageHeader';
import { Select } from '../components/ui/Select';
import { useToast } from '../hooks/useToast';
import { apiClient, formatDateTimeIST, unwrapApi } from '../lib/api';

interface SettingsPageProps {
  onSettingsSaved?: (settings: BusinessSettingsDTO) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onSettingsSaved }) => {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<BusinessSettingsDTO | null>(null);

  // Data Management / Backup & Server URL state
  const [backups, setBackups] = useState<BackupLogDTO[]>([]);
  const [backupWorking, setBackupWorking] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreTargetPath, setRestoreTargetPath] = useState<string | undefined>(undefined);
  const [apiBaseUrlInput, setApiBaseUrlInput] = useState('');
  const [savingApiUrl, setSavingApiUrl] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [sett, list, cfg] = await Promise.all([
        unwrapApi(apiClient.settings.get()),
        unwrapApi(apiClient.backup.list()),
        unwrapApi(apiClient.app.getApiConfig()),
      ]);
      setForm(sett);
      setBackups(list);
      setApiBaseUrlInput(cfg.apiBaseUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load settings';
      setLoadError(msg);
      toast.error('Failed to load settings', msg);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onSaveShortcut = () => {
      const formEl = document.getElementById('garuda-settings-form') as HTMLFormElement | null;
      formEl?.requestSubmit();
    };
    window.addEventListener('garuda:save-shortcut', onSaveShortcut);
    return () => window.removeEventListener('garuda:save-shortcut', onSaveShortcut);
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const updated = await unwrapApi(apiClient.settings.update(form));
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
      const created = await unwrapApi(apiClient.backup.createNow('Manual backup from Settings'));
      toast.success('Database backup created', created.fileName);
      setBackups(await unwrapApi(apiClient.backup.list()));
    } catch (err) {
      toast.error('Backup failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBackupWorking(false);
    }
  };

  const handleExportBackup = async () => {
    setBackupWorking(true);
    try {
      const res = await unwrapApi(apiClient.backup.exportToPath());
      if (res.filePath) {
        toast.success('Backup exported', res.filePath);
        setBackups(await unwrapApi(apiClient.backup.list()));
      }
    } catch (err) {
      toast.error('Export failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBackupWorking(false);
    }
  };

  const handleRestoreConfirm = async () => {
    const res = await unwrapApi(apiClient.backup.restoreFromFile(restoreTargetPath));
    toast.success('Database restored', `Safety snapshot saved: ${res.preRestoreBackup}`);
    setRestoreConfirmOpen(false);
    setRestoreTargetPath(undefined);
    await loadAll();
  };

  const lastBackup = backups[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Backup"
        subtitle="Manage GARUDA PACKS business details, invoice numbering, cloud server URL, and JSON backup snapshots."
        actions={
          form ? (
            <Button
              type="submit"
              form="garuda-settings-form"
              loading={saving}
              title="Save Settings (Ctrl+S)"
              icon={<Save strokeWidth={1.75} className="h-[18px] w-[18px]" />}
            >
              Save Settings
            </Button>
          ) : undefined
        }
      />

      {loading && !form ? (
        <LoadingState label="Loading settings..." />
      ) : loadError && !form ? (
        <ErrorState message={loadError} onRetry={() => void loadAll()} />
      ) : form ? (
        <div className="max-w-5xl space-y-6">
          <form id="garuda-settings-form" onSubmit={handleSave} className="space-y-6">
            {/* 1. Business Profile */}
            <Card title="Business Profile" subtitle="Details printed on GARUDA PACKS A4 invoices">
              <div className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-olive-border bg-olive-pale/60 p-4">
                  <GarudaLogo
                    logoDataUrl={form.logoDataUrl}
                    size="lg"
                    subtitle="Invoice & Application Logo"
                  />
                  <div className="flex items-center gap-2">
                    <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-olive-border bg-white px-4 text-[14px] font-semibold text-olive-ink transition-colors hover:bg-olive-pale">
                      <Upload strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />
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
                        icon={
                          <Trash2
                            strokeWidth={1.75}
                            className="h-[18px] w-[18px] text-olive-danger"
                          />
                        }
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
            <Card title="Invoice Settings" subtitle="Invoice numbering, layout format, and stock rules">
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
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-olive-ink">
                    <input
                      type="checkbox"
                      checked={form.enableRoundOff}
                      onChange={(e) => setForm({ ...form, enableRoundOff: e.target.checked })}
                      className="h-4 w-4 rounded border-olive-border accent-olive-primary"
                    />
                    Round Off Invoice Total to Nearest Rupee
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-olive-ink">
                    <input
                      type="checkbox"
                      checked={form.allowNegativeStock}
                      onChange={(e) => setForm({ ...form, allowNegativeStock: e.target.checked })}
                      className="h-4 w-4 rounded border-olive-border accent-olive-primary"
                    />
                    Allow Negative Stock (Not Recommended)
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-olive-ink">
                    <input
                      type="checkbox"
                      checked={form.allowEmployeePriceOverride}
                      onChange={(e) =>
                        setForm({ ...form, allowEmployeePriceOverride: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-olive-border accent-olive-primary"
                    />
                    Allow Employees to Override Billing Line Prices
                  </label>
                </div>
              </div>
            </Card>
          </form>

          {/* 3. Data Management & Backups */}
          <Card
            title="Database Backup & Restore"
            subtitle="Cloud JSON backup snapshots and recovery"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  icon={<Download strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  onClick={() => void handleExportBackup()}
                  loading={backupWorking}
                >
                  Export (.json)
                </Button>
                <Button
                  type="button"
                  icon={<DatabaseBackup strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  onClick={() => void handleCreateBackup()}
                  loading={backupWorking}
                >
                  Create Snapshot
                </Button>
              </div>
            }
          >
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-end gap-3 rounded-[12px] border border-olive-border bg-white p-4">
                <div className="min-w-[260px] flex-1">
                  <Input
                    label="Cloud API Server URL"
                    value={apiBaseUrlInput}
                    onChange={(e) => setApiBaseUrlInput(e.target.value)}
                    placeholder="https://garuda-packs-api.onrender.com"
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  loading={savingApiUrl}
                  onClick={async () => {
                    setSavingApiUrl(true);
                    try {
                      const updatedCfg = await unwrapApi(apiClient.app.setApiConfig(apiBaseUrlInput));
                      setApiBaseUrlInput(updatedCfg.apiBaseUrl);
                      toast.success('Server URL updated', updatedCfg.apiBaseUrl);
                    } catch (err) {
                      toast.error('Invalid Server URL', err instanceof Error ? err.message : undefined);
                    } finally {
                      setSavingApiUrl(false);
                    }
                  }}
                >
                  Save Server URL
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-olive-border bg-olive-pale/60 px-4 py-3 text-[13px]">
                <span className="font-medium text-olive-muted">Last Backup Date</span>
                <span className="font-semibold tabular-nums text-olive-dark">
                  {lastBackup
                    ? formatDateTimeIST(lastBackup.createdAt)
                    : 'No backups yet'}
                </span>
              </div>

              {backups.length > 0 && (
                <div className="max-h-60 overflow-y-auto rounded-[12px] border border-olive-border">
                  <table className="ui-table text-[13px]">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Backup File</th>
                        <th>Type</th>
                        <th className="text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backups.slice(0, 10).map((b) => (
                        <tr key={b.id}>
                          <td className="whitespace-nowrap text-[12px] tabular-nums text-olive-muted">
                            {formatDateTimeIST(b.createdAt)}
                          </td>
                          <td className="font-mono text-[12px] text-olive-dark">{b.fileName}</td>
                          <td>
                            <Badge tone={b.type === 'PRE_RESTORE' ? 'amber' : 'green'}>
                              {b.type}
                            </Badge>
                          </td>
                          <td className="text-right">
                            {b.existsOnDisk ? (
                              <Button
                                variant="danger"
                                size="sm"
                                icon={<RotateCcw strokeWidth={1.75} className="h-4 w-4" />}
                                onClick={() => {
                                  setRestoreTargetPath(b.filePath);
                                  setRestoreConfirmOpen(true);
                                }}
                              >
                                Restore
                              </Button>
                            ) : (
                              <span className="text-[12px] text-olive-muted">Moved</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Restore Risk Warning Zone */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[#EFC6C2] bg-[#FBEEEC] p-4">
                <div className="flex min-w-0 items-start gap-3">
                  <AlertTriangle
                    strokeWidth={1.75}
                    className="mt-0.5 h-[18px] w-[18px] shrink-0 text-olive-danger"
                  />
                  <div>
                    <p className="text-[14px] font-bold text-olive-danger">
                      Caution: Restore Replaces Current Business Data
                    </p>
                    <p className="mt-0.5 text-[12px] text-olive-ink">
                      Restoring from a `.json` backup snapshot overwrites your active invoices, stock, and
                      accounts. GARUDA PACKS saves a safety snapshot (`PRE_RESTORE`) first.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  icon={<RotateCcw strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  onClick={() => {
                    setRestoreTargetPath(undefined);
                    setRestoreConfirmOpen(true);
                  }}
                >
                  Restore from File...
                </Button>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={restoreConfirmOpen}
        onClose={() => {
          setRestoreConfirmOpen(false);
          setRestoreTargetPath(undefined);
        }}
        onConfirm={handleRestoreConfirm}
        title="Restore Database Backup?"
        message="Restoring replaces your current business data with the selected backup file. A safety snapshot of your current database is saved automatically first."
        confirmLabel="Yes, Restore Database"
        variant="danger"
      />
    </div>
  );
};
