import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { withPgRetry } from '../electron/database/concurrency';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { clearLoginRateLimits, authService } from '../electron/security/auth.service';
import { customerService } from '../electron/services/customer.service';
import { invoiceService } from '../electron/services/invoice.service';
import { paymentService } from '../electron/services/payment.service';
import { productService } from '../electron/services/product.service';
import { assertSafeTestDatabaseUrl } from '../shared/utils/db-guard';

describe('PostgreSQL Multi-Connection Concurrency, Locking & Lockout Tests', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-pg-conc-'));
  const dbKey = path.join(tempDir, 'concurrency-test.db');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  let productId = 0;
  let customerId = 0;

  beforeAll(async () => {
    clearLoginRateLimits();
    const prisma = await initDatabaseClient(dbKey);
    await runEmbeddedMigrations(prisma, migrationsDir);
    await ensureDefaultSeedData(prisma);

    const p = await productService.create({
      name: 'Concurrent Cup 250ml',
      sku: 'CONC-CUP-250',
      barcode: '',
      hsnCode: '4823',
      description: '',
      categoryId: null,
      unit: 'PACK',
      purchasePricePaise: 4000,
      wholesalePricePaise: 5500,
      wholesaleGstMode: 'EXCLUSIVE',
      retailPricePaise: 7000,
      retailGstMode: 'INCLUSIVE',
      gstBps: 1800,
      stockMilli: 100_000, // 100 packs
      minStockMilli: 5_000,
    });
    productId = p.id;

    const c = await customerService.create({
      name: 'Parallel Buyers Co',
      contactPerson: '',
      phone: '9876501122',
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
    customerId = c.id;
  });

  afterAll(async () => {
    clearLoginRateLimits();
    await disconnectDatabase();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignore temp cleanup
    }
  });

  it('allocates sequential gap-free invoice numbers under 10 simultaneous saves and deducts exact stock', async () => {
    const saves = Array.from({ length: 10 }, (_, idx) =>
      invoiceService.save({
        finalize: true,
        customerId,
        invoiceDate: '2026-12-27',
        priceType: 'WHOLESALE',
        extraDiscountPaise: 0,
        notes: `Parallel save #${idx + 1}`,
        terms: '',
        items: [
          {
            productId,
            qtyMilli: 2000, // 2 packs each => 20 packs total
            unitPricePaise: 5500,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 1800,
          },
        ],
      }),
    );

    const invoices = await Promise.all(saves);
    const numbers = invoices.map((i) => i.invoiceNumber).sort();
    expect(new Set(numbers).size).toBe(10);
    expect(numbers[0]).toMatch(/INV\/\d{4}-\d{2}\/0001$/);
    expect(numbers[9]).toMatch(/INV\/\d{4}-\d{2}\/0010$/);

    const refreshed = await productService.getById(productId);
    expect(refreshed.stockMilli).toBe(80_000);
  });

  it('prevents overselling under parallel stock depletion race using SELECT ... FOR UPDATE', async () => {
    const raceProd = await productService.create({
      name: 'Limited Foil Roll',
      sku: 'RACE-FOIL-10',
      barcode: '',
      hsnCode: '',
      description: '',
      categoryId: null,
      unit: 'PCS',
      purchasePricePaise: 8000,
      wholesalePricePaise: 10000,
      wholesaleGstMode: 'EXCLUSIVE',
      gstBps: 1800,
      stockMilli: 10_000, // 10 units
      minStockMilli: 1000,
    });

    // 5 concurrent requests each requesting 3 units (total 15 > 10 available)
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        invoiceService.save({
          finalize: true,
          customerId,
          invoiceDate: '2026-12-27',
          priceType: 'WHOLESALE',
          extraDiscountPaise: 0,
          notes: '',
          terms: '',
          items: [
            {
              productId: raceProd.id,
              qtyMilli: 3000,
              unitPricePaise: 10000,
              discountBps: 0,
              discountPaise: 0,
              gstBps: 1800,
            },
          ],
        }),
      ),
    );

    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(succeeded).toHaveLength(3);
    expect(failed).toHaveLength(2);
    for (const f of failed) {
      expect(f.reason).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    }

    const afterRace = await productService.getById(raceProd.id);
    expect(afterRace.stockMilli).toBe(1000); // 10 - 3*3 = 1 unit left, never negative
  });

  it('prevents concurrent over-allocation on invoice payments and detects concurrent draft edits', async () => {
    const creditInv = await invoiceService.save({
      finalize: true,
      customerId,
      invoiceDate: '2026-12-27',
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 1000,
          unitPricePaise: 5500,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });

    const fullBalance = creditInv.balancePaise;
    const payResults = await Promise.allSettled([
      paymentService.create({
        partyType: 'CUSTOMER',
        customerId,
        paymentDate: '2026-12-27',
        amountPaise: fullBalance,
        paymentMode: 'UPI',
        referenceNo: 'UPI-CONC-1',
        notes: '',
        allocations: [{ invoiceId: creditInv.id, allocatedPaise: fullBalance }],
      }),
      paymentService.create({
        partyType: 'CUSTOMER',
        customerId,
        paymentDate: '2026-12-27',
        amountPaise: fullBalance,
        paymentMode: 'UPI',
        referenceNo: 'UPI-CONC-2',
        notes: '',
        allocations: [{ invoiceId: creditInv.id, allocatedPaise: fullBalance }],
      }),
    ]);

    expect(payResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = payResults.filter((r) => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: 'OVER_ALLOCATION',
    });

    const settledInv = await invoiceService.getById(creditInv.id);
    expect(settledInv.balancePaise).toBe(0);
    expect(settledInv.paymentStatus).toBe('PAID');

    // Concurrent draft edit check via expectedUpdatedAt
    const draft = await invoiceService.save({
      finalize: false,
      customerId,
      invoiceDate: '2026-12-27',
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: 'Draft v1',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 1000,
          unitPricePaise: 5500,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });

    await invoiceService.save({
      id: draft.id,
      expectedUpdatedAt: draft.updatedAt,
      finalize: false,
      customerId,
      invoiceDate: '2026-12-27',
      priceType: 'WHOLESALE',
      extraDiscountPaise: 0,
      notes: 'Draft v2 by user A',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 2000,
          unitPricePaise: 5500,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 1800,
        },
      ],
    });

    await expect(
      invoiceService.save({
        id: draft.id,
        expectedUpdatedAt: draft.updatedAt, // stale timestamp held by user B
        finalize: true,
        customerId,
        invoiceDate: '2026-12-27',
        priceType: 'WHOLESALE',
        extraDiscountPaise: 0,
        notes: 'Stale finalize by user B',
        terms: '',
        items: [
          {
            productId,
            qtyMilli: 1000,
            unitPricePaise: 5500,
            discountBps: 0,
            discountPaise: 0,
            gstBps: 1800,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('verifies true two-connection PostgreSQL row locking (SELECT ... FOR UPDATE) and retry helper', async () => {
    const dbUrl = process.env.DATABASE_URL!;
    assertSafeTestDatabaseUrl(dbUrl);

    const conn1 = new Client({ connectionString: dbUrl });
    const conn2 = new Client({ connectionString: dbUrl });
    await Promise.all([conn1.connect(), conn2.connect()]);

    try {
      const pid1 = (await conn1.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pid2 = (await conn2.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      expect(pid1).not.toBe(pid2);

      // Hold a real FOR UPDATE lock on BusinessSettings in conn1
      await conn1.query('BEGIN');
      await conn1.query('SELECT "id" FROM "BusinessSettings" WHERE "id" = 1 FOR UPDATE');

      let conn2Acquired = false;
      const conn2Task = (async () => {
        await conn2.query('BEGIN');
        await conn2.query('SELECT "id" FROM "BusinessSettings" WHERE "id" = 1 FOR UPDATE');
        conn2Acquired = true;
        await conn2.query('COMMIT');
      })();

      await new Promise((r) => setTimeout(r, 150));
      expect(conn2Acquired).toBe(false); // Blocked by real Postgres lock on conn1

      await conn1.query('COMMIT');
      await conn2Task;
      expect(conn2Acquired).toBe(true);
    } finally {
      await Promise.all([conn1.end().catch(() => {}), conn2.end().catch(() => {})]);
    }

    // Verify withPgRetry retries transient 40001 / 40P01 errors only
    let attempts = 0;
    const retryResult = await withPgRetry(async () => {
      attempts++;
      if (attempts < 3) {
        const err = new Error('deadlock detected') as Error & { code?: string };
        err.code = '40P01';
        throw err;
      }
      return 'recovered';
    });
    expect(retryResult).toBe('recovered');
    expect(attempts).toBe(3);

    // Rate-limit lockout test after 5 failed logins
    clearLoginRateLimits();
    await authService.setupInitialAdminForSession({
      username: 'concadmin',
      displayName: 'Concurrency Admin',
      password: 'StrongPassword123',
      clientType: 'DESKTOP',
    });
    for (let i = 0; i < 5; i++) {
      await expect(
        authService.loginForSession({
          username: 'concadmin',
          password: 'WrongPassword',
          rateLimitKey: '127.0.0.1',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    }
    await expect(
      authService.loginForSession({
        username: 'concadmin',
        password: 'StrongPassword123',
        rateLimitKey: '127.0.0.1',
      }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});
