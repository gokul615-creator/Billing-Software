import { app } from 'electron';
import { AppInfoDTO } from '../../shared/types/api';
import { getAppPaths } from '../utils/paths';
import { registerAnalyticsIpcHandlers } from './analytics.ipc';
import { registerAuthIpcHandlers } from './auth.ipc';
import { registerBackupIpcHandlers } from './backup.ipc';
import { registerFinanceIpcHandlers } from './finance.ipc';
import { registerMasterIpcHandlers } from './masters.ipc';
import { registerTransactionIpcHandlers } from './transactions.ipc';
import { registerProtectedIpc } from './utils';

export function registerAllIpcHandlers(): void {
  registerAuthIpcHandlers();

  registerProtectedIpc<undefined, AppInfoDTO>('app:getInfo', 'settings.manage', null, async () => {
    const paths = getAppPaths();
    return {
      appName: app.getName(),
      version: app.getVersion(),
      userDataPath: paths.userData,
      dbPath: paths.dbPath,
      backupsDir: paths.backupsDir,
      isPackaged: app.isPackaged,
    };
  });

  registerMasterIpcHandlers();
  registerTransactionIpcHandlers();
  registerFinanceIpcHandlers();
  registerAnalyticsIpcHandlers();
  registerBackupIpcHandlers();
}
