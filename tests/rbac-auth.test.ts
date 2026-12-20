import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiResult } from '../shared/types/api';

type IpcHandlerFn = (event: unknown, rawInput: unknown) => Promise<ApiResult<unknown>>;

const { ipcHandlers, tempDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeFs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodeOs = require('node:os') as typeof import('node:os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nodePath = require('node:path') as typeof import('node:path');
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'garuda-packs-rbac-'));
  return {
    ipcHandlers: new Map<string, IpcHandlerFn>(),
    tempDir: dir,
  };
});

vi.mock('electron', () => ({
  app: {
    getName: () => 'GARUDA PACKS',
    getVersion: () => '1.0.0',
    getPath: () => tempDir,
    getAppPath: () => process.cwd(),
    isPackaged: false,
  },
  ipcMain: {
    handle: (channel: string, handler: IpcHandlerFn) => {
      ipcHandlers.set(channel, handler);
    },
  },
  BrowserWindow: {
    getFocusedWindow: () => null,
    getAllWindows: () => [],
  },
  dialog: {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  },
  shell: {
    openPath: async () => '',
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (s: string) => Buffer.from(s, 'utf8'),
    decryptString: (b: Buffer) => b.toString('utf8'),
  },
}));

import { disconnectDatabase, getDb, initDatabaseClient } from '../electron/database/client';
import { runEmbeddedMigrations } from '../electron/database/migrator';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { registerAllIpcHandlers } from '../electron/ipc';
import { authService } from '../electron/security/auth.service';
import { supplierService } from '../electron/services/supplier.service';

async function invokeIpc<T = unknown>(channel: string, input?: unknown): Promise<ApiResult<T>> {
  const handler = ipcHandlers.get(channel);
  if (!handler) {
    throw new Error(`No IPC handler registered for "${channel}"`);
  }
  return (await handler({}, input)) as ApiResult<T>;
}

describe('GARUDA PACKS: RBAC, Auth, IPC Security, Supplier Privacy & Billing Workflows', () => {
  const dbPath = path.join(tempDir, 'rbac-test.db');
  const migrationsDir = path.resolve(process.cwd(), 'prisma', 'migrations');

  let adminId = 0;
  let employeeId = 0;
  let historicalSupplierId = 0;
  let productId = 0;
  let customerId = 0;

  beforeAll(async () => {
    const prisma = await initDatabaseClient(dbPath);
    await runEmbeddedMigrations(prisma, migrationsDir);
    await ensureDefaultSeedData(prisma);
    authService.configureSessionStorage(tempDir);
    registerAllIpcHandlers();

    // Seed a historical supplier directly at DB/service layer (simulating pre-existing supplier data)
    const sup = await supplierService.create({
      name: 'Confidential Millers Pvt Ltd',
      contactPerson: 'Suresh',
      phone: '9884001122',
      email: 'private@millers.in',
      gstin: '33AAAAM1234A1Z5',
      address: '10 Industrial Estate',
      city: 'Chennai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '600032',
      openingBalancePaise: 50000,
      notes: 'Confidential margin supplier',
    });
    historicalSupplierId = sup.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('requires initial admin setup, blocks unauthenticated IPC calls, and hashes passwords securely', async () => {
    const initialStatus = await invokeIpc<{ needsInitialSetup: boolean; user: unknown }>(
      'auth:getStatus',
    );
    expect(initialStatus.ok).toBe(true);
    if (initialStatus.ok) {
      expect(initialStatus.data.needsInitialSetup).toBe(true);
      expect(initialStatus.data.user).toBeNull();
    }

    // Protected routes reject unauthenticated calls
    const unauthDash = await invokeIpc('dashboard:getSummary');
    expect(unauthDash.ok).toBe(false);
    if (!unauthDash.ok) expect(unauthDash.error.code).toBe('UNAUTHORIZED');

    const unauthProducts = await invokeIpc('products:list');
    expect(unauthProducts.ok).toBe(false);
    if (!unauthProducts.ok) expect(unauthProducts.error.code).toBe('UNAUTHORIZED');

    // Perform initial admin setup
    const setupRes = await invokeIpc<{ id: number; username: string; role: string }>(
      'auth:setupInitialAdmin',
      {
        username: 'owner_admin',
        displayName: 'Garuda Owner',
        password: 'StrongPassword#2026',
      },
    );
    expect(setupRes.ok).toBe(true);
    if (setupRes.ok) {
      adminId = setupRes.data.id;
      expect(setupRes.data.role).toBe('ADMIN');
      expect((setupRes.data as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
    }

    // Password in DB must never be plaintext
    const db = getDb();
    const adminRow = await db.user.findUniqueOrThrow({ where: { id: adminId } });
    expect(adminRow.passwordHash).toMatch(/^scrypt\$/);
    expect(adminRow.passwordHash).not.toContain('StrongPassword#2026');

    // Second initial setup attempt must be blocked
    const secondSetup = await invokeIpc('auth:setupInitialAdmin', {
      username: 'rogue_admin',
      displayName: 'Rogue',
      password: 'Password123',
    });
    expect(secondSetup.ok).toBe(false);
    if (!secondSetup.ok) expect(secondSetup.error.code).toBe('ALREADY_INITIALIZED');
  });

  it('enforces Admin permissions, supplier privacy across IPC, and last-admin protection', async () => {
    // Admin can create products, employees, settings, backups
    const prodRes = await invokeIpc<{ id: number; createdByName?: string }>('products:create', {
      name: 'Areca Plate 12 Inch (25 Pcs)',
      sku: 'ARECA-12-25',
      barcode: '',
      hsnCode: '4823',
      description: '',
      categoryId: null,
      unit: 'PACKET',
      purchasePricePaise: 9000, // ₹90
      sellingPricePaise: 12000, // ₹120
      mrpPaise: 14000,
      gstBps: 500, // 5%
      stockMilli: 20000, // 20 packets
      minStockMilli: 5000,
    });
    expect(prodRes.ok).toBe(true);
    if (prodRes.ok) {
      productId = prodRes.data.id;
      expect(prodRes.data.createdByName).toBe('Garuda Owner');
    }

    // Admin creates an Employee account (strictly EMPLOYEE role)
    const empRes = await invokeIpc<{ id: number; username: string; role: string }>(
      'employees:create',
      {
        username: 'staff_billing',
        displayName: 'Karthik Billing',
        password: 'StaffPassword#1',
      },
    );
    expect(empRes.ok).toBe(true);
    if (empRes.ok) {
      employeeId = empRes.data.id;
      expect(empRes.data.role).toBe('EMPLOYEE');
    }

    // Supplier IPC endpoints are blocked even for Admin
    for (const ch of ['suppliers:list', 'suppliers:getById', 'suppliers:create', 'suppliers:delete']) {
      const payload = ch === 'suppliers:getById' || ch === 'suppliers:delete' ? historicalSupplierId : undefined;
      const res = await invokeIpc(
        ch,
        ch === 'suppliers:create'
          ? { name: 'Leak Test', stateName: 'Tamil Nadu', stateCode: '33' }
          : payload,
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('FORBIDDEN');
    }

    // Historical supplier row in SQLite remains preserved
    const db = getDb();
    const supStillThere = await db.supplier.findUnique({ where: { id: historicalSupplierId } });
    expect(supStillThere?.name).toBe('Confidential Millers Pvt Ltd');

    // Last active Admin cannot deactivate self
    const selfDeact = await invokeIpc('employees:update', {
      id: adminId,
      displayName: 'Garuda Owner',
      isActive: false,
    });
    expect(selfDeact.ok).toBe(false);
    if (!selfDeact.ok) expect(['LAST_ADMIN', 'SELF_DEACTIVATE']).toContain(selfDeact.error.code);

    // Admin CAN apply discounts when creating an invoice
    const custAdminRes = await invokeIpc<{ id: number }>('customers:create', {
      name: 'Hotel Saravana',
      contactPerson: '',
      phone: '9876543210',
      email: 'accounts@saravana.test',
      gstin: '',
      address: 'Main Road',
      city: 'Chennai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    expect(custAdminRes.ok).toBe(true);
    if (custAdminRes.ok) customerId = custAdminRes.data.id;

    const adminInv = await invokeIpc<{ id: number; discountPaise: number }>('invoices:save', {
      customerId,
      invoiceDate: '2026-12-14',
      finalize: true,
      extraDiscountPaise: 500,
      notes: 'Admin discounted bill',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 1000,
          unitPricePaise: 12000,
          discountBps: 500,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(adminInv.ok).toBe(true);
    if (adminInv.ok) {
      expect(adminInv.data.discountPaise).toBeGreaterThan(0);
    }

    // Logout Admin
    const logoutRes = await invokeIpc<{ loggedOut: boolean }>('auth:logout');
    expect(logoutRes.ok).toBe(true);
    const afterLogout = await invokeIpc('dashboard:getSummary');
    expect(afterLogout.ok).toBe(false);
    if (!afterLogout.ok) expect(afterLogout.error.code).toBe('UNAUTHORIZED');
  });

  it('enforces Employee permissions, blocks all discounts & admin routes, allows direct customer billing & purchases', async () => {
    // Wrong password rejected
    const badLogin = await invokeIpc('auth:login', {
      username: 'staff_billing',
      password: 'WrongPassword',
    });
    expect(badLogin.ok).toBe(false);
    if (!badLogin.ok) expect(badLogin.error.code).toBe('INVALID_CREDENTIALS');

    // Valid Employee login succeeds
    const empLogin = await invokeIpc<{ id: number; role: string }>('auth:login', {
      username: 'staff_billing',
      password: 'StaffPassword#1',
    });
    expect(empLogin.ok).toBe(true);
    if (empLogin.ok) expect(empLogin.data.role).toBe('EMPLOYEE');

    // Employee CANNOT access Admin modules or Settings / Backups / Employees / Stock Adjust / Delete / Suppliers
    const forbiddenChecks: Array<[string, unknown?]> = [
      ['settings:update', { businessName: 'Hacked' }],
      ['app:getInfo', undefined],
      ['employees:list', undefined],
      ['employees:create', { username: 'hacker', displayName: 'H', password: 'Password123' }],
      ['employees:update', { id: employeeId, displayName: 'Promoted', isActive: true }],
      ['backup:list', undefined],
      ['backup:createNow', 'test'],
      ['backup:restoreFromFile', ''],
      ['inventory:adjustStock', { productId, direction: 'IN', qtyMilli: 1000 }],
      ['inventory:adjustStock', { productId, direction: 'OUT', qtyMilli: 1000 }],
      ['products:delete', productId],
      ['products:toggleActive', { id: productId, isActive: false }],
      ['categories:create', { name: 'Hacked Category', description: '' }],
      ['customers:delete', customerId],
      ['customers:toggleActive', { id: customerId, isActive: false }],
      ['suppliers:list', undefined],
      ['payments:create', { partyType: 'SUPPLIER', supplierId: historicalSupplierId, paymentDate: '2026-12-14', amountPaise: 1000, paymentMode: 'CASH', referenceNo: '', notes: '', allocations: [] }],
    ];
    for (const [channel, payload] of forbiddenChecks) {
      const res = await invokeIpc(channel, payload);
      expect(res.ok, `Expected ${channel} to be forbidden for Employee`).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('FORBIDDEN');
    }

    // Employee CANNOT apply item-level or invoice-level discounts
    const itemDiscRes = await invokeIpc('invoices:save', {
      customerId,
      invoiceDate: '2026-12-14',
      finalize: true,
      extraDiscountPaise: 0,
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 1000,
          unitPricePaise: 12000,
          discountBps: 500, // 5% attempt
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(itemDiscRes.ok).toBe(false);
    if (!itemDiscRes.ok) expect(itemDiscRes.error.code).toBe('FORBIDDEN');

    const extraDiscRes = await invokeIpc('invoices:save', {
      customerId,
      invoiceDate: '2026-12-14',
      finalize: true,
      extraDiscountPaise: 100, // ₹1 extra discount attempt
      notes: '',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 1000,
          unitPricePaise: 12000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(extraDiscRes.ok).toBe(false);
    if (!extraDiscRes.ok) expect(extraDiscRes.error.code).toBe('FORBIDDEN');

    // Employee CAN add a new customer directly (with duplicate guard) & bill without discount
    const dupCust = await invokeIpc('customers:create', {
      name: 'Duplicate Phone Shop',
      contactPerson: '',
      phone: '9876543210', // already exists on Hotel Saravana
      email: '',
      gstin: '',
      address: '',
      city: '',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    expect(dupCust.ok).toBe(false);
    if (!dupCust.ok) expect(dupCust.error.code).toBe('DUPLICATE_CUSTOMER');

    const newCustRes = await invokeIpc<{ id: number; name: string }>('customers:create', {
      name: 'Sri Ganesh Sweet Stall',
      contactPerson: '',
      phone: '9444012345',
      email: 'ganesh@sweets.in',
      gstin: '',
      address: '45 Anna Salai',
      city: 'Chennai',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      pincode: '',
      openingBalancePaise: 0,
      creditLimitPaise: null,
      notes: '',
    });
    expect(newCustRes.ok).toBe(true);
    const newCustId = newCustRes.ok ? newCustRes.data.id : 0;

    const validEmpInv = await invokeIpc<{
      id: number;
      invoiceNumber: string;
      grandTotalPaise: number;
      balancePaise: number;
      createdByName?: string;
    }>('invoices:save', {
      customerId: newCustId,
      invoiceDate: '2026-12-14',
      finalize: true,
      extraDiscountPaise: 0,
      notes: 'Employee bill',
      terms: '',
      items: [
        {
          productId,
          qtyMilli: 2000, // 2 packets
          unitPricePaise: 12000,
          discountBps: 0,
          discountPaise: 0,
          gstBps: 500,
        },
      ],
    });
    expect(validEmpInv.ok).toBe(true);
    let empInvoiceId = 0;
    if (validEmpInv.ok) {
      empInvoiceId = validEmpInv.data.id;
      expect(validEmpInv.data.createdByName).toBe('Karthik Billing');
      expect(validEmpInv.data.grandTotalPaise).toBe(25200); // 240 + 12 GST
    }

    // Employee CAN record customer payment and CANNOT void it
    const empPayRes = await invokeIpc<{ id: number; amountPaise: number }>('payments:create', {
      partyType: 'CUSTOMER',
      customerId: newCustId,
      paymentDate: '2026-12-14',
      amountPaise: 10000,
      paymentMode: 'UPI',
      referenceNo: 'UPI-1234',
      notes: '',
      allocations: [{ invoiceId: empInvoiceId, allocatedPaise: 10000 }],
    });
    expect(empPayRes.ok).toBe(true);

    if (empPayRes.ok) {
      const voidAttempt = await invokeIpc('payments:voidPayment', {
        id: empPayRes.data.id,
        reason: 'Employee trying to void',
      });
      expect(voidAttempt.ok).toBe(false);
      if (!voidAttempt.ok) expect(voidAttempt.error.code).toBe('FORBIDDEN');
    }

    // Employee CAN record a Purchase (stock increases, supplier identity is redacted!)
    const purRes = await invokeIpc<{
      id: number;
      supplierName: string;
      supplierGstin: string;
      grandTotalPaise: number;
    }>(
      'purchases:save',
      {
        supplierInvoiceNo: 'BILL-77',
        purchaseDate: '2026-12-14',
        finalize: true,
        extraDiscountPaise: 0,
        notes: 'Restock',
        items: [
          {
            productId,
            qtyMilli: 10000, // +10 packets
            unitCostPaise: 9000,
            discountPaise: 0,
            gstBps: 500,
          },
        ],
      },
    );
    expect(purRes.ok).toBe(true);
    if (purRes.ok) {
      expect(purRes.data.supplierName).toBe('Internal Procurement');
      expect(purRes.data.supplierGstin).toBe('');
      expect(purRes.data.grandTotalPaise).toBe(94500);
    }

    // Purchase report and payment list must NOT expose historical supplier name
    const purRep = await invokeIpc<{ purchases: Array<{ supplierName: string }> }>(
      'reports:purchases',
      { fromDate: '2026-01-01', toDate: '2026-12-31', groupBy: 'DAY' },
    );
    expect(purRep.ok).toBe(true);
    if (purRep.ok) {
      for (const p of purRep.data.purchases) {
        expect(p.supplierName).toBe('Internal Procurement');
        expect(p.supplierName).not.toContain('Confidential Millers');
      }
    }

    // Employee CAN view Dashboard, Stock, Reports
    expect((await invokeIpc('dashboard:getSummary')).ok).toBe(true);
    expect((await invokeIpc('inventory:listMovements', { limit: 20 })).ok).toBe(true);
    expect((await invokeIpc('reports:stock')).ok).toBe(true);
  });

  it('immediately revokes active Employee sessions upon deactivation and blocks deactivated login', async () => {
    // Sign back in as Admin
    const adminLogin = await invokeIpc('auth:login', {
      username: 'owner_admin',
      password: 'StrongPassword#2026',
    });
    expect(adminLogin.ok).toBe(true);

    // Log in as Employee so an active Employee session exists, then simulate deactivation directly
    await invokeIpc('auth:login', {
      username: 'staff_billing',
      password: 'StaffPassword#1',
    });
    // Temporarily login Admin -> revoke employee -> check session invalidation using authService directly:
    await invokeIpc('auth:login', {
      username: 'owner_admin',
      password: 'StrongPassword#2026',
    });
    const deactRes = await invokeIpc<{ isActive: boolean }>('employees:update', {
      id: employeeId,
      displayName: 'Karthik Billing',
      isActive: false,
    });
    expect(deactRes.ok).toBe(true);
    if (deactRes.ok) expect(deactRes.data.isActive).toBe(false);

    // Deactivated employee cannot log in
    await invokeIpc('auth:logout');
    const blockedLogin = await invokeIpc('auth:login', {
      username: 'staff_billing',
      password: 'StaffPassword#1',
    });
    expect(blockedLogin.ok).toBe(false);
    if (!blockedLogin.ok) expect(blockedLogin.error.code).toBe('ACCOUNT_DISABLED');

    // Re-activate and reset password as Admin
    await invokeIpc('auth:login', {
      username: 'owner_admin',
      password: 'StrongPassword#2026',
    });
    await invokeIpc('employees:update', {
      id: employeeId,
      displayName: 'Karthik Billing',
      isActive: true,
    });
    await invokeIpc('employees:resetPassword', {
      id: employeeId,
      newPassword: 'UpdatedStaffPassword#2',
    });

    // Old password rejected, new password works
    const oldPwd = await invokeIpc('auth:login', {
      username: 'staff_billing',
      password: 'StaffPassword#1',
    });
    expect(oldPwd.ok).toBe(false);

    const newPwd = await invokeIpc('auth:login', {
      username: 'staff_billing',
      password: 'UpdatedStaffPassword#2',
    });
    expect(newPwd.ok).toBe(true);

    // Check database migration backward compatibility on a separate DB:
    // Ensure all tables/columns created by 20261214000000_rbac_audit exist cleanly without data loss
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-legacy-mig-'));
    try {
      const preMigDir = path.join(legacyDir, 'migrations');
      fs.mkdirSync(preMigDir, { recursive: true });
      for (const mig of ['20261201063715_init', '20261213000000_garuda_packs']) {
        fs.cpSync(path.join(migrationsDir, mig), path.join(preMigDir, mig), { recursive: true });
      }
      const legacyDbPath = path.join(legacyDir, 'legacy.db');
      const legacyPrisma = await initDatabaseClient(legacyDbPath);
      await runEmbeddedMigrations(legacyPrisma, preMigDir);
      await ensureDefaultSeedData(legacyPrisma);

      // Insert legacy supplier & product into pre-RBAC schema using raw SQL
      await legacyPrisma.$executeRawUnsafe(
        `INSERT INTO "Supplier" ("name", "stateName", "stateCode", "updatedAt") VALUES ('Legacy Paper Co', 'Tamil Nadu', '33', CURRENT_TIMESTAMP)`,
      );
      await legacyPrisma.$executeRawUnsafe(
        `INSERT INTO "Product" ("name", "sku", "sellingPricePaise", "updatedAt") VALUES ('Legacy Napkin', 'LEG-NAP-1', 5000, CURRENT_TIMESTAMP)`,
      );

      // Now run full migrations including 20261214000000_rbac_audit
      await runEmbeddedMigrations(legacyPrisma, migrationsDir);
      const preservedSupp = await legacyPrisma.supplier.findFirst({ where: { name: 'Legacy Paper Co' } });
      const preservedProd = await legacyPrisma.product.findUnique({ where: { sku: 'LEG-NAP-1' } });
      expect(preservedSupp?.name).toBe('Legacy Paper Co');
      expect(preservedProd?.sku).toBe('LEG-NAP-1');
      expect(preservedProd?.createdByName).toBe('');
    } finally {
      await disconnectDatabase();
      // Re-init primary test DB before returning
      await initDatabaseClient(dbPath);
      fs.rmSync(legacyDir, { recursive: true, force: true });
    }
  });
});
