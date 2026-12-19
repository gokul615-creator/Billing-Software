import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { determineSupplyType } from '../shared/utils/gst';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { customerService } from '../electron/services/customer.service';
import { settingsService } from '../electron/services/settings.service';

describe('GARUDA PACKS: Focus Regression Guards & Dynamic Walk-in Retail State', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-walkin-focus-'));
  const dbPath = path.join(tempDir, 'walkin-focus.db');

  afterAll(async () => {
    await disconnectDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('derives Walk-in Retail customer stateCode from BusinessSettings on seed and keeps it synced when business state changes', async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, path.resolve(process.cwd(), 'prisma', 'migrations'));

    // Pre-create BusinessSettings in Karnataka (29) BEFORE seeding customers
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: { stateCode: '29', stateName: 'Karnataka' },
      create: {
        id: 1,
        businessName: 'GARUDA PACKS',
        stateCode: '29',
        stateName: 'Karnataka',
      },
    });

    await ensureDefaultSeedData(prisma);

    const seededWalkIn = await customerService.ensureWalkInRetail();
    expect(seededWalkIn.name).toBe('Walk-in Retail Customer');
    expect(seededWalkIn.stateCode).toBe('29');
    expect(seededWalkIn.stateName).toBe('Karnataka');
    expect(seededWalkIn.defaultPriceType).toBe('RETAIL');
    expect(determineSupplyType('29', seededWalkIn.stateCode)).toBe('INTRA_STATE');

    // Change business state in Settings from Karnataka (29) to Maharashtra (27)
    const currentSettings = await settingsService.get();
    const updatedSettings = await settingsService.update({
      ...currentSettings,
      stateCode: '27',
      stateName: 'Maharashtra',
    });
    expect(updatedSettings.stateCode).toBe('27');

    // Walk-in Retail customer must now automatically carry stateCode '27' -> still INTRA_STATE
    const syncedWalkIn = await customerService.ensureWalkInRetail();
    expect(syncedWalkIn.id).toBe(seededWalkIn.id);
    expect(syncedWalkIn.stateCode).toBe('27');
    expect(syncedWalkIn.stateName).toBe('Maharashtra');
    expect(determineSupplyType(updatedSettings.stateCode, syncedWalkIn.stateCode)).toBe(
      'INTRA_STATE',
    );
  });

  it('prevents Modal focus-effect re-runs on inline onClose callbacks and index keys in line editors', () => {
    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'ui', 'Modal.tsx'),
      'utf8',
    );
    expect(modalSource).toContain('onCloseRef.current = onClose;');
    expect(modalSource).toContain('}, [open]);');
    expect(modalSource).not.toMatch(/\},\s*\[open,\s*onClose\]\s*\)/);

    const billingSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'pages', 'BillingPage.tsx'),
      'utf8',
    );
    expect(billingSource).toContain('<tr key={line.lineId}>');
    expect(billingSource).not.toContain('<tr key={idx}>');

    const purchasesSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'pages', 'PurchasesPage.tsx'),
      'utf8',
    );
    expect(purchasesSource).toContain('<tr key={line.lineId}>');
    expect(purchasesSource).not.toContain('<tr key={idx}>');
  });
});
