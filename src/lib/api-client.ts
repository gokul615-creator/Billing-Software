import {
  ApiResult,
  AuthStatusDTO,
  AuthUserDTO,
  BackupLogDTO,
  BulkPriceImportPreviewDTO,
  BulkPriceUpdateResultDTO,
  BusinessSettingsDTO,
  CategoryDTO,
  CustomerDTO,
  DashboardSummaryDTO,
  ElectronApi,
  EmployeeDTO,
  GstReportDTO,
  PaymentDTO,
  ProductDTO,
  ProductImportApplyResultDTO,
  ProductImportPreviewDTO,
  ProfitLossReportDTO,
  PurchaseDTO,
  PurchaseReportDTO,
  SalesInvoiceDTO,
  SalesReportDTO,
  StockMovementDTO,
  StockReportDTO,
} from '@shared/types/api';

type NetworkListener = (offline: boolean, message: string | null) => void;

const networkListeners = new Set<NetworkListener>();
let currentOffline = false;
let currentOfflineMsg: string | null = null;

function notifyNetwork(offline: boolean, message: string | null): void {
  if (currentOffline === offline && currentOfflineMsg === message) return;
  currentOffline = offline;
  currentOfflineMsg = message;
  for (const listener of networkListeners) {
    listener(offline, message);
  }
}

export function subscribeNetworkStatus(listener: NetworkListener): () => void {
  networkListeners.add(listener);
  listener(currentOffline, currentOfflineMsg);
  return () => {
    networkListeners.delete(listener);
  };
}

export function isDesktopBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.api?.auth);
}

export function isBrowserWebRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (isDesktopBridgeAvailable()) return false;
  const proto = window.location?.protocol ?? '';
  return proto === 'http:' || proto === 'https:' || proto === 'capacitor:';
}

export interface TokenStore {
  getToken: () => Promise<string | null> | string | null;
  setToken: (token: string | null) => Promise<void> | void;
}

const WEB_SESSION_STORAGE_KEY = 'garuda_pwa_session_token';
let inMemoryWebToken: string | null = null;
let webTokenStore: TokenStore = {
  getToken: () => {
    if (inMemoryWebToken) return inMemoryWebToken;
    try {
      if (typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
        const stored = window.sessionStorage?.getItem(WEB_SESSION_STORAGE_KEY) || null;
        inMemoryWebToken = stored;
        return stored;
      }
    } catch {
      // Ignore private browsing sessionStorage restrictions
    }
    return null;
  },
  setToken: (token) => {
    inMemoryWebToken = token;
    try {
      if (typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
        if (token) {
          window.sessionStorage?.setItem(WEB_SESSION_STORAGE_KEY, token);
        } else {
          window.sessionStorage?.removeItem(WEB_SESSION_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
  },
};

export function configureWebTokenStore(store: TokenStore): void {
  webTokenStore = store;
}

const envApiUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
  ?.VITE_API_BASE_URL;

function resolveDefaultWebApiUrl(): string {
  if (envApiUrl && envApiUrl.trim()) {
    return envApiUrl.trim();
  }
  if (
    typeof window !== 'undefined' &&
    (window.location?.protocol === 'http:' || window.location?.protocol === 'https:') &&
    window.location.port !== '5173'
  ) {
    return window.location.origin;
  }
  return 'https://garuda-packs-api.onrender.com';
}

const compileTimeApiUrl = resolveDefaultWebApiUrl();

let configuredWebApiBaseUrl = compileTimeApiUrl.replace(/\/+$/, '');

export function setWebApiBaseUrl(url: string): void {
  configuredWebApiBaseUrl = url.trim().replace(/\/+$/, '');
}

export function getWebApiBaseUrl(): string {
  return configuredWebApiBaseUrl;
}

function getClientTypeHeader(): 'MOBILE_PWA' | 'MOBILE_APK' | 'DESKTOP' {
  if (typeof window === 'undefined') return 'DESKTOP';
  if (window.location?.protocol === 'capacitor:') return 'MOBILE_APK';
  if (!isDesktopBridgeAvailable()) return 'MOBILE_PWA';
  return 'DESKTOP';
}

function trackNetworkResult<T>(res: ApiResult<T>): ApiResult<T> {
  if (!res.ok && res.error?.code === 'NETWORK_ERROR') {
    notifyNetwork(true, res.error.message);
  } else {
    notifyNetwork(false, null);
  }
  return res;
}

async function wrapDesktop<T>(promise: Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  try {
    const res = await promise;
    return trackNetworkResult(res);
  } catch (err) {
    const fallback: ApiResult<never> = {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Unable to reach desktop API bridge.',
      },
    };
    return trackNetworkResult(fallback);
  }
}

function makeQuery(params?: unknown): string {
  if (!params || typeof params !== 'object') return '';
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
    if (v !== undefined && v !== null && v !== '') {
      search.set(k, String(v));
    }
  }
  const s = search.toString();
  return s ? `?${s}` : '';
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function webFetch<T>(
  method: string,
  endpointPath: string,
  options: {
    body?: unknown;
    formData?: FormData;
    idempotent?: boolean;
    rawText?: boolean;
  } = {},
): Promise<ApiResult<T>> {
  const token = await webTokenStore.getToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (options.idempotent) {
    headers['Idempotency-Key'] = generateIdempotencyKey();
  }
  if (options.body !== undefined && !options.formData) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const res = await fetch(`${configuredWebApiBaseUrl}${endpointPath}`, {
      method,
      headers,
      body: options.formData
        ? options.formData
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
    });

    if (options.rawText) {
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as ApiResult<never> | null;
        return trackNetworkResult(
          errJson ?? {
            ok: false,
            error: { code: 'INTERNAL_ERROR', message: `Server returned HTTP ${res.status}` },
          },
        );
      }
      const txt = await res.text();
      return trackNetworkResult({ ok: true, data: txt as unknown as T });
    }

    const parsed = (await res.json()) as ApiResult<T>;
    if (!parsed.ok && parsed.error?.code === 'UNAUTHORIZED') {
      await webTokenStore.setToken(null);
    }
    return trackNetworkResult(parsed);
  } catch {
    return trackNetworkResult({
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: 'Cannot reach GARUDA PACKS server. Check your internet connection.',
      },
    });
  }
}

function triggerBrowserDownload(content: string | Blob, fileName: string, mimeType: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const apiClient: ElectronApi = {
  app: {
    getInfo: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.app.getInfo())
        : Promise.resolve({
            ok: true,
            data: {
              appName: 'GARUDA PACKS',
              version: '1.0.0',
              userDataPath: 'web',
              dbPath: 'Cloud PostgreSQL (via HTTPS API)',
              backupsDir: 'cloud',
              isPackaged: true,
            },
          }),
    getApiConfig: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.app.getApiConfig())
        : Promise.resolve({
            ok: true,
            data: { apiBaseUrl: configuredWebApiBaseUrl, source: 'default' as const },
          }),
    setApiConfig: (url: string) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.app.setApiConfig(url))
        : (setWebApiBaseUrl(url),
          Promise.resolve({ ok: true, data: { apiBaseUrl: configuredWebApiBaseUrl } })),
  },

  auth: {
    getStatus: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.auth.getStatus())
        : webFetch<AuthStatusDTO>('GET', '/api/v1/auth/status'),
    setupInitialAdmin: async (payload) => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.auth.setupInitialAdmin(payload));
      }
      const res = await webFetch<{ user: AuthUserDTO; token: string }>(
        'POST',
        '/api/v1/auth/setup-admin',
        { body: { ...(payload as Record<string, unknown>), clientType: getClientTypeHeader() } },
      );
      if (!res.ok) return res;
      await webTokenStore.setToken(res.data.token);
      return { ok: true, data: res.data.user };
    },
    login: async (payload) => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.auth.login(payload));
      }
      const res = await webFetch<{ user: AuthUserDTO; token: string }>('POST', '/api/v1/auth/login', {
        body: { ...(payload as Record<string, unknown>), clientType: getClientTypeHeader() },
      });
      if (!res.ok) return res;
      await webTokenStore.setToken(res.data.token);
      return { ok: true, data: res.data.user };
    },
    logout: async () => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.auth.logout());
      }
      const res = await webFetch<{ loggedOut: boolean }>('POST', '/api/v1/auth/logout');
      await webTokenStore.setToken(null);
      return res.ok ? res : { ok: true, data: { loggedOut: true } };
    },
  },

  employees: {
    list: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.employees.list())
        : webFetch<EmployeeDTO[]>('GET', '/api/v1/employees'),
    create: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.employees.create(payload))
        : webFetch<EmployeeDTO>('POST', '/api/v1/employees', { body: payload }),
    update: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.employees.update(payload))
        : webFetch<EmployeeDTO>(
            'PATCH',
            `/api/v1/employees/${(payload as { id: number }).id}`,
            { body: payload },
          ),
    resetPassword: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.employees.resetPassword(payload))
        : webFetch<{ reset: boolean }>(
            'POST',
            `/api/v1/employees/${(payload as { id: number }).id}/reset-password`,
            { body: payload },
          ),
  },

  settings: {
    get: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.settings.get())
        : webFetch<BusinessSettingsDTO>('GET', '/api/v1/settings'),
    update: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.settings.update(payload))
        : webFetch<BusinessSettingsDTO>('PATCH', '/api/v1/settings', { body: payload }),
  },

  categories: {
    list: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.categories.list())
        : webFetch<CategoryDTO[]>('GET', '/api/v1/categories'),
    create: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.categories.create(payload))
        : webFetch<CategoryDTO>('POST', '/api/v1/categories', { body: payload }),
    update: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.categories.update(payload))
        : webFetch<CategoryDTO>(
            'PATCH',
            `/api/v1/categories/${(payload as { id: number }).id}`,
            { body: payload },
          ),
    delete: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.categories.delete(id))
        : webFetch<{ deleted: boolean }>('DELETE', `/api/v1/categories/${id}`),
  },

  products: {
    list: (filter) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.list(filter))
        : webFetch<ProductDTO[]>('GET', `/api/v1/products${makeQuery(filter)}`),
    getById: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.getById(id))
        : webFetch<ProductDTO>('GET', `/api/v1/products/${id}`),
    create: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.create(payload))
        : webFetch<ProductDTO>('POST', '/api/v1/products', { body: payload, idempotent: true }),
    update: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.update(payload))
        : webFetch<ProductDTO>(
            'PATCH',
            `/api/v1/products/${(payload as { id: number }).id}`,
            { body: payload },
          ),
    toggleActive: (id, isActive) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.toggleActive(id, isActive))
        : webFetch<ProductDTO>('PATCH', `/api/v1/products/${id}/active`, { body: { isActive } }),
    delete: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.delete(id))
        : webFetch<{ deleted: boolean }>('DELETE', `/api/v1/products/${id}`),
    previewBulkImport: (filePath) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.previewBulkImport(filePath))
        : Promise.resolve({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Imports are only available on desktop.' },
          }),
    applyBulkImport: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.applyBulkImport(payload))
        : webFetch<BulkPriceUpdateResultDTO>('POST', '/api/v1/products/bulk-price/apply', {
            body: payload,
          }),
    applyRupeePriceChange: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.applyRupeePriceChange(payload))
        : webFetch<BulkPriceUpdateResultDTO>('POST', '/api/v1/products/price-change-rupee', {
            body: payload,
          }),
    downloadImportTemplate: (format) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.downloadImportTemplate(format))
        : Promise.resolve({ ok: true, data: { filePath: null } }),
    previewProductImport: (filePath) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.previewProductImport(filePath))
        : Promise.resolve({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Imports are only available on desktop.' },
          }),
    applyProductImport: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.applyProductImport(payload))
        : webFetch<ProductImportApplyResultDTO>('POST', '/api/v1/products/import/apply', {
            body: payload,
          }),
    exportHeldBackCsv: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.products.exportHeldBackCsv(payload))
        : webFetch<string>('POST', '/api/v1/products/import/held-back-csv', {
            body: payload,
            rawText: true,
          }).then((res) => {
            if (!res.ok) return res;
            triggerBrowserDownload(res.data, 'garuda-packs-held-back-rows.csv', 'text/csv;charset=utf-8');
            return { ok: true, data: { filePath: 'garuda-packs-held-back-rows.csv' } };
          }),
  },

  inventory: {
    adjustStock: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.inventory.adjustStock(payload))
        : webFetch<ProductDTO>('POST', '/api/v1/inventory/adjust', {
            body: payload,
            idempotent: true,
          }),
    listMovements: (filter) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.inventory.listMovements(filter))
        : webFetch<StockMovementDTO[]>('GET', `/api/v1/inventory/movements${makeQuery(filter)}`),
  },

  customers: {
    list: (filter) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.customers.list(filter))
        : webFetch<CustomerDTO[]>(
            'GET',
            `/api/v1/customers${makeQuery(typeof filter === 'string' ? { search: filter } : filter)}`,
          ),
    getById: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.customers.getById(id))
        : webFetch<CustomerDTO>('GET', `/api/v1/customers/${id}`),
    create: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.customers.create(payload))
        : webFetch<CustomerDTO>('POST', '/api/v1/customers', { body: payload, idempotent: true }),
    update: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.customers.update(payload))
        : webFetch<CustomerDTO>(
            'PATCH',
            `/api/v1/customers/${(payload as { id: number }).id}`,
            { body: payload },
          ),
    toggleActive: (id, isActive) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.customers.toggleActive(id, isActive))
        : webFetch<CustomerDTO>('PATCH', `/api/v1/customers/${id}/active`, { body: { isActive } }),
    delete: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.customers.delete(id))
        : webFetch<{ deleted: boolean }>('DELETE', `/api/v1/customers/${id}`),
    ensureWalkInRetail: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.customers.ensureWalkInRetail())
        : webFetch<CustomerDTO>('POST', '/api/v1/customers/walk-in'),
  },

  invoices: {
    list: (filter) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.invoices.list(filter))
        : webFetch<SalesInvoiceDTO[]>('GET', `/api/v1/invoices${makeQuery(filter)}`),
    getById: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.invoices.getById(id))
        : webFetch<SalesInvoiceDTO>('GET', `/api/v1/invoices/${id}`),
    save: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.invoices.save(payload))
        : webFetch<SalesInvoiceDTO>('POST', '/api/v1/invoices', { body: payload, idempotent: true }),
    cancel: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.invoices.cancel(payload))
        : webFetch<SalesInvoiceDTO>(
            'POST',
            `/api/v1/invoices/${(payload as { id: number }).id}/cancel`,
            { body: payload },
          ),
    deleteDraft: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.invoices.deleteDraft(id))
        : webFetch<{ deleted: boolean }>('DELETE', `/api/v1/invoices/${id}/draft`),
    exportPdf: async (id) => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.invoices.exportPdf(id));
      }
      const res = await webFetch<{ defaultFileName: string; html: string }>(
        'GET',
        `/api/v1/invoices/${id}/html`,
      );
      if (!res.ok) return res;
      const win = window.open('', '_blank');
      if (win) {
        win.document.write(res.data.html);
        win.document.close();
        win.focus();
        win.print();
      }
      return { ok: true, data: { filePath: res.data.defaultFileName } };
    },
    print: async (id) => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.invoices.print(id));
      }
      const res = await webFetch<{ html: string }>('GET', `/api/v1/invoices/${id}/html`);
      if (!res.ok) return res;
      const win = window.open('', '_blank');
      if (win) {
        win.document.write(res.data.html);
        win.document.close();
        win.focus();
        win.print();
      }
      return { ok: true, data: { printed: true } };
    },
  },

  purchases: {
    list: (filter) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.purchases.list(filter))
        : webFetch<PurchaseDTO[]>('GET', `/api/v1/purchases${makeQuery(filter)}`),
    getById: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.purchases.getById(id))
        : webFetch<PurchaseDTO>('GET', `/api/v1/purchases/${id}`),
    save: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.purchases.save(payload))
        : webFetch<PurchaseDTO>('POST', '/api/v1/purchases', { body: payload, idempotent: true }),
    cancel: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.purchases.cancel(payload))
        : webFetch<PurchaseDTO>(
            'POST',
            `/api/v1/purchases/${(payload as { id: number }).id}/cancel`,
            { body: payload },
          ),
    deleteDraft: (id) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.purchases.deleteDraft(id))
        : webFetch<{ deleted: boolean }>('DELETE', `/api/v1/purchases/${id}/draft`),
  },

  payments: {
    list: (filter) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.payments.list(filter))
        : webFetch<PaymentDTO[]>('GET', `/api/v1/payments${makeQuery(filter)}`),
    create: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.payments.create(payload))
        : webFetch<PaymentDTO>('POST', '/api/v1/payments', { body: payload, idempotent: true }),
    voidPayment: (payload) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.payments.voidPayment(payload))
        : webFetch<PaymentDTO>(
            'POST',
            `/api/v1/payments/${(payload as { id: number }).id}/void`,
            { body: payload },
          ),
  },

  dashboard: {
    getSummary: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.dashboard.getSummary())
        : webFetch<DashboardSummaryDTO>('GET', '/api/v1/dashboard/summary'),
  },

  reports: {
    sales: (range) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.reports.sales(range))
        : webFetch<SalesReportDTO>('GET', `/api/v1/reports/sales${makeQuery(range)}`),
    purchases: (range) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.reports.purchases(range))
        : webFetch<PurchaseReportDTO>('GET', `/api/v1/reports/purchases${makeQuery(range)}`),
    stock: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.reports.stock())
        : webFetch<StockReportDTO>('GET', '/api/v1/reports/stock'),
    gst: (range) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.reports.gst(range))
        : webFetch<GstReportDTO>('GET', `/api/v1/reports/gst${makeQuery(range)}`),
    profitLoss: (filter) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.reports.profitLoss(filter))
        : webFetch<ProfitLossReportDTO>('GET', `/api/v1/reports/profit-loss${makeQuery(filter)}`),
    exportCsv: async (payload) => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.reports.exportCsv(payload));
      }
      const p = payload as { defaultFileName: string; headers: string[]; rows: unknown[][] };
      const res = await webFetch<string>('POST', '/api/v1/reports/export-csv', {
        body: payload,
        rawText: true,
      });
      if (!res.ok) return res;
      triggerBrowserDownload(res.data, p.defaultFileName, 'text/csv;charset=utf-8');
      return { ok: true, data: { filePath: p.defaultFileName } };
    },
    exportPdf: async (payload) => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.reports.exportPdf(payload));
      }
      const p = payload as { defaultFileName: string; html: string };
      const win = window.open('', '_blank');
      if (win) {
        win.document.write(p.html);
        win.document.close();
        win.focus();
        win.print();
      }
      return { ok: true, data: { filePath: p.defaultFileName } };
    },
  },

  backup: {
    list: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.backup.list())
        : webFetch<BackupLogDTO[]>('GET', '/api/v1/backups'),
    createNow: (notes) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.backup.createNow(notes))
        : webFetch<{ backup: BackupLogDTO; jsonText: string }>('POST', '/api/v1/backups/snapshot', {
            body: { notes },
          }).then((res) => {
            if (!res.ok) return res;
            return { ok: true, data: res.data.backup };
          }),
    exportToPath: async () => {
      if (isDesktopBridgeAvailable()) {
        return wrapDesktop(window.api.backup.exportToPath());
      }
      return Promise.resolve({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Backup export is desktop-only.' },
      });
    },
    restoreFromFile: (filePath) =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.backup.restoreFromFile(filePath))
        : Promise.resolve({
            ok: false,
            error: { code: 'FORBIDDEN', message: 'Database restore is desktop-only.' },
          }),
    openBackupsFolder: () =>
      isDesktopBridgeAvailable()
        ? wrapDesktop(window.api.backup.openBackupsFolder())
        : Promise.resolve({ ok: true, data: { opened: false } }),
  },
};

export type { ProductImportPreviewDTO, BulkPriceImportPreviewDTO };
