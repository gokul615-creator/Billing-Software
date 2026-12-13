import { PrismaClient } from '@prisma/client';
import { dialog, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { BackupLogDTO } from '../../shared/types/api';
import { toPaiseNumber } from '../../shared/utils/currency';
import {
  buildSqliteUrl,
  disconnectDatabase,
  getDb,
  initDatabaseClient,
} from '../database/client';
import { runEmbeddedMigrations } from '../database/migrator';
import { AppServiceError } from '../ipc/utils';
import { logger } from '../utils/logger';

function timestampTag(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function escapeSqliteString(str: string): string {
  return str.replace(/'/g, "''");
}

async function verifyCandidateBackupFile(candidatePath: string): Promise<void> {
  const resolved = path.resolve(candidatePath);
  if (path.extname(resolved).toLowerCase() !== '.db') {
    throw new AppServiceError('INVALID_BACKUP', 'Backup file must have a .db extension.');
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new AppServiceError('NOT_FOUND', 'Selected backup file does not exist.');
  }

  const probe = new PrismaClient({
    datasources: { db: { url: buildSqliteUrl(resolved) } },
  });

  try {
    await probe.$connect();
    const integrity = await probe.$queryRawUnsafe<Array<{ integrity_check: string }>>(
      'PRAGMA integrity_check;',
    );
    const checkVal = integrity[0]?.integrity_check?.toLowerCase();
    if (checkVal !== 'ok') {
      throw new AppServiceError('CORRUPT_BACKUP', 'Selected database failed SQLite integrity check.');
    }

    const tables = await probe.$queryRawUnsafe<Array<{ name: string }>>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('BusinessSettings', 'Product', 'SalesInvoice');",
    );
    if (tables.length < 3) {
      throw new AppServiceError(
        'INVALID_BACKUP',
        'Selected file is not a valid GARUDA PACKS database.',
      );
    }
  } finally {
    await probe.$disconnect();
  }
}

export const backupService = {
  async list(): Promise<BackupLogDTO[]> {
    const db = getDb();
    const rows = await db.backupLog.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      fileName: r.fileName,
      filePath: r.filePath,
      sizeBytes: toPaiseNumber(r.sizeBytes),
      type: r.type,
      notes: r.notes,
      existsOnDisk: fs.existsSync(r.filePath),
      createdAt: r.createdAt.toISOString(),
    }));
  },

  async createBackup(options: {
    backupsDir: string;
    type: 'MANUAL' | 'AUTO' | 'PRE_RESTORE';
    notes?: string;
  }): Promise<BackupLogDTO> {
    const db = getDb();
    fs.mkdirSync(options.backupsDir, { recursive: true });

    const fileName = `garuda-packs-${options.type.toLowerCase()}-${timestampTag()}.db`;
    const targetPath = path.join(options.backupsDir, fileName);

    await db.$executeRawUnsafe(`VACUUM INTO '${escapeSqliteString(targetPath)}';`);

    const stats = fs.statSync(targetPath);
    const created = await db.backupLog.create({
      data: {
        fileName,
        filePath: targetPath,
        sizeBytes: BigInt(stats.size),
        type: options.type,
        notes: options.notes ?? null,
      },
    });

    if (options.type === 'AUTO') {
      const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
      const keep = settings?.backupRetentionCount ?? 10;
      const autoLogs = await db.backupLog.findMany({
        where: { type: 'AUTO' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      for (const stale of autoLogs.slice(keep)) {
        try {
          if (fs.existsSync(stale.filePath)) fs.unlinkSync(stale.filePath);
          await db.backupLog.delete({ where: { id: stale.id } });
        } catch {
          // Ignore cleanup errors
        }
      }
    }

    logger.info('Created SQLite backup', { fileName, type: options.type, sizeBytes: stats.size });

    return {
      id: created.id,
      fileName: created.fileName,
      filePath: created.filePath,
      sizeBytes: toPaiseNumber(created.sizeBytes),
      type: created.type,
      notes: created.notes,
      existsOnDisk: true,
      createdAt: created.createdAt.toISOString(),
    };
  },

  async exportToPath(backupsDir: string): Promise<{ filePath: string | null }> {
    const defaultName = `garuda-packs-backup-${timestampTag()}.db`;
    const result = await dialog.showSaveDialog({
      title: 'Export Database Backup',
      defaultPath: defaultName,
      filters: [{ name: 'SQLite Database Backup', extensions: ['db'] }],
    });
    if (result.canceled || !result.filePath) {
      return { filePath: null };
    }

    const db = getDb();
    if (fs.existsSync(result.filePath)) {
      fs.unlinkSync(result.filePath);
    }
    await db.$executeRawUnsafe(`VACUUM INTO '${escapeSqliteString(result.filePath)}';`);

    const stats = fs.statSync(result.filePath);
    fs.mkdirSync(backupsDir, { recursive: true });
    await db.backupLog.create({
      data: {
        fileName: path.basename(result.filePath),
        filePath: result.filePath,
        sizeBytes: BigInt(stats.size),
        type: 'MANUAL',
        notes: 'Exported to external location',
      },
    });

    return { filePath: result.filePath };
  },

  async restoreFromFile(options: {
    dbPath: string;
    backupsDir: string;
    migrationsDir: string;
    filePath?: string;
  }): Promise<{ restoredFrom: string; preRestoreBackup: string }> {
    let sourcePath = options.filePath;
    if (!sourcePath) {
      const pick = await dialog.showOpenDialog({
        title: 'Select Backup Database File (.db) to Restore',
        defaultPath: options.backupsDir,
        properties: ['openFile'],
        filters: [{ name: 'SQLite Database', extensions: ['db'] }],
      });
      if (pick.canceled || pick.filePaths.length === 0) {
        throw new AppServiceError('CANCELLED', 'Database restore was cancelled.');
      }
      sourcePath = pick.filePaths[0];
    }

    await verifyCandidateBackupFile(sourcePath);

    // Create mandatory safety backup before replacing active DB
    const safety = await this.createBackup({
      backupsDir: options.backupsDir,
      type: 'PRE_RESTORE',
      notes: `Safety snapshot before restoring ${path.basename(sourcePath)}`,
    });

    await disconnectDatabase();

    // Remove WAL/SHM sidecar files before overwriting active DB
    for (const suffix of ['', '-wal', '-shm']) {
      const p = `${options.dbPath}${suffix}`;
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
      }
    }

    fs.copyFileSync(sourcePath, options.dbPath);

    const prisma = await initDatabaseClient(options.dbPath);
    await runEmbeddedMigrations(prisma, options.migrationsDir);

    // Record the pre-restore safety snapshot inside the restored DB so the user can undo from UI
    try {
      await prisma.backupLog.create({
        data: {
          fileName: safety.fileName,
          filePath: safety.filePath,
          sizeBytes: BigInt(safety.sizeBytes),
          type: 'PRE_RESTORE',
          notes: `Safety snapshot before restoring ${path.basename(sourcePath)}`,
        },
      });
    } catch {
      // Ignore if BackupLog insert fails on legacy schema
    }

    logger.info('Database restored successfully', {
      restoredFrom: sourcePath,
      preRestoreBackup: safety.filePath,
    });

    return {
      restoredFrom: sourcePath,
      preRestoreBackup: safety.filePath,
    };
  },

  async openBackupsFolder(backupsDir: string): Promise<{ opened: boolean }> {
    fs.mkdirSync(backupsDir, { recursive: true });
    const err = await shell.openPath(backupsDir);
    if (err) {
      throw new AppServiceError('OPEN_FAILED', err);
    }
    return { opened: true };
  },
};
