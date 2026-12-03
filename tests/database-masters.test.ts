import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { categoryService } from '../electron/services/category.service';
import { customerService } from '../electron/services/customer.service';
import { productService } from '../electron/services/product.service';
import { settingsService } from '../electron/services/settings.service';
import { supplierService } from '../electron/services/supplier.service';

describe('Phase 2: SQLite Migrations & Master Data Services', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vyapardesk-p2-'));
  const dbPath = path.join(tempDir, 'test.db');

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');
    const applied = await runEmbeddedMigrations(prisma, migrationsDir);
    expect(applied.length).toBeGreaterThanOrEqual(1);
    await ensureDefaultSeedData(prisma);
  });

  afterAll(async () => {
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // Ignore Windows temp file lock cleanup
    }
  });

  it('seeds and updates business settings', async () => {
    const initial = await settingsService.get();
    expect(initial.businessName).toBe('My Wholesale Enterprise');
    expect(initial.stateCode).toBe('33');

    const updated = await settingsService.update({
      ...initial,
      businessName: 'Sri Lakshmi Wholesale Traders',
      gstin: '33ABCDE1234F1Z5',
      stateCode: '33',
      stateName: 'Tamil Nadu',
    });
    expect(updated.businessName).toBe('Sri Lakshmi Wholesale Traders');
    expect(updated.gstin).toBe('33ABCDE1234F1Z5');
  });

  it('creates categories, products with opening stock movement, customers, and suppliers', async () => {
    const cat = await categoryService.create({ name: 'Spices', description: 'Whole spices' });
    expect(cat.name).toBe('Spices');

    const prod = await productService.create({
      name: 'Black Pepper 25kg',
      sku: 'sp-pep-25',
      barcode: '',
      hsnCode: '0904',
      description: 'Whole Malabar pepper',
      categoryId: cat.id,
      unit: 'BAG',
      purchasePricePaise: 1200000,
      sellingPricePaise: 1450000,
      mrpPaise: 1600000,
      gstBps: 500,
      stockMilli: 10000, // 10 bags
      minStockMilli: 3000,
    });
    expect(prod.sku).toBe('SP-PEP-25');
    expect(prod.stockMilli).toBe(10000);

    const cust = await customerService.create({
      name: 'Annapurna Supermart',
      contactPerson: 'Karthik',
      phone: '9876543210',
      email: '',
      gstin: '33AABCA1234B1Z2',
      address: '12 Market Road',
      city: 'Madurai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '625001',
      openingBalancePaise: 50000,
      creditLimitPaise: 5000000,
      notes: '',
    });
    expect(cust.outstandingPaise).toBe(50000);

    const supp = await supplierService.create({
      name: 'Kochi Spice Estates',
      contactPerson: 'Mathew',
      phone: '9847000000',
      email: '',
      gstin: '32AABCK1234C1Z9',
      address: 'Spice Yard 4',
      city: 'Kochi',
      stateName: 'Kerala',
      stateCode: '32',
      pincode: '682001',
      openingBalancePaise: 100000,
      notes: '',
    });
    expect(supp.outstandingPaise).toBe(100000);
  });
});
