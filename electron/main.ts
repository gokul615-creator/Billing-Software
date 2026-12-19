import { app, BrowserWindow, screen, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { disconnectDatabase, getDb, initDatabaseClient } from './database/client';
import { runEmbeddedMigrations } from './database/migrator';
import { ensureDefaultSeedData } from './database/seed';
import { registerAllIpcHandlers } from './ipc';
import { authService } from './security/auth.service';
import { backupService } from './services/backup.service';
import { initLogger, logger } from './utils/logger';
import { getAppPaths } from './utils/paths';
import {
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  saveWindowState,
} from './utils/window-state';

let mainWindow: BrowserWindow | null = null;

function resolvePreloadPath(): string {
  const candidates = [
    path.resolve(__dirname, 'preload.js'),
    path.join(app.getAppPath(), 'dist-electron', 'electron', 'preload.js'),
  ];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  return found ?? candidates[0];
}

function resolveAppIconPath(): string | undefined {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, 'build', 'icon.ico'),
        path.join(process.resourcesPath, 'build', 'icon.png'),
      ]
    : [
        path.join(app.getAppPath(), 'build', 'icon.ico'),
        path.join(app.getAppPath(), 'build', 'icon.png'),
      ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildFallbackErrorHtml(params: {
  heading: string;
  description: string;
  detail: string;
  retryHref?: string;
}): string {
  const retryButton = params.retryHref
    ? `<a href="${escapeHtml(params.retryHref)}" class="btn">Reload Application</a>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>GARUDA PACKS — Application Notice</title>
  <style>
    html, body { background: #F8F9F4; color: #283226; margin: 0; font-family: 'Segoe UI', sans-serif; }
    .wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; }
    .card { width: 100%; max-width: 480px; background: #FFFFFF; border: 1px solid #E4E8DC; border-radius: 12px; padding: 24px; }
    .brand { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #5F665A; margin: 0 0 4px 0; }
    h1 { font-size: 18px; font-weight: 700; color: #283226; margin: 0 0 10px 0; }
    p { font-size: 14px; line-height: 1.5; color: #5F665A; margin: 0 0 14px 0; }
    .detail { background: #F8F9F4; border: 1px solid #E4E8DC; border-radius: 8px; padding: 10px 12px; font-family: Consolas, monospace; font-size: 12px; color: #283226; word-break: break-word; margin-bottom: 18px; }
    .btn { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 40px; border-radius: 8px; background: #556B2F; color: #FFFFFF; text-decoration: none; font-size: 14px; font-weight: 600; }
    .btn:hover { background: #3F5125; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <p class="brand">GARUDA PACKS</p>
      <h1>${escapeHtml(params.heading)}</h1>
      <p>${escapeHtml(params.description)}</p>
      <div class="detail">${escapeHtml(params.detail)}</div>
      ${retryButton}
    </div>
  </div>
</body>
</html>`;
}

function getAppEntryUrl(): string {
  if (!app.isPackaged) {
    return 'http://localhost:5173';
  }
  return pathToFileURL(path.join(app.getAppPath(), 'dist', 'index.html')).toString();
}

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

async function createWindow(userDataDir: string): Promise<void> {
  const preloadPath = resolvePreloadPath();
  if (!fs.existsSync(preloadPath)) {
    throw new Error(`Preload bridge script not found at: ${preloadPath}`);
  }
  const iconPath = resolveAppIconPath();
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const initialBounds = loadWindowState(userDataDir, displays);

  mainWindow = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    icon: iconPath,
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

  let windowShown = false;
  let saveTimer: NodeJS.Timeout | null = null;

  const persistCurrentBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed() || !windowShown) return;
    const isMaximized = mainWindow.isMaximized();
    const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    saveWindowState(userDataDir, {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized,
    });
  };

  const schedulePersistBounds = () => {
    if (!windowShown) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persistCurrentBounds, 250);
  };

  mainWindow.on('resize', schedulePersistBounds);
  mainWindow.on('move', schedulePersistBounds);
  mainWindow.on('close', () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    persistCurrentBounds();
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (initialBounds.isMaximized) {
      mainWindow.maximize();
    }
    windowShown = true;
    mainWindow.show();
  });

  const showLoadErrorScreen = (heading: string, description: string, detail: string) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const html = buildFallbackErrorHtml({
      heading,
      description,
      detail,
      retryHref: getAppEntryUrl(),
    });
    windowShown = true;
    void mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
  };

  mainWindow.webContents.on('preload-error', (_event, failedPreloadPath, error) => {
    logger.error('Renderer preload script failed to load', {
      preloadPath: failedPreloadPath,
      message: error?.message,
      stack: error?.stack,
    });
    showLoadErrorScreen(
      'GARUDA PACKS desktop bridge failed to start',
      'A required security preload script could not initialize. Please reopen GARUDA PACKS or check the application logs.',
      `${error?.message || 'Preload error'} (${failedPreloadPath})`,
    );
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (level >= 2) {
      logger.warn('Renderer console warning/error', { level, message, line, sourceId });
    }
  });

  mainWindow.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL) => {
      if (errorCode === -3 || validatedURL.startsWith('data:')) return;
      logger.error('Main window failed to load content', { errorCode, errorDescription, validatedURL });
      showLoadErrorScreen(
        'Could not open GARUDA PACKS screen',
        'The application screen failed to load. Check if another instance is updating or click Reload below.',
        `${errorDescription} (Code ${errorCode})`,
      );
    },
  );

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logger.error('Renderer process exited unexpectedly', details);
    showLoadErrorScreen(
      'Application screen recovered',
      'The screen stopped responding unexpectedly. Your saved database records are intact. Click Reload to reopen.',
      `Reason: ${details.reason} (exit code ${details.exitCode})`,
    );
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const cleanTargetUrl = targetUrl.split('#')[0].split('?')[0];
    const allowedDevOrigin = !app.isPackaged && cleanTargetUrl.startsWith('http://localhost:5173');
    const allowedFileUrl =
      app.isPackaged &&
      cleanTargetUrl.startsWith('file://') &&
      cleanTargetUrl.endsWith('/dist/index.html');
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

async function showStartupErrorWindow(error: unknown, logsDir: string): Promise<void> {
  const iconPath = resolveAppIconPath();
  const detail = error instanceof Error ? error.message : String(error);
  const errorWin = new BrowserWindow({
    width: 560,
    height: 400,
    resizable: false,
    icon: iconPath,
    title: 'GARUDA PACKS — Startup Error',
    backgroundColor: '#F8F9F4',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const html = buildFallbackErrorHtml({
    heading: 'GARUDA PACKS could not start',
    description: `Please ensure no other instance or backup tool is locking the database. Logs folder: ${logsDir}`,
    detail,
  });

  errorWin.once('ready-to-show', () => errorWin.show());
  await errorWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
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

  if (process.platform === 'win32') {
    app.setAppUserModelId('com.garudapacks.wholesale.billing');
  }

  app.whenReady().then(async () => {
    const paths = getAppPaths();
    try {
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
      await createWindow(paths.userData);
    } catch (error) {
      logger.error('Failed to bootstrap application', error);
      await showStartupErrorWindow(error, paths.logsDir);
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
