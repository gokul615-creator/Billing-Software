import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export interface AppPaths {
  userData: string;
  dataDir: string;
  dbPath: string;
  backupsDir: string;
  logsDir: string;
  migrationsDir: string;
}

let cachedPaths: AppPaths | null = null;

export function getAppPaths(): AppPaths {
  if (cachedPaths) return cachedPaths;

  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const backupsDir = path.join(userData, 'backups');
  const logsDir = path.join(userData, 'logs');
  const dbPath = path.join(dataDir, 'wholesale.db');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });
  fs.mkdirSync(logsDir, { recursive: true });

  const migrationsDir = app.isPackaged
    ? path.join(process.resourcesPath, 'prisma', 'migrations')
    : path.join(app.getAppPath(), 'prisma', 'migrations');

  cachedPaths = {
    userData,
    dataDir,
    dbPath,
    backupsDir,
    logsDir,
    migrationsDir,
  };

  return cachedPaths;
}
