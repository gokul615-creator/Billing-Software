import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { clearLoginRateLimits } from '../electron/security/auth.service';
import { createApiApp } from '../server/app';

describe('HTTP API Security, RBAC, Mobile View-Only Lock, Idempotency & Rate Limits', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-api-sec-'));
  const dbKey = path.join(tempDir, 'api-security-test.db');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  const app = createApiApp({ backupsDir: tempDir });
  let adminToken = '';
  let employeeToken = '';
  let employeeId = 0;
  let mobileAdminToken = '';
  let productId = 0;
  let customerId = 0;

  beforeAll(async () => {
    clearLoginRateLimits();
    const prisma = await initDatabaseClient(dbKey);
    await runEmbeddedMigrations(prisma, migrationsDir);
    await ensureDefaultSeedData(prisma);

    // 1. Setup Initial Admin on Desktop
    const setupRes = await request(app)
      .post('/api/v1/auth/setup-admin')
      .send({
        username: 'apiadmin',
        displayName: 'API Admin',
        password: 'AdminPass#2026',
        clientType: 'DESKTOP',
      });
    expect(setupRes.status).toBe(201);
    adminToken = setupRes.body.data.token;

    // 2. Subsequent setup-admin attempt must fail
    const secondSetup = await request(app)
      .post('/api/v1/auth/setup-admin')
      .send({
        username: 'rogue',
        displayName: 'Rogue',
        password: 'Password123',
      });
    expect(secondSetup.status).toBe(409);

    // 3. Create Employee & sign in as Employee + Mobile Admin
    const empCreate = await request(app)
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        username: 'apiemp',
        displayName: 'Counter Staff',
        password: 'EmpPass#2026',
      });
    expect(empCreate.status).toBe(201);
    employeeId = empCreate.body.data.id;

    const empLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'apiemp', password: 'EmpPass#2026', clientType: 'DESKTOP' });
    expect(empLogin.status).toBe(200);
    employeeToken = empLogin.body.data.token;

    const mobileLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'apiadmin', password: 'AdminPass#2026', clientType: 'MOBILE_PWA' });
    expect(mobileLogin.status).toBe(200);
    mobileAdminToken = mobileLogin.body.data.token;

    // 4. Create product & customer for billing tests
    const prodRes = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'API Foil Wrap 30m',
        sku: 'API-FOIL-30',
        barcode: '',
        hsnCode: '7607',
        description: '',
        categoryId: null,
        unit: 'ROLL',
        purchasePricePaise: 9000,
        wholesalePricePaise: 12000,
        wholesaleGstMode: 'EXCLUSIVE',
        retailPricePaise: 15000,
        retailGstMode: 'INCLUSIVE',
        gstBps: 1800,
        stockMilli: 50_000,
        minStockMilli: 5_000,
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'API Wholesale Mart',
        contactPerson: '',
        phone: '9840099887',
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
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;
  });

  afterAll(async () => {
    clearLoginRateLimits();
    await disconnectDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects all unauthenticated requests (401) and blocks suppliers across all roles (403)', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(JSON.stringify(health.body)).not.toMatch(/postgres|password|DATABASE_URL/i);

    const protectedGets = [
      '/api/v1/dashboard/summary',
      '/api/v1/products',
      '/api/v1/customers',
      '/api/v1/invoices',
      '/api/v1/purchases',
      '/api/v1/payments',
      '/api/v1/employees',
      '/api/v1/settings',
      '/api/v1/backups',
      '/api/v1/reports/stock',
    ];
    for (const url of protectedGets) {
      const r = await request(app).get(url);
      expect(r.status).toBe(401);
    }

    expect((await request(app).get('/api/v1/suppliers').set('Authorization', `Bearer ${adminToken}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/suppliers').set('Authorization', `Bearer ${employeeToken}`)).status).toBe(403);
  });

  it('enforces Employee RBAC on server routes (blocks discounts, overrides, settings, backups, employees, stock adjustment, deletes)', async () => {
    expect((await request(app).get('/api/v1/employees').set('Authorization', `Bearer ${employeeToken}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/backups').set('Authorization', `Bearer ${employeeToken}`)).status).toBe(403);
    expect((await request(app).post('/api/v1/backups/snapshot').set('Authorization', `Bearer ${employeeToken}`)).status).toBe(403);
    expect(
      (await request(app).patch('/api/v1/settings').set('Authorization', `Bearer ${employeeToken}`).send({})).status,
    ).toBe(403);
    expect(
      (await request(app)
        .post('/api/v1/inventory/adjust')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({ productId, direction: 'IN', qtyMilli: 1000 })).status,
    ).toBe(403);
    expect(
      (await request(app)
        .post('/api/v1/products/price-change-rupee')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({ productIds: [productId], target: 'WHOLESALE', direction: 'INCREASE', amountPaise: 500 })).status,
    ).toBe(403);
    expect(
      (await request(app).delete(`/api/v1/products/${productId}`).set('Authorization', `Bearer ${employeeToken}`)).status,
    ).toBe(403);

    // Employee billing with extra discount or overridden price is rejected server-side
    const discountAttempt = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        customerId,
        invoiceDate: '2026-12-27',
        priceType: 'WHOLESALE',
        finalize: true,
        extraDiscountPaise: 500,
        items: [{ productId, qtyMilli: 1000, unitPricePaise: 12000, discountBps: 0, discountPaise: 0, gstBps: 1800 }],
      });
    expect(discountAttempt.status).toBe(403);

    const overrideAttempt = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        customerId,
        invoiceDate: '2026-12-27',
        priceType: 'WHOLESALE',
        finalize: true,
        extraDiscountPaise: 0,
        items: [{ productId, qtyMilli: 1000, unitPricePaise: 9900, isPriceOverridden: true, discountBps: 0, discountPaise: 0, gstBps: 1800 }],
      });
    expect(overrideAttempt.status).toBe(403);
  });

  it('enforces Mobile View-Only mode on server even for an ADMIN session', async () => {
    // Allowed view-only endpoints succeed on mobile
    expect((await request(app).get('/api/v1/dashboard/summary').set('Authorization', `Bearer ${mobileAdminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/products').set('Authorization', `Bearer ${mobileAdminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/customers').set('Authorization', `Bearer ${mobileAdminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/invoices').set('Authorization', `Bearer ${mobileAdminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/reports/stock').set('Authorization', `Bearer ${mobileAdminToken}`)).status).toBe(200);

    // Every mutation and admin/employee route is blocked on mobile session
    const mobileBlocked = [
      request(app).post('/api/v1/invoices').set('Authorization', `Bearer ${mobileAdminToken}`).send({}),
      request(app).post('/api/v1/products').set('Authorization', `Bearer ${mobileAdminToken}`).send({}),
      request(app).post('/api/v1/customers').set('Authorization', `Bearer ${mobileAdminToken}`).send({}),
      request(app).post('/api/v1/payments').set('Authorization', `Bearer ${mobileAdminToken}`).send({}),
      request(app).post('/api/v1/inventory/adjust').set('Authorization', `Bearer ${mobileAdminToken}`).send({}),
      request(app).patch('/api/v1/settings').set('Authorization', `Bearer ${mobileAdminToken}`).send({}),
      request(app).post('/api/v1/backups/snapshot').set('Authorization', `Bearer ${mobileAdminToken}`).send({}),
      request(app).get('/api/v1/employees').set('Authorization', `Bearer ${mobileAdminToken}`),
    ];
    for (const reqPromise of mobileBlocked) {
      expect((await reqPromise).status).toBe(403);
    }
  });

  it('prevents duplicate invoice creation via Idempotency-Key and immediately rejects deactivated tokens', async () => {
    const payload = {
      customerId,
      invoiceDate: '2026-12-27',
      priceType: 'WHOLESALE',
      finalize: true,
      extraDiscountPaise: 0,
      items: [{ productId, qtyMilli: 1000, unitPricePaise: 12000, discountBps: 0, discountPaise: 0, gstBps: 1800 }],
    };

    const r1 = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'inv-retry-key-001')
      .send(payload);
    expect(r1.status).toBe(200);

    const r2 = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'inv-retry-key-001')
      .send(payload);
    expect(r2.status).toBe(200);
    expect(r2.body.data.invoiceNumber).toBe(r1.body.data.invoiceNumber);

    // Same key with tampered payload must fail with 409 IDEMPOTENCY_CONFLICT
    const rConflict = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', 'inv-retry-key-001')
      .send({ ...payload, extraDiscountPaise: 100 });
    expect(rConflict.status).toBe(409);

    // Deactivate Employee -> existing desktop token immediately returns 401
    const deactivateRes = await request(app)
      .patch(`/api/v1/employees/${employeeId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ displayName: 'Counter Staff', isActive: false });
    expect(deactivateRes.status).toBe(200);

    const empAfterDeactivate = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${employeeToken}`);
    expect(empAfterDeactivate.status).toBe(401);
  });

  it('allows same-origin browser module/CORS requests behind HTTPS proxy and returns JSON 403 for disallowed origins', async () => {
    const sameOriginRes = await request(app)
      .get('/api/v1/health')
      .set('Host', 'garuda-packs-api.onrender.com')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://garuda-packs-api.onrender.com');
    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.headers['access-control-allow-origin']).toBe(
      'https://garuda-packs-api.onrender.com',
    );

    const evilRes = await request(app)
      .get('/api/v1/health')
      .set('Host', 'garuda-packs-api.onrender.com')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://evil.example');
    expect(evilRes.status).toBe(403);
    expect(evilRes.headers['content-type']).toMatch(/application\/json/i);
    expect(evilRes.body).toEqual({
      ok: false,
      error: { code: 'FORBIDDEN', message: 'Origin not allowed by CORS policy.' },
    });
  });
});
