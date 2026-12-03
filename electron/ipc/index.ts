import { app } from 'electron';
import { AppInfoDTO } from '../../shared/types/api';
import { getAppPaths } from '../utils/paths';
import { registerAnalyticsIpcHandlers } from './analytics.ipc';
import { registerBackupIpcHandlers } from './backup.ipc';
import { registerFinanceIpcHandlers } from './finance.ipc';
import { registerMasterIpcHandlers } from './masters.ipc';
import { registerTransactionIpcHandlers } from './transactions.ipc';
import { registerValidatedIpc } from './utils';

export function registerAllIpcHandlers(): void {
  registerValidatedIpc<undefined, AppInfoDTO>('app:getInfo', null, async () => {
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
