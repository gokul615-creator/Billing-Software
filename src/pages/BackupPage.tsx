import React, { useCallback, useEffect, useState } from 'react';
import {
  DatabaseBackup,
  Download,
  FolderOpen,
  HardDrive,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { AppInfoDTO, BackupLogDTO } from '@shared/types/api';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupPage: React.FC = () => {
  const toast = useToast();
  const [appInfo, setAppInfo] = useState<AppInfoDTO | null>(null);
  const [backups, setBackups] = useState<BackupLogDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [restoreTargetPath, setRestoreTargetPath] = useState<string | undefined>(undefined);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [info, list] = await Promise.all([
        unwrapApi(window.api.app.getInfo()),
        unwrapApi(window.api.backup.list()),
      ]);
      setAppInfo(info);
      setBackups(list);
    } catch (err) {
      toast.error('Failed to load backup history', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateNow = async () => {
    setWorking(true);
    try {
      const created = await unwrapApi(window.api.backup.createNow('Manual snapshot from Backup & Restore'));
      toast.success('Backup created', `Saved ${created.fileName}`);
      await loadData();
    } catch (err) {
      toast.error('Backup failed', err instanceof Error ? err.message : undefined);
    } finally {
      setWorking(false);
    }
  };

  const handleExportExternal = async () => {
    setWorking(true);
    try {
      const res = await unwrapApi(window.api.backup.exportToPath());
      if (res.filePath) {
        toast.success('Backup exported', `Saved to ${res.filePath}`);
        await loadData();
      }
    } catch (err) {
      toast.error('Export failed', err instanceof Error ? err.message : undefined);
    } finally {
      setWorking(false);
    }
  };

  const handleOpenFolder = async () => {
    try {
      await unwrapApi(window.api.backup.openBackupsFolder());
    } catch (err) {
      toast.error('Could not open folder', err instanceof Error ? err.message : undefined);
    }
  };

  const handleRestoreConfirm = async () => {
    const res = await unwrapApi(window.api.backup.restoreFromFile(restoreTargetPath));
    toast.success(
      'Database restored successfully',
      `Safety snapshot saved before restore: ${res.preRestoreBackup}`,
    );
    setRestoreConfirmOpen(false);
    setRestoreTargetPath(undefined);
    await loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Backup & Disaster Recovery</h2>
          <p className="text-xs text-slate-500">
            Create atomic SQLite snapshots, export portable backups to USB/external drives, or restore data safely.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" icon={<FolderOpen className="h-4 w-4" />} onClick={handleOpenFolder}>
            Open Backups Folder
          </Button>
          <Button variant="outline" size="sm" icon={<Download className="h-4 w-4" />} onClick={handleExportExternal} loading={working}>
            Export Backup (.db)
          </Button>
          <Button
            variant="outline"
            size="sm"
            icon={<RotateCcw className="h-4 w-4" />}
            onClick={() => {
              setRestoreTargetPath(undefined);
              setRestoreConfirmOpen(true);
            }}
          >
            Restore from File
          </Button>
          <Button size="sm" icon={<DatabaseBackup className="h-4 w-4" />} onClick={handleCreateNow} loading={working}>
            Create Backup Now
          </Button>
        </div>
      </div>

      {appInfo && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="rounded-lg bg-brand-50 p-2 text-brand-600">
              <HardDrive className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-800">Active SQLite Database Location</p>
              <p className="mt-1 break-all font-mono text-[11px] text-slate-600">{appInfo.dbPath}</p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-800">Local Backups Directory</p>
              <p className="mt-1 break-all font-mono text-[11px] text-slate-600">{appInfo.backupsDir}</p>
            </div>
          </div>
        </div>
      )}

      <Card title="Backup History" subtitle="Every restore automatically takes a Pre-Restore safety snapshot first">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading backup history...</div>
        ) : backups.length === 0 ? (
          <EmptyState
            icon={<DatabaseBackup className="h-6 w-6" />}
            title="No backups created yet"
            description="Create a local backup snapshot or export a copy to an external drive."
            action={<Button onClick={handleCreateNow}>Create First Backup</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date & Time</th>
                  <th className="px-4 py-3">File Name</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Size</th>
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {backups.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-600">{b.createdAt.slice(0, 19).replace('T', ' ')}</td>
                    <td className="px-4 py-3 font-mono text-slate-900">{b.fileName}</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          b.type === 'PRE_RESTORE'
                            ? 'amber'
                            : b.type === 'AUTO'
                              ? 'blue'
                              : 'green'
                        }
                      >
                        {b.type}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {formatBytes(b.sizeBytes)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{b.notes || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      {b.existsOnDisk ? (
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<RotateCcw className="h-3 w-3" />}
                          onClick={() => {
                            setRestoreTargetPath(b.filePath);
                            setRestoreConfirmOpen(true);
                          }}
                        >
                          Restore
                        </Button>
                      ) : (
                        <span className="text-slate-400">Moved / Missing</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={restoreConfirmOpen}
        onClose={() => {
          setRestoreConfirmOpen(false);
          setRestoreTargetPath(undefined);
        }}
        onConfirm={handleRestoreConfirm}
        title="Restore Database from Backup?"
        message="Restoring replaces your current active business records with the selected snapshot. A Pre-Restore safety backup of your current database will be created automatically first."
        confirmLabel="Verify & Restore"
        variant="danger"
      />
    </div>
  );
};
