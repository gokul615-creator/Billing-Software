import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import { disconnectDatabase, getDb, initDatabaseClient } from './database/client';
import { runEmbeddedMigrations } from './database/migrator';
import { ensureDefaultSeedData } from './database/seed';
import { registerAllIpcHandlers } from './ipc';
import { authService } from './security/auth.service';
import { backupService } from './services/backup.service';
import { initLogger, logger } from './utils/logger';
import { getAppPaths } from './utils/paths';

let mainWindow: BrowserWindow | null = null;

function configureSecurityHeaders(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const csp = app.isPackaged
      ? "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self';"
      : "default-src 'self' http://localhost:5173; script-src 'self' 'unsafe-inline' http://localhost:5173; style-src 'self' 'unsafe-inline' http://localhost:5173; img-src 'self' data: http://localhost:5173; font-src 'self' data:; connect-src 'self' ws://localhost:5173 http://localhost:5173;";

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
      },
    });
  });
}

async function createWindow(): Promise<void> {
  const preloadPath = path.join(__dirname, 'preload.js');

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1120,
    minHeight: 720,
    title: 'GARUDA PACKS — Wholesale Billing & Stock Management',
    backgroundColor: '#F8F9F4',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedDevOrigin = !app.isPackaged && targetUrl.startsWith('http://localhost:5173');
    const allowedFileUrl = app.isPackaged && targetUrl.startsWith('file://') && targetUrl.endsWith('/dist/index.html');
    if (!allowedDevOrigin && !allowedFileUrl) {
      event.preventDefault();
    }
  });

  if (!app.isPackaged) {
    await mainWindow.loadURL('http://localhost:5173');
  } else {
    const indexHtml = path.join(app.getAppPath(), 'dist', 'index.html');
    await mainWindow.loadFile(indexHtml);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const paths = getAppPaths();
      initLogger(paths.logsDir);
      logger.info('Starting GARUDA PACKS Desktop Application', {
        version: app.getVersion(),
        isPackaged: app.isPackaged,
        userData: paths.userData,
      });

      configureSecurityHeaders();

      const prisma = await initDatabaseClient(paths.dbPath);
      await runEmbeddedMigrations(prisma, paths.migrationsDir);
      await ensureDefaultSeedData(prisma);
      authService.configureSessionStorage(paths.userData);

      registerAllIpcHandlers();
      await createWindow();
    } catch (error) {
      logger.error('Failed to bootstrap application', error);
      app.quit();
    }
  });

  app.on('window-all-closed', async () => {
    try {
      const db = getDb();
      const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
      if (settings?.autoBackupOnExit) {
        const paths = getAppPaths();
        await backupService.createBackup({
          backupsDir: paths.backupsDir,
          type: 'AUTO',
          notes: 'Automatic backup on exit',
        });
      }
    } catch (err) {
      logger.warn('Auto-backup on exit skipped', err);
    }

    await disconnectDatabase();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
