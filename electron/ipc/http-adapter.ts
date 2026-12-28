import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, dialog, ipcMain, net, shell } from 'electron';
import {
  ApiResult,
  AppInfoDTO,
  AuthStatusDTO,
  AuthUserDTO,
  BackupLogDTO,
  BulkPriceImportPreviewDTO,
  ProductImportPreviewDTO,
} from '../../shared/types/api';
import {
  loadDesktopSessionToken,
  resolveApiBaseUrl,
  saveApiBaseUrl,
  saveDesktopSessionToken,
} from '../utils/api-config';
import { printHtmlWithSystemDialog, saveHtmlAsPdfWithDialog } from '../utils/desktop-pdf';
import { logger } from '../utils/logger';
import { getAppPaths } from '../utils/paths';

let memoryToken: string | null = null;

function buildQuery(params: Record<string, unknown> | undefined): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      search.set(k, String(v));
    }
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  method: string,
): Promise<Response> {
  const maxAttempts = method === 'GET' ? 3 : 1;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await net.fetch(url, init);
      if (
        attempt < maxAttempts &&
        (response.status === 502 || response.status === 503 || response.status === 504)
      ) {
        await new Promise((r) => setTimeout(r, 2000 * attempt));
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError || 'Network error'));
}

async function callServerApi<T>(
  userDataDir: string,
  method: string,
  endpointPath: string,
  options: {
    body?: unknown;
    formData?: FormData;
    idempotencyKey?: string;
    rawResponse?: 'text' | 'buffer';
  } = {},
): Promise<ApiResult<T>> {
  const { apiBaseUrl } = resolveApiBaseUrl(userDataDir);
  if (memoryToken === null) {
    memoryToken = loadDesktopSessionToken(userDataDir);
  }

  const headers: Record<string, string> = {};
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (options.body !== undefined && !options.formData) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const response = await fetchWithRetry(
      `${apiBaseUrl}${endpointPath}`,
      {
        method,
        headers,
        body: options.formData
          ? options.formData
          : options.body !== undefined
            ? JSON.stringify(options.body)
            : undefined,
      },
      method,
    );

    if (options.rawResponse === 'text') {
      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as ApiResult<never> | null;
        return (
          errJson ?? {
            ok: false,
            error: { code: 'INTERNAL_ERROR', message: `Server returned HTTP ${response.status}` },
          }
        );
      }
      const text = await response.text();
      return { ok: true, data: text as unknown as T };
    }

    if (options.rawResponse === 'buffer') {
      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as ApiResult<never> | null;
        return (
          errJson ?? {
            ok: false,
            error: { code: 'INTERNAL_ERROR', message: `Server returned HTTP ${response.status}` },
          }
        );
      }
      const arrBuf = await response.arrayBuffer();
      return { ok: true, data: Buffer.from(arrBuf) as unknown as T };
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        return {
          ok: false,
          error: {
            code: 'NETWORK_ERROR',
            message:
              'GARUDA PACKS server is waking up on Render (takes ~50s on free plan). Please click Retry in a few seconds.',
          },
        };
      }
      return {
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          message: `Unexpected server response (HTTP ${response.status}). Check Server URL.`,
        },
      };
    }

    const parsed = (await response.json()) as ApiResult<T>;
    if (!parsed.ok && parsed.error?.code === 'UNAUTHORIZED' && memoryToken) {
      memoryToken = null;
      saveDesktopSessionToken(userDataDir, null);
    }
    return parsed;
  } catch (error) {
    const errText = error instanceof Error ? error.message : String(error);
    logger.warn('Desktop HTTP API request failed', {
      endpointPath,
      apiBaseUrl,
      error: errText,
    });
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: `Cannot reach GARUDA PACKS server (${errText}). Check internet connection or Server URL.`,
      },
    };
  }
}

function registerRemoteChannel<TInput = unknown, TOutput = unknown>(
  channel: string,
  handler: (input: TInput) => Promise<ApiResult<TOutput>>,
): void {
  ipcMain.handle(channel, async (_event, input: TInput): Promise<ApiResult<TOutput>> => {
    try {
      return await handler(input);
    } catch (error) {
      return {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: error instanceof Error ? error.message : 'Unexpected desktop bridge error.',
        },
      };
    }
  });
}

export function registerHttpAdapterIpcHandlers(userDataDir: string): void {
  const paths = getAppPaths();

  registerRemoteChannel<undefined, AppInfoDTO>('app:getInfo', async () => ({
    ok: true,
    data: {
      appName: app.getName(),
      version: app.getVersion(),
      userDataPath: paths.userData,
      dbPath: 'Cloud PostgreSQL (via HTTPS API)',
      backupsDir: paths.backupsDir,
      isPackaged: app.isPackaged,
    },
  }));

  registerRemoteChannel<undefined, { apiBaseUrl: string; source: 'env' | 'userData' | 'default' }>(
    'app:getApiConfig',
    async () => ({
      ok: true,
      data: resolveApiBaseUrl(userDataDir),
    }),
  );

  registerRemoteChannel<string, { apiBaseUrl: string }>('app:setApiConfig', async (nextUrl) => {
    try {
      const apiBaseUrl = saveApiBaseUrl(userDataDir, nextUrl);
      return { ok: true, data: { apiBaseUrl } };
    } catch (err) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: err instanceof Error ? err.message : 'Invalid Server URL',
        },
      };
    }
  });

  // Auth
  registerRemoteChannel<undefined, AuthStatusDTO>('auth:getStatus', () =>
    callServerApi<AuthStatusDTO>(userDataDir, 'GET', '/api/v1/auth/status'),
  );

  registerRemoteChannel<Record<string, unknown>, AuthUserDTO>('auth:setupInitialAdmin', async (payload) => {
    const res = await callServerApi<{ user: AuthUserDTO; token: string }>(
      userDataDir,
      'POST',
      '/api/v1/auth/setup-admin',
      { body: { ...(payload ?? {}), clientType: 'DESKTOP' } },
    );
    if (!res.ok) return res;
    memoryToken = res.data.token;
    saveDesktopSessionToken(userDataDir, res.data.token);
    return { ok: true, data: res.data.user };
  });

  registerRemoteChannel<Record<string, unknown>, AuthUserDTO>('auth:login', async (payload) => {
    const res = await callServerApi<{ user: AuthUserDTO; token: string }>(
      userDataDir,
      'POST',
      '/api/v1/auth/login',
      { body: { ...(payload ?? {}), clientType: 'DESKTOP' } },
    );
    if (!res.ok) return res;
    memoryToken = res.data.token;
    saveDesktopSessionToken(userDataDir, res.data.token);
    return { ok: true, data: res.data.user };
  });

  registerRemoteChannel<undefined, { loggedOut: boolean }>('auth:logout', async () => {
    const res = await callServerApi<{ loggedOut: boolean }>(
      userDataDir,
      'POST',
      '/api/v1/auth/logout',
    );
    memoryToken = null;
    saveDesktopSessionToken(userDataDir, null);
    return res.ok ? res : { ok: true, data: { loggedOut: true } };
  });

  // Employees
  registerRemoteChannel('employees:list', () =>
    callServerApi(userDataDir, 'GET', '/api/v1/employees'),
  );
  registerRemoteChannel('employees:create', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/employees', { body: payload }),
  );
  registerRemoteChannel<{ id: number } & Record<string, unknown>>('employees:update', (payload) =>
    callServerApi(userDataDir, 'PATCH', `/api/v1/employees/${payload.id}`, { body: payload }),
  );
  registerRemoteChannel<{ id: number } & Record<string, unknown>>(
    'employees:resetPassword',
    (payload) =>
      callServerApi(userDataDir, 'POST', `/api/v1/employees/${payload.id}/reset-password`, {
        body: payload,
      }),
  );

  // Settings
  registerRemoteChannel('settings:get', () =>
    callServerApi(userDataDir, 'GET', '/api/v1/settings'),
  );
  registerRemoteChannel('settings:update', (payload) =>
    callServerApi(userDataDir, 'PATCH', '/api/v1/settings', { body: payload }),
  );

  // Categories
  registerRemoteChannel('categories:list', () =>
    callServerApi(userDataDir, 'GET', '/api/v1/categories'),
  );
  registerRemoteChannel('categories:create', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/categories', { body: payload }),
  );
  registerRemoteChannel<{ id: number } & Record<string, unknown>>('categories:update', (payload) =>
    callServerApi(userDataDir, 'PATCH', `/api/v1/categories/${payload.id}`, { body: payload }),
  );
  registerRemoteChannel<number>('categories:delete', (id) =>
    callServerApi(userDataDir, 'DELETE', `/api/v1/categories/${id}`),
  );

  // Products
  registerRemoteChannel<Record<string, unknown> | undefined>('products:list', (filter) =>
    callServerApi(userDataDir, 'GET', `/api/v1/products${buildQuery(filter)}`),
  );
  registerRemoteChannel<number>('products:getById', (id) =>
    callServerApi(userDataDir, 'GET', `/api/v1/products/${id}`),
  );
  registerRemoteChannel('products:create', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/products', {
      body: payload,
      idempotencyKey: crypto.randomUUID(),
    }),
  );
  registerRemoteChannel<{ id: number } & Record<string, unknown>>('products:update', (payload) =>
    callServerApi(userDataDir, 'PATCH', `/api/v1/products/${payload.id}`, { body: payload }),
  );
  registerRemoteChannel<{ id: number; isActive: boolean }>(
    'products:toggleActive',
    ({ id, isActive }) =>
      callServerApi(userDataDir, 'PATCH', `/api/v1/products/${id}/active`, {
        body: { isActive },
      }),
  );
  registerRemoteChannel<number>('products:delete', (id) =>
    callServerApi(userDataDir, 'DELETE', `/api/v1/products/${id}`),
  );
  registerRemoteChannel('products:applyRupeePriceChange', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/products/price-change-rupee', { body: payload }),
  );
  registerRemoteChannel('products:applyBulkImport', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/products/bulk-price/apply', { body: payload }),
  );
  registerRemoteChannel('products:applyProductImport', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/products/import/apply', { body: payload }),
  );

  registerRemoteChannel<string | undefined, BulkPriceImportPreviewDTO>(
    'products:previewBulkImport',
    async (explicitFilePath) => {
      let targetPath = explicitFilePath?.trim();
      if (!targetPath) {
        const picked = await dialog.showOpenDialog({
          title: 'Import Retail & Wholesale Price List',
          filters: [
            { name: 'Spreadsheets (CSV / Excel)', extensions: ['csv', 'xlsx'] },
            { name: 'CSV Files', extensions: ['csv'] },
            { name: 'Excel Workbooks', extensions: ['xlsx'] },
          ],
          properties: ['openFile'],
        });
        if (picked.canceled || picked.filePaths.length === 0) {
          return {
            ok: true,
            data: {
              filePath: null,
              fileName: '',
              totalRows: 0,
              matched: [],
              unmatched: [],
              invalid: [],
            },
          };
        }
        targetPath = picked.filePaths[0];
      }

      if (!fs.existsSync(targetPath)) {
        return {
          ok: false,
          error: { code: 'NOT_FOUND', message: 'Selected price list file was not found.' },
        };
      }
      const buf = fs.readFileSync(targetPath);
      const fd = new FormData();
      fd.append('file', new Blob([buf]), path.basename(targetPath));
      return callServerApi<BulkPriceImportPreviewDTO>(
        userDataDir,
        'POST',
        '/api/v1/products/bulk-price/preview',
        { formData: fd },
      );
    },
  );

  registerRemoteChannel<string | undefined, ProductImportPreviewDTO>(
    'products:previewProductImport',
    async (explicitFilePath) => {
      let targetPath = explicitFilePath?.trim();
      if (!targetPath) {
        const picked = await dialog.showOpenDialog({
          title: 'Import Products / Price List (CSV or Excel)',
          filters: [
            { name: 'Spreadsheets (CSV / Excel)', extensions: ['xlsx', 'csv'] },
            { name: 'Excel Workbooks', extensions: ['xlsx'] },
            { name: 'CSV Files', extensions: ['csv'] },
          ],
          properties: ['openFile'],
        });
        if (picked.canceled || picked.filePaths.length === 0) {
          return {
            ok: true,
            data: {
              filePath: null,
              fileName: '',
              mode: 'STANDARD',
              totalRows: 0,
              missingCategories: [],
              standardRows: [],
              priceListRows: [],
              heldBackRows: [],
              alreadyExistsRows: [],
              categoryMappings: [],
              invalidRows: [],
            },
          };
        }
        targetPath = picked.filePaths[0];
      }

      if (!fs.existsSync(targetPath)) {
        return {
          ok: false,
          error: { code: 'NOT_FOUND', message: 'Selected import file was not found.' },
        };
      }
      const buf = fs.readFileSync(targetPath);
      const fd = new FormData();
      fd.append('file', new Blob([buf]), path.basename(targetPath));
      return callServerApi<ProductImportPreviewDTO>(
        userDataDir,
        'POST',
        '/api/v1/products/import/preview',
        { formData: fd },
      );
    },
  );

  registerRemoteChannel<'csv' | 'xlsx' | undefined, { filePath: string | null }>(
    'products:downloadImportTemplate',
    async (format = 'csv') => {
      const ext = format === 'xlsx' ? 'xlsx' : 'csv';
      const save = await dialog.showSaveDialog({
        title: 'Save Product Import Template',
        defaultPath: `garuda-packs-product-import-template.${ext}`,
        filters:
          ext === 'xlsx'
            ? [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
            : [{ name: 'CSV Spreadsheet (UTF-8)', extensions: ['csv'] }],
      });
      if (save.canceled || !save.filePath) return { ok: true, data: { filePath: null } };

      const res = await callServerApi<Buffer>(
        userDataDir,
        'GET',
        `/api/v1/products/import/template?format=${ext}`,
        { rawResponse: 'buffer' },
      );
      if (!res.ok) return res;
      fs.writeFileSync(save.filePath, res.data);
      return { ok: true, data: { filePath: save.filePath } };
    },
  );

  registerRemoteChannel<unknown, { filePath: string | null }>(
    'products:exportHeldBackCsv',
    async (payload) => {
      const save = await dialog.showSaveDialog({
        title: 'Download Held-Back (CHECK) Rows CSV',
        defaultPath: 'garuda-packs-held-back-rows.csv',
        filters: [{ name: 'CSV Spreadsheet (UTF-8)', extensions: ['csv'] }],
      });
      if (save.canceled || !save.filePath) return { ok: true, data: { filePath: null } };

      const res = await callServerApi<string>(
        userDataDir,
        'POST',
        '/api/v1/products/import/held-back-csv',
        { body: payload, rawResponse: 'text' },
      );
      if (!res.ok) return res;
      fs.writeFileSync(save.filePath, res.data, 'utf8');
      return { ok: true, data: { filePath: save.filePath } };
    },
  );

  // Inventory
  registerRemoteChannel('inventory:adjustStock', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/inventory/adjust', {
      body: payload,
      idempotencyKey: crypto.randomUUID(),
    }),
  );
  registerRemoteChannel<Record<string, unknown> | undefined>('inventory:listMovements', (filter) =>
    callServerApi(userDataDir, 'GET', `/api/v1/inventory/movements${buildQuery(filter)}`),
  );

  // Customers
  registerRemoteChannel<string | Record<string, unknown> | undefined>(
    'customers:list',
    (filter) => {
      const normalized = typeof filter === 'string' ? { search: filter } : filter;
      return callServerApi(userDataDir, 'GET', `/api/v1/customers${buildQuery(normalized)}`);
    },
  );
  registerRemoteChannel<number>('customers:getById', (id) =>
    callServerApi(userDataDir, 'GET', `/api/v1/customers/${id}`),
  );
  registerRemoteChannel('customers:create', (payload) =>
    callServerApi(userDataDir, 'POST', '/api/v1/customers', {
      body: payload,
      idempotencyKey: crypto.randomUUID(),
    }),
  );
  registerRemoteChannel<{ id: number } & Record<string, unknown>>('customers:update', (payload) =>
    callServerApi(userDataDir, 'PATCH', `/api/v1/customers/${payload.id}`, { body: payload }),
  );
  registerRemoteChannel<{ id: number; isActive: boolean }>(
    'customers:toggleActive',
    ({ id, isActive }) =>
      callServerApi(userDataDir, 'PATCH', `/api/v1/customers/${id}/active`, {
        body: { isActive },
      }),
  );
  registerRemoteChannel<number>('customers:delete', (id) =>
    callServerApi(userDataDir, 'DELETE', `/api/v1/customers/${id}`),
  );
  registerRemoteChannel('customers:ensureWalkInRetail', () =>
    callServerApi(userDataDir, 'POST', '/api/v1/customers/walk-in'),
  );

  // Invoices
  registerRemoteChannel<Record<string, unknown> | undefined>('invoices:list', (filter) =>
    callServerApi(userDataDir, 'GET', `/api/v1/invoices${buildQuery(filter)}`),
  );
  registerRemoteChannel<number>('invoices:getById', (id) =>
    callServerApi(userDataDir, 'GET', `/api/v1/invoices/${id}`),
  );
  registerRemoteChannel<Record<string, unknown>>('invoices:save', (payload) => {
    const idemp =
      typeof payload?.idempotencyKey === 'string'
        ? payload.idempotencyKey
        : crypto.randomUUID();
    return callServerApi(userDataDir, 'POST', '/api/v1/invoices', {
      body: payload,
      idempotencyKey: idemp,
    });
  });
  registerRemoteChannel<{ id: number; reason: string }>('invoices:cancel', ({ id, reason }) =>
    callServerApi(userDataDir, 'POST', `/api/v1/invoices/${id}/cancel`, { body: { id, reason } }),
  );
  registerRemoteChannel<number>('invoices:deleteDraft', (id) =>
    callServerApi(userDataDir, 'DELETE', `/api/v1/invoices/${id}/draft`),
  );
  registerRemoteChannel<number, { filePath: string | null }>('invoices:exportPdf', async (id) => {
    const res = await callServerApi<{
      invoiceNumber: string;
      defaultFileName: string;
      html: string;
    }>(userDataDir, 'GET', `/api/v1/invoices/${id}/html`);
    if (!res.ok) return res;
    const saved = await saveHtmlAsPdfWithDialog({
      defaultFileName: res.data.defaultFileName,
      title: `Save Invoice ${res.data.invoiceNumber}`,
      html: res.data.html,
    });
    return { ok: true, data: saved };
  });
  registerRemoteChannel<number, { printed: boolean }>('invoices:print', async (id) => {
    const res = await callServerApi<{ html: string }>(
      userDataDir,
      'GET',
      `/api/v1/invoices/${id}/html`,
    );
    if (!res.ok) return res;
    const printed = await printHtmlWithSystemDialog(res.data.html);
    return { ok: true, data: printed };
  });

  // Purchases
  registerRemoteChannel<Record<string, unknown> | undefined>('purchases:list', (filter) =>
    callServerApi(userDataDir, 'GET', `/api/v1/purchases${buildQuery(filter)}`),
  );
  registerRemoteChannel<number>('purchases:getById', (id) =>
    callServerApi(userDataDir, 'GET', `/api/v1/purchases/${id}`),
  );
  registerRemoteChannel<Record<string, unknown>>('purchases:save', (payload) => {
    const idemp =
      typeof payload?.idempotencyKey === 'string'
        ? payload.idempotencyKey
        : crypto.randomUUID();
    return callServerApi(userDataDir, 'POST', '/api/v1/purchases', {
      body: payload,
      idempotencyKey: idemp,
    });
  });
  registerRemoteChannel<{ id: number; reason: string }>('purchases:cancel', ({ id, reason }) =>
    callServerApi(userDataDir, 'POST', `/api/v1/purchases/${id}/cancel`, { body: { id, reason } }),
  );
  registerRemoteChannel<number>('purchases:deleteDraft', (id) =>
    callServerApi(userDataDir, 'DELETE', `/api/v1/purchases/${id}/draft`),
  );

  // Payments
  registerRemoteChannel<Record<string, unknown> | undefined>('payments:list', (filter) =>
    callServerApi(userDataDir, 'GET', `/api/v1/payments${buildQuery(filter)}`),
  );
  registerRemoteChannel<Record<string, unknown>>('payments:create', (payload) => {
    const idemp =
      typeof payload?.idempotencyKey === 'string'
        ? payload.idempotencyKey
        : crypto.randomUUID();
    return callServerApi(userDataDir, 'POST', '/api/v1/payments', {
      body: payload,
      idempotencyKey: idemp,
    });
  });
  registerRemoteChannel<{ id: number; reason: string }>('payments:voidPayment', ({ id, reason }) =>
    callServerApi(userDataDir, 'POST', `/api/v1/payments/${id}/void`, { body: { id, reason } }),
  );

  // Dashboard & Reports
  registerRemoteChannel('dashboard:getSummary', () =>
    callServerApi(userDataDir, 'GET', '/api/v1/dashboard/summary'),
  );
  registerRemoteChannel<Record<string, unknown>>('reports:sales', (range) =>
    callServerApi(userDataDir, 'GET', `/api/v1/reports/sales${buildQuery(range)}`),
  );
  registerRemoteChannel<Record<string, unknown>>('reports:purchases', (range) =>
    callServerApi(userDataDir, 'GET', `/api/v1/reports/purchases${buildQuery(range)}`),
  );
  registerRemoteChannel('reports:stock', () =>
    callServerApi(userDataDir, 'GET', '/api/v1/reports/stock'),
  );
  registerRemoteChannel<Record<string, unknown>>('reports:gst', (range) =>
    callServerApi(userDataDir, 'GET', `/api/v1/reports/gst${buildQuery(range)}`),
  );
  registerRemoteChannel<{ month?: string } | undefined>('reports:profitLoss', (filter) =>
    callServerApi(userDataDir, 'GET', `/api/v1/reports/profit-loss${buildQuery(filter)}`),
  );
  registerRemoteChannel<{ defaultFileName: string; headers: string[]; rows: unknown[][] }, { filePath: string | null }>(
    'reports:exportCsv',
    async (payload) => {
      const save = await dialog.showSaveDialog({
        title: 'Export Spreadsheet (CSV)',
        defaultPath: payload.defaultFileName,
        filters: [{ name: 'CSV Spreadsheet', extensions: ['csv'] }],
      });
      if (save.canceled || !save.filePath) return { ok: true, data: { filePath: null } };

      const res = await callServerApi<string>(userDataDir, 'POST', '/api/v1/reports/export-csv', {
        body: payload,
        rawResponse: 'text',
      });
      if (!res.ok) return res;
      fs.writeFileSync(save.filePath, res.data, 'utf8');
      return { ok: true, data: { filePath: save.filePath } };
    },
  );
  registerRemoteChannel<{ defaultFileName: string; title: string; html: string }, { filePath: string | null }>(
    'reports:exportPdf',
    async (payload) => ({
      ok: true,
      data: await saveHtmlAsPdfWithDialog(payload),
    }),
  );

  // Cloud JSON Snapshot Backups
  registerRemoteChannel('backup:list', () =>
    callServerApi(userDataDir, 'GET', '/api/v1/backups'),
  );
  registerRemoteChannel<string | undefined, BackupLogDTO>('backup:createNow', async (notes) => {
    const res = await callServerApi<{ backup: BackupLogDTO; jsonText: string }>(
      userDataDir,
      'POST',
      '/api/v1/backups/snapshot',
      { body: { notes } },
    );
    if (!res.ok) return res;
    fs.mkdirSync(paths.backupsDir, { recursive: true });
    const localFile = path.join(paths.backupsDir, res.data.backup.fileName);
    fs.writeFileSync(localFile, res.data.jsonText, 'utf8');
    return {
      ok: true,
      data: { ...res.data.backup, filePath: localFile, existsOnDisk: true },
    };
  });
  registerRemoteChannel<undefined, { filePath: string | null }>('backup:exportToPath', async () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const tag = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const save = await dialog.showSaveDialog({
      title: 'Export Cloud JSON Backup Snapshot',
      defaultPath: `garuda-packs-backup-${tag}.json`,
      filters: [{ name: 'GARUDA PACKS JSON Backup', extensions: ['json'] }],
    });
    if (save.canceled || !save.filePath) return { ok: true, data: { filePath: null } };

    const res = await callServerApi<{ jsonText: string }>(
      userDataDir,
      'POST',
      '/api/v1/backups/snapshot',
      { body: { notes: 'Exported from Windows desktop app' } },
    );
    if (!res.ok) return res;
    fs.writeFileSync(save.filePath, res.data.jsonText, 'utf8');
    return { ok: true, data: { filePath: save.filePath } };
  });
  registerRemoteChannel<string | undefined, { restoredFrom: string; preRestoreBackup: string }>(
    'backup:restoreFromFile',
    async (explicitPath) => {
      let targetPath = explicitPath?.trim();
      if (!targetPath) {
        const pick = await dialog.showOpenDialog({
          title: 'Select JSON Backup Snapshot (.json) to Restore',
          defaultPath: paths.backupsDir,
          properties: ['openFile'],
          filters: [{ name: 'GARUDA PACKS JSON Backup', extensions: ['json'] }],
        });
        if (pick.canceled || pick.filePaths.length === 0) {
          return {
            ok: false,
            error: { code: 'CANCELLED', message: 'Database restore was cancelled.' },
          };
        }
        targetPath = pick.filePaths[0];
      }
      if (!fs.existsSync(targetPath)) {
        return {
          ok: false,
          error: { code: 'NOT_FOUND', message: 'Selected backup file does not exist.' },
        };
      }
      const jsonText = fs.readFileSync(targetPath, 'utf8');
      return callServerApi<{ restoredFrom: string; preRestoreBackup: string }>(
        userDataDir,
        'POST',
        '/api/v1/backups/restore',
        { body: { jsonText, sourceLabel: path.basename(targetPath) } },
      );
    },
  );
  registerRemoteChannel<undefined, { opened: boolean }>('backup:openBackupsFolder', async () => {
    fs.mkdirSync(paths.backupsDir, { recursive: true });
    const err = await shell.openPath(paths.backupsDir);
    if (err) return { ok: false, error: { code: 'OPEN_FAILED', message: err } };
    return { ok: true, data: { opened: true } };
  });

  // Suppliers blocked across all roles
  const supplierBlocked = async (): Promise<ApiResult<never>> => ({
    ok: false,
    error: { code: 'FORBIDDEN', message: 'Supplier information is private and disabled.' },
  });
  for (const ch of [
    'suppliers:list',
    'suppliers:getById',
    'suppliers:create',
    'suppliers:update',
    'suppliers:toggleActive',
    'suppliers:delete',
  ]) {
    registerRemoteChannel(ch, supplierBlocked);
  }
}
