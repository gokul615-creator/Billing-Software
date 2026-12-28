import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { z, ZodError, ZodType } from 'zod';
import { hasPermission, Permission } from '../shared/constants/permissions';
import {
  authLoginSchema,
  authSetupAdminSchema,
  bulkPriceImportApplySchema,
  bulkPriceRupeeChangeSchema,
  businessSettingsUpdateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  customerCreateSchema,
  customerListFilterSchema,
  customerUpdateSchema,
  employeeCreateSchema,
  employeeResetPasswordSchema,
  employeeUpdateSchema,
  exportCsvSchema,
  exportHeldBackCsvSchema,
  idSchema,
  invoiceCancelSchema,
  invoiceCreateSchema,
  invoiceListFilterSchema,
  paymentCreateSchema,
  paymentListFilterSchema,
  paymentVoidSchema,
  productCreateSchema,
  productImportApplySchema,
  productListFilterSchema,
  productUpdateSchema,
  profitLossFilterSchema,
  purchaseCancelSchema,
  purchaseCreateSchema,
  purchaseListFilterSchema,
  reportDateRangeSchema,
  stockAdjustmentSchema,
} from '../shared/schemas';
import { ApiResult, AuthUserDTO } from '../shared/types/api';
import { buildCsvContent } from '../shared/utils/csv';
import { getDb } from '../electron/database/client';
import { AppServiceError } from '../shared/errors';
import { authService, SessionClientType } from '../electron/security/auth.service';
import { backupService } from '../electron/services/backup.service';
import { categoryService } from '../electron/services/category.service';
import { customerService } from '../electron/services/customer.service';
import { dashboardService } from '../electron/services/dashboard.service';
import { inventoryService } from '../electron/services/inventory.service';
import { invoiceService } from '../electron/services/invoice.service';
import { paymentService } from '../electron/services/payment.service';
import { pdfService } from '../electron/services/pdf.service';
import { priceImportService } from '../electron/services/price-import.service';
import { productImportService } from '../electron/services/product-import.service';
import { productService } from '../electron/services/product.service';
import { purchaseService } from '../electron/services/purchase.service';
import { reportService } from '../electron/services/report.service';
import { settingsService } from '../electron/services/settings.service';
import { logger } from '../electron/utils/logger';

interface AuthenticatedRequest extends Request {
  authUser?: AuthUserDTO;
  clientType?: SessionClientType;
  rawToken?: string;
}

const toggleActiveBodySchema = z.object({
  isActive: z.boolean(),
});

const backupCreateBodySchema = z.object({
  notes: z.string().trim().max(300).optional(),
});

const backupRestoreBodySchema = z.object({
  jsonText: z.string().min(10, 'Backup JSON content is required'),
  sourceLabel: z.string().trim().max(200).optional(),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function parseBody<T>(schema: ZodType<T, z.ZodTypeDef, unknown>, raw: unknown): T {
  return schema.parse(raw);
}

function parsePositiveIdParam(req: Request): number {
  return idSchema.parse(Number(req.params.id));
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

function errorToHttpStatus(code: string): number {
  switch (code) {
    case 'VALIDATION_ERROR':
    case 'INVALID_BACKUP':
    case 'CORRUPT_BACKUP':
    case 'INVALID_FILE':
    case 'UNSUPPORTED_FORMAT':
    case 'EMPTY_FILE':
    case 'INVALID_HEADERS':
    case 'INVALID_PRICE':
    case 'INVALID_PAYMENT':
    case 'INVALID_ALLOCATION':
    case 'OVER_ALLOCATION':
    case 'MISSING_PRICE':
    case 'INSUFFICIENT_STOCK':
    case 'INVALID_STATE':
      return 400;
    case 'UNAUTHORIZED':
    case 'INVALID_CREDENTIALS':
      return 401;
    case 'FORBIDDEN':
    case 'ACCOUNT_DISABLED':
    case 'LAST_ADMIN':
    case 'SELF_DEACTIVATE':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'DUPLICATE_ENTRY':
    case 'DUPLICATE_PAYMENT':
    case 'ALREADY_INITIALIZED':
    case 'IMMUTABLE_RECORD':
    case 'PAYMENTS_EXIST':
    case 'REFERENCE_CONSTRAINT':
    case 'CONFLICT':
    case 'IDEMPOTENCY_CONFLICT':
      return 409;
    case 'RATE_LIMITED':
      return 429;
    default:
      return 500;
  }
}

function formatApiError(error: unknown): { status: number; body: ApiResult<never> } {
  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    return {
      status: 400,
      body: {
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: firstIssue?.message || 'Invalid input provided',
          details: error.issues,
        },
      },
    };
  }

  if (error instanceof AppServiceError) {
    return {
      status: errorToHttpStatus(error.code),
      body: {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      },
    };
  }

  const errObj = error as { code?: string; meta?: { target?: string[] }; message?: string };
  if (errObj?.code === 'P2002') {
    const target = errObj.meta?.target?.join(', ') || 'record';
    return {
      status: 409,
      body: {
        ok: false,
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `A record with the same ${target} already exists.`,
        },
      },
    };
  }
  if (errObj?.code === 'P2003') {
    return {
      status: 409,
      body: {
        ok: false,
        error: {
          code: 'REFERENCE_CONSTRAINT',
          message: 'This record is linked to existing transactions and cannot be deleted.',
        },
      },
    };
  }

  logger.error('API request error', error);
  return {
    status: 500,
    body: {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
      },
    },
  };
}

function isMobileClient(clientType?: SessionClientType): boolean {
  return clientType === 'MOBILE_PWA' || clientType === 'MOBILE_APK';
}

function createAuthMiddleware(options: {
  permission: Permission;
  allowOnMobileViewOnly?: boolean;
}) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Please log in to continue.' },
      } satisfies ApiResult<never>);
      return;
    }

    const session = await authService.authenticateToken(token);
    if (!session) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Session expired or invalid. Please sign in again.' },
      } satisfies ApiResult<never>);
      return;
    }

    if (isMobileClient(session.clientType) && !options.allowOnMobileViewOnly) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Mobile sessions are view-only. Use the Windows desktop app for changes.',
        },
      } satisfies ApiResult<never>);
      return;
    }

    if (!hasPermission(session.user.role, options.permission)) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'You do not have permission to perform this action.',
        },
      } satisfies ApiResult<never>);
      return;
    }

    req.authUser = session.user;
    req.clientType = session.clientType;
    req.rawToken = token;
    next();
  };
}

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response) => Promise<void>,
) {
  return (req: AuthenticatedRequest, res: Response) => {
    fn(req, res).catch((err) => {
      const formatted = formatApiError(err);
      if (!res.headersSent) {
        res.status(formatted.status).json(formatted.body);
      }
    });
  };
}

async function executeWithIdempotency<T>(
  req: AuthenticatedRequest,
  res: Response,
  fn: () => Promise<T>,
  statusCode = 200,
): Promise<void> {
  const rawKey = req.headers['idempotency-key'];
  const idempKey = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!idempKey) {
    const data = await fn();
    res.status(statusCode).json({ ok: true, data } satisfies ApiResult<T>);
    return;
  }

  if (idempKey.length > 128) {
    throw new AppServiceError('VALIDATION_ERROR', 'Idempotency-Key header is too long.');
  }

  const userId = req.authUser?.id ?? null;
  const scopedKey = `${userId ?? 'anon'}:${req.method}:${req.path}:${idempKey}`;
  const requestHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(req.body ?? {}))
    .digest('hex');

  const db = getDb();
  const existing = await db.idempotencyKey.findUnique({ where: { key: scopedKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) {
      throw new AppServiceError(
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was already used with a different request payload.',
      );
    }
    res.status(existing.statusCode).type('application/json').send(existing.responseJson);
    return;
  }

  const data = await fn();
  const payload = JSON.stringify({ ok: true, data } satisfies ApiResult<T>);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await db.idempotencyKey
    .upsert({
      where: { key: scopedKey },
      update: { requestHash, statusCode, responseJson: payload, expiresAt },
      create: {
        key: scopedKey,
        method: req.method,
        path: req.path,
        userId,
        requestHash,
        statusCode,
        responseJson: payload,
        expiresAt,
      },
    })
    .catch(() => {});

  res.status(statusCode).type('application/json').send(payload);
}

export interface ApiServerOptions {
  corsOrigins?: string[];
  backupsDir?: string;
  staticDir?: string | null;
}

function resolveStaticWebDir(option?: string | null): string | null {
  if (option === null) return null;
  const candidates = option
    ? [path.resolve(option)]
    : [path.resolve(process.cwd(), 'dist'), path.resolve(__dirname, '../../dist')];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

export function createApiApp(options: ApiServerOptions = {}): express.Express {
  const app = express();
  const backupsDir = options.backupsDir ?? process.env.BACKUPS_DIR ?? '';
  const staticWebDir = resolveStaticWebDir(options.staticDir);
  const allowedOrigins = (
    options.corsOrigins ??
    (process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim()) : [])
  ).filter(Boolean);

  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", 'https:'],
          workerSrc: ["'self'"],
          manifestSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
    }),
  );
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim();
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
        .split(',')[0]
        .trim();
      const selfOrigin = host ? `${proto}://${host}` : '';

      const isAllowed =
        !origin ||
        (selfOrigin && origin === selfOrigin) ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost' ||
        allowedOrigins.includes('*') ||
        allowedOrigins.includes(origin);

      if (isAllowed) {
        callback(null, {
          origin: true,
          credentials: false,
          allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
          methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
        });
        return;
      }

      callback(new AppServiceError('FORBIDDEN', 'Origin not allowed by CORS policy.'));
    }),
  );
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      ok: true,
      data: {
        status: 'ok',
        service: 'garuda-packs-api',
        timestamp: new Date().toISOString(),
      },
    });
  });

  // Auth routes
  app.get(
    '/api/v1/auth/status',
    asyncHandler(async (req, res) => {
      const token = extractBearerToken(req) ?? '';
      const data = await authService.getStatus(token);
      res.json({ ok: true, data });
    }),
  );

  app.post(
    '/api/v1/auth/setup-admin',
    asyncHandler(async (req, res) => {
      const input = parseBody(authSetupAdminSchema, req.body);
      const result = await authService.setupInitialAdminForSession(input);
      res.status(201).json({
        ok: true,
        data: { user: result.user, token: result.token, clientType: result.clientType },
      });
    }),
  );

  app.post(
    '/api/v1/auth/login',
    asyncHandler(async (req, res) => {
      const input = parseBody(authLoginSchema, req.body);
      const rateLimitKey = req.ip || 'unknown';
      const result = await authService.loginForSession({ ...input, rateLimitKey });
      res.json({
        ok: true,
        data: { user: result.user, token: result.token, clientType: result.clientType },
      });
    }),
  );

  app.post(
    '/api/v1/auth/logout',
    asyncHandler(async (req, res) => {
      const token = extractBearerToken(req);
      const data = await authService.logoutToken(token);
      res.json({ ok: true, data });
    }),
  );

  // Employees (Admin only, blocked on mobile)
  app.get(
    '/api/v1/employees',
    createAuthMiddleware({ permission: 'employees.manage' }),
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: await authService.listUsers() });
    }),
  );

  app.post(
    '/api/v1/employees',
    createAuthMiddleware({ permission: 'employees.manage' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(employeeCreateSchema, req.body);
      res.status(201).json({ ok: true, data: await authService.createEmployee(input) });
    }),
  );

  app.patch(
    '/api/v1/employees/:id',
    createAuthMiddleware({ permission: 'employees.manage' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(employeeUpdateSchema, { ...req.body, id });
      const data = await authService.updateEmployee({
        ...input,
        actingUserId: req.authUser!.id,
      });
      res.json({ ok: true, data });
    }),
  );

  app.post(
    '/api/v1/employees/:id/reset-password',
    createAuthMiddleware({ permission: 'employees.manage' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(employeeResetPasswordSchema, { ...req.body, id });
      res.json({ ok: true, data: await authService.resetEmployeePassword(input) });
    }),
  );

  // Settings (read permitted on view-only mobile for invoice rendering & tax rules)
  app.get(
    '/api/v1/settings',
    createAuthMiddleware({ permission: 'billing.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: await settingsService.get() });
    }),
  );

  app.patch(
    '/api/v1/settings',
    createAuthMiddleware({ permission: 'settings.manage' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(businessSettingsUpdateSchema, req.body);
      res.json({ ok: true, data: await settingsService.update(input) });
    }),
  );

  // Categories
  app.get(
    '/api/v1/categories',
    createAuthMiddleware({ permission: 'categories.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: await categoryService.list() });
    }),
  );

  app.post(
    '/api/v1/categories',
    createAuthMiddleware({ permission: 'categories.manage' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(categoryCreateSchema, req.body);
      res.status(201).json({ ok: true, data: await categoryService.create(input) });
    }),
  );

  app.patch(
    '/api/v1/categories/:id',
    createAuthMiddleware({ permission: 'categories.manage' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(categoryUpdateSchema, { ...req.body, id });
      res.json({ ok: true, data: await categoryService.update(input) });
    }),
  );

  app.delete(
    '/api/v1/categories/:id',
    createAuthMiddleware({ permission: 'categories.manage' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await categoryService.delete(id) });
    }),
  );

  // Products & Bulk Imports
  app.get(
    '/api/v1/products',
    createAuthMiddleware({ permission: 'products.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const filter = parseBody(productListFilterSchema, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        categoryId: req.query.categoryId ? Number(req.query.categoryId) : undefined,
        lowStockOnly: req.query.lowStockOnly === 'true' ? true : undefined,
        activeOnly: req.query.activeOnly === 'true' ? true : undefined,
        priceMissing:
          req.query.priceMissing === 'RETAIL' || req.query.priceMissing === 'WHOLESALE'
            ? req.query.priceMissing
            : undefined,
      });
      res.json({ ok: true, data: await productService.list(filter) });
    }),
  );

  app.get(
    '/api/v1/products/import/template',
    createAuthMiddleware({ permission: 'products.bulkPriceUpdate' }),
    asyncHandler(async (req, res) => {
      const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
      const tpl = await productImportService.buildImportTemplateBuffer(format);
      res.setHeader('Content-Type', tpl.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${tpl.fileName}"`);
      res.send(tpl.buffer);
    }),
  );

  app.get(
    '/api/v1/products/:id',
    createAuthMiddleware({ permission: 'products.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await productService.getById(id) });
    }),
  );

  app.post(
    '/api/v1/products',
    createAuthMiddleware({ permission: 'products.create' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(productCreateSchema, req.body);
      await executeWithIdempotency(
        req,
        res,
        () => productService.create(input, { id: req.authUser!.id, name: req.authUser!.displayName }),
        201,
      );
    }),
  );

  app.patch(
    '/api/v1/products/:id',
    createAuthMiddleware({ permission: 'products.update' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(productUpdateSchema, { ...req.body, id });
      const data = await productService.update(input, {
        id: req.authUser!.id,
        name: req.authUser!.displayName,
      });
      res.json({ ok: true, data });
    }),
  );

  app.patch(
    '/api/v1/products/:id/active',
    createAuthMiddleware({ permission: 'products.delete' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const body = parseBody(toggleActiveBodySchema, req.body);
      res.json({ ok: true, data: await productService.toggleActive(id, body.isActive) });
    }),
  );

  app.delete(
    '/api/v1/products/:id',
    createAuthMiddleware({ permission: 'products.delete' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await productService.delete(id) });
    }),
  );

  app.post(
    '/api/v1/products/price-change-rupee',
    createAuthMiddleware({ permission: 'products.bulkPriceUpdate' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(bulkPriceRupeeChangeSchema, req.body);
      const data = await productService.applyRupeePriceChange(input, {
        id: req.authUser!.id,
        name: req.authUser!.displayName,
      });
      res.json({ ok: true, data });
    }),
  );

  app.post(
    '/api/v1/products/bulk-price/preview',
    createAuthMiddleware({ permission: 'products.bulkPriceUpdate' }),
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw new AppServiceError('VALIDATION_ERROR', 'Upload a .csv or .xlsx spreadsheet file.');
      }
      const data = await priceImportService.previewBulkImportBuffer(
        req.file.buffer,
        req.file.originalname,
      );
      res.json({ ok: true, data });
    }),
  );

  app.post(
    '/api/v1/products/bulk-price/apply',
    createAuthMiddleware({ permission: 'products.bulkPriceUpdate' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(bulkPriceImportApplySchema, req.body);
      const data = await priceImportService.applyBulkImport(input, {
        id: req.authUser!.id,
        name: req.authUser!.displayName,
      });
      res.json({ ok: true, data });
    }),
  );

  app.post(
    '/api/v1/products/import/preview',
    createAuthMiddleware({ permission: 'products.bulkPriceUpdate' }),
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw new AppServiceError('VALIDATION_ERROR', 'Upload a .csv or .xlsx spreadsheet file.');
      }
      const data = await productImportService.previewProductImportBuffer(
        req.file.buffer,
        req.file.originalname,
      );
      res.json({ ok: true, data });
    }),
  );

  app.post(
    '/api/v1/products/import/apply',
    createAuthMiddleware({ permission: 'products.bulkPriceUpdate' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(productImportApplySchema, req.body);
      const data = await productImportService.applyProductImport(input, {
        id: req.authUser!.id,
        name: req.authUser!.displayName,
      });
      res.json({ ok: true, data });
    }),
  );

  app.post(
    '/api/v1/products/import/held-back-csv',
    createAuthMiddleware({ permission: 'products.bulkPriceUpdate' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(exportHeldBackCsvSchema, req.body);
      const csvText = productImportService.buildHeldBackCsvText(input);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="garuda-packs-held-back-rows.csv"');
      res.send(csvText);
    }),
  );

  // Inventory
  app.get(
    '/api/v1/inventory/movements',
    createAuthMiddleware({ permission: 'stock.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const filter = {
        productId: req.query.productId ? Number(req.query.productId) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      };
      res.json({ ok: true, data: await inventoryService.listMovements(filter) });
    }),
  );

  app.post(
    '/api/v1/inventory/adjust',
    createAuthMiddleware({ permission: 'stock.adjust' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(stockAdjustmentSchema, req.body);
      await executeWithIdempotency(req, res, () => inventoryService.adjustStock(input));
    }),
  );

  // Customers
  app.get(
    '/api/v1/customers',
    createAuthMiddleware({ permission: 'customers.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const filter = parseBody(customerListFilterSchema, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        defaultPriceType:
          req.query.defaultPriceType === 'RETAIL' || req.query.defaultPriceType === 'WHOLESALE'
            ? req.query.defaultPriceType
            : undefined,
      });
      res.json({ ok: true, data: await customerService.list(filter) });
    }),
  );

  app.get(
    '/api/v1/customers/:id',
    createAuthMiddleware({ permission: 'customers.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await customerService.getById(id) });
    }),
  );

  app.post(
    '/api/v1/customers',
    createAuthMiddleware({ permission: 'customers.create' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(customerCreateSchema, req.body);
      await executeWithIdempotency(
        req,
        res,
        () => customerService.create(input, { id: req.authUser!.id, name: req.authUser!.displayName }),
        201,
      );
    }),
  );

  app.patch(
    '/api/v1/customers/:id',
    createAuthMiddleware({ permission: 'customers.update' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(customerUpdateSchema, { ...req.body, id });
      const data = await customerService.update(input, {
        id: req.authUser!.id,
        name: req.authUser!.displayName,
      });
      res.json({ ok: true, data });
    }),
  );

  app.patch(
    '/api/v1/customers/:id/active',
    createAuthMiddleware({ permission: 'customers.delete' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const body = parseBody(toggleActiveBodySchema, req.body);
      res.json({ ok: true, data: await customerService.toggleActive(id, body.isActive) });
    }),
  );

  app.delete(
    '/api/v1/customers/:id',
    createAuthMiddleware({ permission: 'customers.delete' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await customerService.delete(id) });
    }),
  );

  app.post(
    '/api/v1/customers/walk-in',
    createAuthMiddleware({ permission: 'customers.create' }),
    asyncHandler(async (req, res) => {
      const data = await customerService.ensureWalkInRetail({
        id: req.authUser!.id,
        name: req.authUser!.displayName,
      });
      res.json({ ok: true, data });
    }),
  );

  // Invoices
  app.get(
    '/api/v1/invoices',
    createAuthMiddleware({ permission: 'billing.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const filter = parseBody(invoiceListFilterSchema, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        customerId: req.query.customerId ? Number(req.query.customerId) : undefined,
        status:
          req.query.status === 'DRAFT' ||
          req.query.status === 'FINALIZED' ||
          req.query.status === 'CANCELLED'
            ? req.query.status
            : undefined,
        paymentStatus:
          req.query.paymentStatus === 'UNPAID' ||
          req.query.paymentStatus === 'PARTIAL' ||
          req.query.paymentStatus === 'PAID'
            ? req.query.paymentStatus
            : undefined,
        priceType:
          req.query.priceType === 'RETAIL' || req.query.priceType === 'WHOLESALE'
            ? req.query.priceType
            : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      });
      res.json({ ok: true, data: await invoiceService.list(filter) });
    }),
  );

  app.get(
    '/api/v1/invoices/:id',
    createAuthMiddleware({ permission: 'billing.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await invoiceService.getById(id) });
    }),
  );

  app.get(
    '/api/v1/invoices/:id/html',
    createAuthMiddleware({ permission: 'billing.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await pdfService.getInvoiceHtml(id) });
    }),
  );

  app.post(
    '/api/v1/invoices',
    createAuthMiddleware({ permission: 'billing.create' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(invoiceCreateSchema, req.body);
      await executeWithIdempotency(req, res, () =>
        invoiceService.save(input, {
          id: req.authUser!.id,
          name: req.authUser!.displayName,
          role: req.authUser!.role,
        }),
      );
    }),
  );

  app.post(
    '/api/v1/invoices/:id/cancel',
    createAuthMiddleware({ permission: 'billing.update' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(invoiceCancelSchema, { ...req.body, id });
      const data = await invoiceService.cancel(input, {
        id: req.authUser!.id,
        name: req.authUser!.displayName,
      });
      res.json({ ok: true, data });
    }),
  );

  app.delete(
    '/api/v1/invoices/:id/draft',
    createAuthMiddleware({ permission: 'billing.update' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await invoiceService.deleteDraft(id) });
    }),
  );

  // Purchases (supplier details always redacted)
  app.get(
    '/api/v1/purchases',
    createAuthMiddleware({ permission: 'purchases.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const filter = parseBody(purchaseListFilterSchema, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        status:
          req.query.status === 'DRAFT' ||
          req.query.status === 'RECEIVED' ||
          req.query.status === 'CANCELLED'
            ? req.query.status
            : undefined,
        paymentStatus:
          req.query.paymentStatus === 'UNPAID' ||
          req.query.paymentStatus === 'PARTIAL' ||
          req.query.paymentStatus === 'PAID'
            ? req.query.paymentStatus
            : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      });
      res.json({ ok: true, data: await purchaseService.list(filter, { redactSupplier: true }) });
    }),
  );

  app.get(
    '/api/v1/purchases/:id',
    createAuthMiddleware({ permission: 'purchases.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await purchaseService.getById(id, { redactSupplier: true }) });
    }),
  );

  app.post(
    '/api/v1/purchases',
    createAuthMiddleware({ permission: 'purchases.create' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(purchaseCreateSchema, req.body);
      await executeWithIdempotency(req, res, () =>
        purchaseService.save(
          { ...input, supplierId: undefined },
          { id: req.authUser!.id, name: req.authUser!.displayName },
          { redactSupplier: true },
        ),
      );
    }),
  );

  app.post(
    '/api/v1/purchases/:id/cancel',
    createAuthMiddleware({ permission: 'purchases.update' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(purchaseCancelSchema, { ...req.body, id });
      const data = await purchaseService.cancel(
        input,
        { id: req.authUser!.id, name: req.authUser!.displayName },
        { redactSupplier: true },
      );
      res.json({ ok: true, data });
    }),
  );

  app.delete(
    '/api/v1/purchases/:id/draft',
    createAuthMiddleware({ permission: 'purchases.update' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      res.json({ ok: true, data: await purchaseService.deleteDraft(id) });
    }),
  );

  // Payments (customer receipts only; supplier payments blocked)
  app.get(
    '/api/v1/payments',
    createAuthMiddleware({ permission: 'payments.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const filter = parseBody(paymentListFilterSchema, {
        customerId: req.query.customerId ? Number(req.query.customerId) : undefined,
        status:
          req.query.status === 'ACTIVE' || req.query.status === 'VOIDED'
            ? req.query.status
            : undefined,
        paymentMode:
          typeof req.query.paymentMode === 'string'
            ? (req.query.paymentMode as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'CARD' | 'OTHER')
            : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      res.json({
        ok: true,
        data: await paymentService.list(filter, { redactSupplier: true, customerOnly: true }),
      });
    }),
  );

  app.post(
    '/api/v1/payments',
    createAuthMiddleware({ permission: 'payments.create' }),
    asyncHandler(async (req, res) => {
      const input = parseBody(paymentCreateSchema, req.body);
      await executeWithIdempotency(
        req,
        res,
        () =>
          paymentService.create(
            input,
            { id: req.authUser!.id, name: req.authUser!.displayName },
            { disallowSupplier: true, redactSupplier: true },
          ),
        201,
      );
    }),
  );

  app.post(
    '/api/v1/payments/:id/void',
    createAuthMiddleware({ permission: 'payments.void' }),
    asyncHandler(async (req, res) => {
      const id = parsePositiveIdParam(req);
      const input = parseBody(paymentVoidSchema, { ...req.body, id });
      res.json({
        ok: true,
        data: await paymentService.voidPayment(input, { redactSupplier: true }),
      });
    }),
  );

  // Dashboard & Reports (view-only mobile permitted)
  app.get(
    '/api/v1/dashboard/summary',
    createAuthMiddleware({ permission: 'dashboard.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: await dashboardService.getSummary() });
    }),
  );

  app.get(
    '/api/v1/reports/sales',
    createAuthMiddleware({ permission: 'reports.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const range = parseBody(reportDateRangeSchema, {
        fromDate: req.query.fromDate,
        toDate: req.query.toDate,
        groupBy: req.query.groupBy ?? 'DAY',
      });
      res.json({ ok: true, data: await reportService.sales(range) });
    }),
  );

  app.get(
    '/api/v1/reports/purchases',
    createAuthMiddleware({ permission: 'reports.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const range = parseBody(reportDateRangeSchema, {
        fromDate: req.query.fromDate,
        toDate: req.query.toDate,
        groupBy: req.query.groupBy ?? 'DAY',
      });
      res.json({
        ok: true,
        data: await reportService.purchases(range, { redactSupplier: true }),
      });
    }),
  );

  app.get(
    '/api/v1/reports/stock',
    createAuthMiddleware({ permission: 'reports.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: await reportService.stock() });
    }),
  );

  app.get(
    '/api/v1/reports/gst',
    createAuthMiddleware({ permission: 'reports.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const range = parseBody(reportDateRangeSchema, {
        fromDate: req.query.fromDate,
        toDate: req.query.toDate,
        groupBy: req.query.groupBy ?? 'DAY',
      });
      res.json({ ok: true, data: await reportService.gst(range) });
    }),
  );

  app.get(
    '/api/v1/reports/profit-loss',
    createAuthMiddleware({ permission: 'profit.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const filter = parseBody(profitLossFilterSchema, {
        month: typeof req.query.month === 'string' && req.query.month ? req.query.month : undefined,
      });
      res.json({ ok: true, data: await reportService.profitLoss(filter) });
    }),
  );

  app.post(
    '/api/v1/reports/export-csv',
    createAuthMiddleware({ permission: 'reports.view', allowOnMobileViewOnly: true }),
    asyncHandler(async (req, res) => {
      const input = parseBody(exportCsvSchema, req.body);
      const safeName = input.defaultFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const csvText = buildCsvContent(input.headers, input.rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.send(csvText);
    }),
  );

  // Backups (Admin only, JSON snapshot)
  app.get(
    '/api/v1/backups',
    createAuthMiddleware({ permission: 'backup.create' }),
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: await backupService.list() });
    }),
  );

  app.post(
    '/api/v1/backups/snapshot',
    createAuthMiddleware({ permission: 'backup.create' }),
    asyncHandler(async (req, res) => {
      const body = parseBody(backupCreateBodySchema, req.body ?? {});
      const baseTmp = backupsDir || os.tmpdir();
      const targetDir = path.join(baseTmp, 'garuda-server-backups');
      const created = await backupService.createBackup({
        backupsDir: targetDir,
        type: 'MANUAL',
        notes: body.notes || 'Server JSON snapshot',
      });
      const jsonText = fs.readFileSync(created.filePath, 'utf8');
      res.status(201).json({ ok: true, data: { backup: created, jsonText } });
    }),
  );

  app.post(
    '/api/v1/backups/restore',
    createAuthMiddleware({ permission: 'backup.restore' }),
    asyncHandler(async (req, res) => {
      const body = parseBody(backupRestoreBodySchema, req.body);
      const result = await backupService.restoreFromJsonText({
        jsonText: body.jsonText,
        sourceLabel: body.sourceLabel || 'Uploaded JSON snapshot',
      });
      res.json({ ok: true, data: result });
    }),
  );

  // Suppliers explicitly disabled & blocked across all roles
  app.use('/api/v1/suppliers', (_req, res) => {
    res.status(403).json({
      ok: false,
      error: { code: 'FORBIDDEN', message: 'Supplier information is private and disabled.' },
    } satisfies ApiResult<never>);
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
    } satisfies ApiResult<never>);
  });

  if (staticWebDir) {
    app.use(
      express.static(staticWebDir, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'sw.js' || base === 'index.html' || base === 'manifest.webmanifest') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );

    app.get(/^\/(?!api\/).*/, (req, res, next) => {
      if (
        req.path.startsWith('/assets/') ||
        path.posix.extname(req.path) !== '' ||
        !req.headers.accept?.includes('text/html')
      ) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(staticWebDir, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
    } satisfies ApiResult<never>);
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const formatted = formatApiError(err);
    if (!res.headersSent) {
      res.status(formatted.status).json(formatted.body);
    }
  });

  return app;
}
