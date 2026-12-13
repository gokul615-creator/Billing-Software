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

describe('GARUDA PACKS: SQLite Migrations & Master Data Services', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-packs-p2-'));
  const dbPath = path.join(tempDir, 'test.db');

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');
    const applied = await runEmbeddedMigrations(prisma, migrationsDir);
    expect(applied.length).toBeGreaterThanOrEqual(2);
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

  it('seeds GARUDA PACKS defaults and updates settings', async () => {
    const initial = await settingsService.get();
    expect(initial.businessName).toBe('GARUDA PACKS');
    expect(initial.stateCode).toBe('33');
    expect(initial.defaultInvoiceFormat).toBe('A4_GST');
    expect(initial.allowNegativeStock).toBe(false);

    const updated = await settingsService.update({
      ...initial,
      businessName: 'GARUDA PACKS',
      gstin: '33ABCDE1234F1Z5',
      stateCode: '33',
      stateName: 'Tamil Nadu',
      defaultInvoiceFormat: 'A4_COMPACT',
    });
    expect(updated.businessName).toBe('GARUDA PACKS');
    expect(updated.gstin).toBe('33ABCDE1234F1Z5');
    expect(updated.defaultInvoiceFormat).toBe('A4_COMPACT');
  });

  it('creates, updates, and deletes categories, products, customers, and suppliers', async () => {
    const cat = await categoryService.create({
      name: 'Areca Plates',
      description: 'Eco-friendly plates',
    });
    expect(cat.name).toBe('Areca Plates');

    const prod = await productService.create({
      name: '10 Inch Areca Plate (25 Pcs)',
      sku: 'gp-areca-10',
      barcode: '',
      hsnCode: '4602',
      description: '',
      categoryId: cat.id,
      unit: 'PACKET',
      purchasePricePaise: 9500,
      sellingPricePaise: 12000,
      mrpPaise: null,
      gstBps: 500,
      stockMilli: 10500, // 10.5 packets (decimal qty)
      minStockMilli: 3000,
    });
    expect(prod.sku).toBe('GP-ARECA-10');
    expect(prod.stockMilli).toBe(10500);

    // Deleting category unlinks product cleanly
    await categoryService.delete(cat.id);
    const reloadedProd = await productService.getById(prod.id);
    expect(reloadedProd.categoryId).toBeNull();

    // Unused product can be deleted cleanly
    const delProd = await productService.delete(prod.id);
    expect(delProd.deleted).toBe(true);

    const cust = await customerService.create({
      name: 'Annapurna Bakery & Sweets',
      contactPerson: '',
      phone: '9876543210',
      email: '',
      gstin: '33AABCA1234B1Z2',
      address: '12 Market Road, Madurai',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 50000,
      creditLimitPaise: null,
      notes: '',
    });
    expect(cust.outstandingPaise).toBe(50000);

    const supp = await supplierService.create({
      name: 'GreenLeaf Packaging Mills',
      contactPerson: '',
      phone: '9847000000',
      email: '',
      gstin: '32AABCK1234C1Z9',
      address: 'Kochi Industrial Estate',
      city: '',
      stateName: 'Kerala',
      stateCode: '32',
      pincode: '',
      openingBalancePaise: 100000,
      notes: '',
    });
    expect(supp.outstandingPaise).toBe(100000);
  });
});
