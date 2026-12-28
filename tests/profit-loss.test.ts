import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasPermission } from '../shared/constants/permissions';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { clearLoginRateLimits } from '../electron/security/auth.service';
import { categoryService } from '../electron/services/category.service';
import { customerService } from '../electron/services/customer.service';
import { invoiceService } from '../electron/services/invoice.service';
import { productService } from '../electron/services/product.service';
import { reportService } from '../electron/services/report.service';
import { createApiApp } from '../server/app';

describe('Admin-Only Profit & Loss Report (Monthly, Lifetime, Per-Product & RBAC)', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-pnl-test-'));
  const dbKey = path.join(tempDir, 'profit-loss.db');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  const app = createApiApp({ backupsDir: tempDir, staticDir: null });
  let adminToken = '';
  let adminMobileToken = '';
  let empToken = '';
  let empMobileToken = '';

  beforeAll(async () => {
    clearLoginRateLimits();
    const prisma = await initDatabaseClient(dbKey);
    await runEmbeddedMigrations(prisma, migrationsDir);
    await ensureDefaultSeedData(prisma);

    const adminRes = await request(app).post('/api/v1/auth/setup-admin').send({
      username: 'pnladmin',
      displayName: 'P&L Admin',
      password: 'AdminPass#2026',
      clientType: 'DESKTOP',
    });
    expect(adminRes.status).toBe(201);
    adminToken = adminRes.body.data.token;

    const mobileAdminRes = await request(app).post('/api/v1/auth/login').send({
      username: 'pnladmin',
      password: 'AdminPass#2026',
      clientType: 'MOBILE_PWA',
    });
    expect(mobileAdminRes.status).toBe(200);
    adminMobileToken = mobileAdminRes.body.data.token;

    await request(app)
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'pnlemp',
        displayName: 'Counter Staff',
        password: 'EmpPass#2026',
      })
      .expect(201);

    const empDesktop = await request(app).post('/api/v1/auth/login').send({
      username: 'pnlemp',
      password: 'EmpPass#2026',
      clientType: 'DESKTOP',
    });
    empToken = empDesktop.body.data.token;

    const empMobile = await request(app).post('/api/v1/auth/login').send({
      username: 'pnlemp',
      password: 'EmpPass#2026',
      clientType: 'MOBILE_PWA',
    });
    empMobileToken = empMobile.body.data.token;

    const catCups = await categoryService.create({ name: 'Disposable Cups', description: '' });
    const catBags = await categoryService.create({ name: 'Carry Bags', description: '' });
    const customer = await customerService.create({
      name: 'Sri Murugan Bakery',
      contactPerson: '',
      phone: '9840011223',
      email: '',
      gstin: '',
      address: '',
      city: 'Chennai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      defaultPriceType: 'WHOLESALE',
      notes: '',
    });

    // Product A: purchase ₹80.00 (8000), wholesale ₹120.00 (12000) excl GST
    const prodA = await productService.create({
      name: 'Paper Cup 200ml',
      sku: 'CUP-200',
      barcode: '',
      hsnCode: '4823',
      description: '',
      categoryId: catCups.id,
      unit: 'PACK',
      purchasePricePaise: 8000,
      wholesalePricePaise: 12000,
      wholesaleGstMode: 'EXCLUSIVE',
      gstBps: 1800,
      stockMilli: 50000,
      minStockMilli: 2000,
    });

    // Product B: purchase ₹100.00 (10000), wholesale ₹70.00 (7000) excl GST (sold at a loss)
    const prodB = await productService.create({
      name: 'Clearance Carry Bag',
      sku: 'BAG-CLR',
      barcode: '',
      hsnCode: '3923',
      description: '',
      categoryId: catBags.id,
      unit: 'KG',
      purchasePricePaise: 10000,
      wholesalePricePaise: 7000,
      wholesaleGstMode: 'EXCLUSIVE',
      gstBps: 500,
      stockMilli: 50000,
      minStockMilli: 2000,
    });

    // Nov 2026 finalized sale: 2.5 units of Product A -> Rev excl GST 30000, COGS 20000, Profit +10000
    await invoiceService.save(
      {
        finalize: true,
        customerId: customer.id,
        invoiceDate: '2026-11-15',
        priceType: 'WHOLESALE',
        extraDiscountPaise: 0,
        notes: '',
        terms: '',
        items: [
          {
            productId: prodA.id,
            qtyMilli: 2500,
            unitPricePaise: 12000,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 1800,
          },
        ],
      },
      { id: 1, name: 'P&L Admin', role: 'ADMIN' },
    );

    // Dec 2026 finalized sale: 1 unit Product A (Rev 12000, COGS 8000, Profit +4000)
    // + 1 unit Product B (Rev 7000, COGS 10000, Loss -3000)
    await invoiceService.save(
      {
        finalize: true,
        customerId: customer.id,
        invoiceDate: '2026-12-10',
        priceType: 'WHOLESALE',
        extraDiscountPaise: 0,
        notes: '',
        terms: '',
        items: [
          {
            productId: prodA.id,
            qtyMilli: 1000,
            unitPricePaise: 12000,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 1800,
          },
          {
            productId: prodB.id,
            qtyMilli: 1000,
            unitPricePaise: 7000,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 500,
          },
        ],
      },
      { id: 1, name: 'P&L Admin', role: 'ADMIN' },
    );

    // Draft & Cancelled invoices must NEVER appear in P&L stats
    await invoiceService.save(
      {
        finalize: false,
        customerId: customer.id,
        invoiceDate: '2026-12-12',
        priceType: 'WHOLESALE',
        extraDiscountPaise: 0,
        notes: '',
        terms: '',
        items: [
          {
            productId: prodA.id,
            qtyMilli: 10000,
            unitPricePaise: 12000,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 1800,
          },
        ],
      },
      { id: 1, name: 'P&L Admin', role: 'ADMIN' },
    );

    const toCancel = await invoiceService.save(
      {
        finalize: true,
        customerId: customer.id,
        invoiceDate: '2026-12-14',
        priceType: 'WHOLESALE',
        extraDiscountPaise: 0,
        notes: '',
        terms: '',
        items: [
          {
            productId: prodA.id,
            qtyMilli: 5000,
            unitPricePaise: 12000,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 1800,
          },
        ],
      },
      { id: 1, name: 'P&L Admin', role: 'ADMIN' },
    );
    await invoiceService.cancel({ id: toCancel.id, reason: 'QA cancel exclusion test' });

    // Updating Product A purchase price later must NOT mutate saved cost snapshots
    await productService.update({
      id: prodA.id,
      name: prodA.name,
      sku: prodA.sku,
      barcode: '',
      hsnCode: '4823',
      description: '',
      categoryId: prodA.categoryId,
      unit: prodA.unit,
      purchasePricePaise: 15000,
      wholesalePricePaise: 12000,
      wholesaleGstMode: 'EXCLUSIVE',
      gstBps: 1800,
      minStockMilli: 2000,
    });
  });

  afterAll(async () => {
    clearLoginRateLimits();
    await disconnectDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes exact monthly, lifetime, per-product, and category profit & loss in integer paise', async () => {
    const decReport = await reportService.profitLoss({ month: '2026-12' });

    expect(decReport.selectedMonth).toBe('2026-12');
    expect(decReport.availableMonths).toEqual(['2026-12', '2026-11']);

    // Dec 2026: Rev 12000 + 7000 = 19000, COGS 8000 + 10000 = 18000, Net Profit = +1000
    expect(decReport.monthSummary.invoiceCount).toBe(1);
    expect(decReport.monthSummary.revenueExclGstPaise).toBe(19000);
    expect(decReport.monthSummary.purchaseCostPaise).toBe(18000);
    expect(decReport.monthSummary.netProfitPaise).toBe(1000);
    expect(decReport.monthSummary.profitableProductCount).toBe(1);
    expect(decReport.monthSummary.lossProductCount).toBe(1);

    // Lifetime: Nov (30000 rev / 20000 cost / +10000) + Dec (19000 rev / 18000 cost / +1000)
    expect(decReport.lifetimeSummary.invoiceCount).toBe(2);
    expect(decReport.lifetimeSummary.revenueExclGstPaise).toBe(49000);
    expect(decReport.lifetimeSummary.purchaseCostPaise).toBe(38000);
    expect(decReport.lifetimeSummary.netProfitPaise).toBe(11000);

    // Monthly series chronological order
    expect(decReport.monthlySeries.map((m) => [m.month, m.netProfitPaise])).toEqual([
      ['2026-11', 10000],
      ['2026-12', 1000],
    ]);

    const cupRow = decReport.productBreakdown.find((r) => r.sku === 'CUP-200');
    const bagRow = decReport.productBreakdown.find((r) => r.sku === 'BAG-CLR');
    expect(cupRow?.monthNetProfitPaise).toBe(4000);
    expect(cupRow?.lifetimeNetProfitPaise).toBe(14000);
    expect(bagRow?.monthNetProfitPaise).toBe(-3000);
    expect(bagRow?.lifetimeNetProfitPaise).toBe(-3000);

    const catSum = decReport.categoryBreakdown.reduce((s, c) => s + c.lifetimeNetProfitPaise, 0);
    expect(catSum).toBe(11000);
  });

  it('enforces strict ADMIN-only access on profit.view permission and /api/v1/reports/profit-loss', async () => {
    expect(hasPermission('ADMIN', 'profit.view')).toBe(true);
    expect(hasPermission('EMPLOYEE', 'profit.view')).toBe(false);

    const unauth = await request(app).get('/api/v1/reports/profit-loss');
    expect(unauth.status).toBe(401);

    const empDesktop = await request(app)
      .get('/api/v1/reports/profit-loss')
      .set('Authorization', `Bearer ${empToken}`);
    expect(empDesktop.status).toBe(403);

    const empMobile = await request(app)
      .get('/api/v1/reports/profit-loss')
      .set('Authorization', `Bearer ${empMobileToken}`);
    expect(empMobile.status).toBe(403);

    const adminDesktop = await request(app)
      .get('/api/v1/reports/profit-loss?month=2026-12')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDesktop.status).toBe(200);
    expect(adminDesktop.body.data.lifetimeSummary.netProfitPaise).toBe(11000);

    const adminMobile = await request(app)
      .get('/api/v1/reports/profit-loss?month=2026-12')
      .set('Authorization', `Bearer ${adminMobileToken}`);
    expect(adminMobile.status).toBe(200);
    expect(adminMobile.body.data.monthSummary.netProfitPaise).toBe(1000);
  });
});
