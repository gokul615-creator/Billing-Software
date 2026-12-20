import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { backupService } from '../electron/services/backup.service';
import { categoryService } from '../electron/services/category.service';

describe('Phase 6: Atomic SQLite Backup & Verified Restore', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-packs-p6-'));
  const dbPath = path.join(tempDir, 'wholesale.db');
  const backupsDir = path.join(tempDir, 'backups');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, migrationsDir);
    await ensureDefaultSeedData(prisma);
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp lock
    }
  });

  it('creates VACUUM INTO backup, verifies restore, and creates pre-restore safety snapshot', async () => {
    await categoryService.create({ name: 'Before Backup Category', description: '' });

    const snap = await backupService.createBackup({
      backupsDir,
      type: 'MANUAL',
      notes: 'Clean state',
    });
    expect(snap.existsOnDisk).toBe(true);
    expect(snap.sizeBytes).toBeGreaterThan(0);

    // Mutate database after backup
    await categoryService.create({ name: 'After Backup Category', description: '' });
    let cats = await categoryService.list();
    expect(cats.some((c) => c.name === 'After Backup Category')).toBe(true);

    // Restore from snapshot -> After Backup Category disappears, preRestoreBackup exists
    const res = await backupService.restoreFromFile({
      dbPath,
      backupsDir,
      migrationsDir,
      filePath: snap.filePath,
    });
    expect(fs.existsSync(res.preRestoreBackup)).toBe(true);

    cats = await categoryService.list();
    expect(cats.some((c) => c.name === 'Before Backup Category')).toBe(true);
    expect(cats.some((c) => c.name === 'After Backup Category')).toBe(false);
  });

  it('handles rapid back-to-back backups in the same second and rejects corrupt backup files cleanly', async () => {
    const b1 = await backupService.createBackup({ backupsDir, type: 'MANUAL', notes: 'Rapid 1' });
    const b2 = await backupService.createBackup({ backupsDir, type: 'MANUAL', notes: 'Rapid 2' });
    expect(b1.filePath).not.toBe(b2.filePath);
    expect(fs.existsSync(b1.filePath)).toBe(true);
    expect(fs.existsSync(b2.filePath)).toBe(true);

    const corruptPath = path.join(tempDir, 'corrupt-test.db');
    fs.writeFileSync(corruptPath, Buffer.from('corrupt sqlite header'));
    await expect(
      backupService.restoreFromFile({ dbPath, backupsDir, migrationsDir, filePath: corruptPath }),
    ).rejects.toMatchObject({ code: 'CORRUPT_BACKUP' });
  });
});
