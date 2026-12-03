import { z } from 'zod';
import { backupService } from '../services/backup.service';
import { getAppPaths } from '../utils/paths';
import { registerValidatedIpc } from './utils';

const optionalStringSchema = z.string().trim().max(300).optional();

export function registerBackupIpcHandlers(): void {
  const paths = getAppPaths();

  registerValidatedIpc('backup:list', null, () => backupService.list());
  registerValidatedIpc('backup:createNow', optionalStringSchema, (notes) =>
    backupService.createBackup({
      backupsDir: paths.backupsDir,
      type: 'MANUAL',
      notes: notes || 'Manual backup',
    }),
  );
  registerValidatedIpc('backup:exportToPath', null, () =>
    backupService.exportToPath(paths.backupsDir),
  );
  registerValidatedIpc('backup:restoreFromFile', optionalStringSchema, (filePath) =>
    backupService.restoreFromFile({
      dbPath: paths.dbPath,
      backupsDir: paths.backupsDir,
      migrationsDir: paths.migrationsDir,
      filePath,
    }),
  );
  registerValidatedIpc('backup:openBackupsFolder', null, () =>
    backupService.openBackupsFolder(paths.backupsDir),
  );
}
