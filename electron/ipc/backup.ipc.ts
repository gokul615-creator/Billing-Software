import { z } from 'zod';
import { backupService } from '../services/backup.service';
import { getAppPaths } from '../utils/paths';
import { registerProtectedIpc } from './utils';

const optionalStringSchema = z.string().trim().max(300).optional();

export function registerBackupIpcHandlers(): void {
  const paths = getAppPaths();

  registerProtectedIpc('backup:list', 'backup.create', null, () => backupService.list());
  registerProtectedIpc('backup:createNow', 'backup.create', optionalStringSchema, (notes) =>
    backupService.createBackup({
      backupsDir: paths.backupsDir,
      type: 'MANUAL',
      notes: notes || 'Manual backup',
    }),
  );
  registerProtectedIpc('backup:exportToPath', 'backup.create', null, () =>
    backupService.exportToPath(paths.backupsDir),
  );
  registerProtectedIpc('backup:restoreFromFile', 'backup.restore', optionalStringSchema, (filePath) =>
    backupService.restoreFromFile({
      dbPath: paths.dbPath,
      backupsDir: paths.backupsDir,
      migrationsDir: paths.migrationsDir,
      filePath,
    }),
  );
  registerProtectedIpc('backup:openBackupsFolder', 'backup.create', null, () =>
    backupService.openBackupsFolder(paths.backupsDir),
  );
}
