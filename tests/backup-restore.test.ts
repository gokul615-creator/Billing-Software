import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { backupService } from '../electron/services/backup.service';
import { categoryService } from '../electron/services/category.service';
import { productService } from '../electron/services/product.service';

describe('Phase 6 (PostgreSQL): JSON Snapshot Backup, Checksum Verification & Sequence Reset', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-packs-p6-'));
  const dbKey = path.join(tempDir, 'pg-backup-test.db');
  const backupsDir = path.join(tempDir, 'backups');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbKey);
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

  it('creates JSON snapshot backup, verifies restore into mutated/clean DB, creates pre-restore safety snapshot, and resets Postgres sequences', async () => {
    await categoryService.create({ name: 'Before Backup Category', description: '' });
    await productService.create({
      name: 'Pre-Backup Cup',
      sku: 'PRE-CUP-1',
      barcode: '',
      hsnCode: '',
      description: '',
      categoryId: null,
      unit: 'PCS',
      purchasePricePaise: 500,
      wholesalePricePaise: 800,
      gstBps: 1800,
      stockMilli: 10000,
      minStockMilli: 2000,
    });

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
      backupsDir,
      migrationsDir,
      filePath: snap.filePath,
    });
    expect(fs.existsSync(res.preRestoreBackup)).toBe(true);

    cats = await categoryService.list();
    expect(cats.some((c) => c.name === 'Before Backup Category')).toBe(true);
    expect(cats.some((c) => c.name === 'After Backup Category')).toBe(false);

    // Creating new records after restore must succeed without ID collision (sequences reset via setval)
    const postRestoreCat = await categoryService.create({
      name: 'Post Restore Sequence Check',
      description: '',
    });
    expect(postRestoreCat.id).toBeGreaterThan(1);
    const postRestoreProd = await productService.create({
      name: 'Post Restore Cup',
      sku: 'POST-CUP-2',
      barcode: '',
      hsnCode: '',
      description: '',
      categoryId: postRestoreCat.id,
      unit: 'PCS',
      purchasePricePaise: 600,
      wholesalePricePaise: 900,
      gstBps: 1800,
      stockMilli: 5000,
      minStockMilli: 1000,
    });
    expect(postRestoreProd.id).toBeGreaterThan(1);
  });

  it('handles rapid back-to-back backups in the same second and rejects tampered or corrupt backup files', async () => {
    const b1 = await backupService.createBackup({ backupsDir, type: 'MANUAL', notes: 'Rapid 1' });
    const b2 = await backupService.createBackup({ backupsDir, type: 'MANUAL', notes: 'Rapid 2' });
    expect(b1.filePath).not.toBe(b2.filePath);
    expect(fs.existsSync(b1.filePath)).toBe(true);
    expect(fs.existsSync(b2.filePath)).toBe(true);

    // Tamper with snapshot content without updating SHA-256 digest
    const originalJson = fs.readFileSync(b1.filePath, 'utf8');
    const tamperedPath = path.join(tempDir, 'tampered-backup.json');
    fs.writeFileSync(
      tamperedPath,
      originalJson.replace('"Before Backup Category"', '"Hacked Category Name"'),
      'utf8',
    );
    await expect(
      backupService.restoreFromFile({ backupsDir, migrationsDir, filePath: tamperedPath }),
    ).rejects.toMatchObject({ code: 'CORRUPT_BACKUP' });

    const corruptPath = path.join(tempDir, 'corrupt-test.json');
    fs.writeFileSync(corruptPath, Buffer.from('corrupt backup payload'));
    await expect(
      backupService.restoreFromFile({ backupsDir, migrationsDir, filePath: corruptPath }),
    ).rejects.toMatchObject({ code: 'CORRUPT_BACKUP' });
  });
});
