import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { User } from '@prisma/client';
import { getPermissionsForRole, UserRole } from '../../shared/constants/permissions';
import { AuthStatusDTO, AuthUserDTO, EmployeeDTO } from '../../shared/types/api';
import { getDb } from '../database/client';
import { AppServiceError } from '../../shared/errors';
import { logger } from '../utils/logger';
import { hashPassword, verifyPassword } from './password';

const SESSION_DURATION_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_DURATION_MS = 5 * 60 * 1000;

export type SessionClientType = 'DESKTOP' | 'MOBILE_PWA' | 'MOBILE_APK';

interface LoginAttemptBucket {
  count: number;
  windowStartMs: number;
  lockedUntilMs: number;
}

const failedLoginBuckets = new Map<string, LoginAttemptBucket>();

function assertLoginNotRateLimited(keys: string[]): void {
  const now = Date.now();
  for (const key of keys) {
    const bucket = failedLoginBuckets.get(key);
    if (!bucket) continue;
    if (bucket.lockedUntilMs > now) {
      const waitSec = Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000));
      throw new AppServiceError(
        'RATE_LIMITED',
        `Too many failed login attempts. Try again in ${waitSec}s.`,
      );
    }
    if (now - bucket.windowStartMs > LOGIN_ATTEMPT_WINDOW_MS) {
      failedLoginBuckets.delete(key);
    }
  }
}

function recordFailedLoginAttempt(keys: string[]): void {
  const now = Date.now();
  for (const key of keys) {
    const existing = failedLoginBuckets.get(key);
    if (!existing || now - existing.windowStartMs > LOGIN_ATTEMPT_WINDOW_MS) {
      failedLoginBuckets.set(key, { count: 1, windowStartMs: now, lockedUntilMs: 0 });
      continue;
    }
    const nextCount = existing.count + 1;
    failedLoginBuckets.set(key, {
      count: nextCount,
      windowStartMs: existing.windowStartMs,
      lockedUntilMs: nextCount >= MAX_FAILED_LOGIN_ATTEMPTS ? now + LOGIN_LOCKOUT_DURATION_MS : 0,
    });
  }
}

function resetFailedLoginAttempts(keys: string[]): void {
  for (const key of keys) {
    failedLoginBuckets.delete(key);
  }
}

export function clearLoginRateLimits(): void {
  failedLoginBuckets.clear();
}

function normalizeClientType(raw?: string): SessionClientType {
  if (raw === 'MOBILE_PWA' || raw === 'MOBILE_APK') return raw;
  return 'DESKTOP';
}

// Session secret lives strictly inside the Electron main process, never in renderer JS or localStorage.
let activeRawToken: string | null = null;
let sessionStorageDir: string | null = null;

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function getSafeStorage(): {
  isEncryptionAvailable: () => boolean;
  encryptString: (s: string) => Buffer;
  decryptString: (b: Buffer) => string;
} | null {
  try {
    // Dynamically resolve electron only when running inside Electron main process (allows Vitest in Node)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron');
    if (electron?.safeStorage) {
      return electron.safeStorage;
    }
  } catch {
    // Not in Electron runtime (e.g. Vitest)
  }
  return null;
}

function getSessionFilePath(): string | null {
  if (!sessionStorageDir) return null;
  return path.join(sessionStorageDir, 'session.bin');
}

function persistSessionToken(rawToken: string | null): void {
  const filePath = getSessionFilePath();
  if (!filePath) return;

  if (!rawToken) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore cleanup error
    }
    return;
  }

  const safeStorage = getSafeStorage();
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
    // Never write plaintext session secrets to disk if OS encryption is unavailable
    return;
  }

  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const encrypted = safeStorage.encryptString(rawToken);
    fs.writeFileSync(filePath, encrypted);
  } catch {
    // Ignore persistence failure; in-memory session remains active
  }
}

function loadPersistedSessionToken(): string | null {
  const filePath = getSessionFilePath();
  if (!filePath || !fs.existsSync(filePath)) return null;

  const safeStorage = getSafeStorage();
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
    return null;
  }

  try {
    const encrypted = fs.readFileSync(filePath);
    return safeStorage.decryptString(encrypted);
  } catch {
    return null;
  }
}

function mapAuthUser(row: User): AuthUserDTO {
  const role = (row.role === 'ADMIN' ? 'ADMIN' : 'EMPLOYEE') as UserRole;
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName || row.username,
    role,
    isActive: row.isActive,
    permissions: getPermissionsForRole(role),
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
  };
}

function mapEmployee(row: User): EmployeeDTO {
  const role = (row.role === 'ADMIN' ? 'ADMIN' : 'EMPLOYEE') as UserRole;
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName || row.username,
    role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const authService = {
  configureSessionStorage(userDataDir: string): void {
    sessionStorageDir = userDataDir;
    if (!activeRawToken) {
      activeRawToken = loadPersistedSessionToken();
    }
  },

  clearInMemorySession(): void {
    activeRawToken = null;
  },

  async authenticateToken(rawToken: string): Promise<{
    user: AuthUserDTO;
    clientType: SessionClientType;
    sessionId: number;
  } | null> {
    if (!rawToken || rawToken.length < 16) return null;
    const db = getDb();
    const tokenHash = hashToken(rawToken);
    const session = await db.userSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now || !session.user.isActive) {
      return null;
    }

    if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
      await db.userSession
        .updateMany({
          where: { id: session.id, revokedAt: null },
          data: { lastSeenAt: now },
        })
        .catch(() => {});
    }

    return {
      user: mapAuthUser(session.user),
      clientType: normalizeClientType(session.clientType),
      sessionId: session.id,
    };
  },

  async getCurrentUser(): Promise<AuthUserDTO | null> {
    if (!activeRawToken) {
      activeRawToken = loadPersistedSessionToken();
    }
    if (!activeRawToken) return null;

    const authed = await this.authenticateToken(activeRawToken);
    if (!authed) {
      activeRawToken = null;
      persistSessionToken(null);
      return null;
    }

    return authed.user;
  },

  async requireAuthenticatedUser(): Promise<AuthUserDTO> {
    const user = await this.getCurrentUser();
    if (!user) {
      throw new AppServiceError('UNAUTHORIZED', 'Please log in to continue.');
    }
    return user;
  },

  async getStatus(rawToken?: string): Promise<AuthStatusDTO> {
    const db = getDb();
    const userCount = await db.user.count();
    if (userCount === 0) {
      return { needsInitialSetup: true, user: null };
    }
    if (rawToken !== undefined) {
      const authed = rawToken ? await this.authenticateToken(rawToken) : null;
      return { needsInitialSetup: false, user: authed?.user ?? null };
    }
    const user = await this.getCurrentUser();
    return {
      needsInitialSetup: false,
      user,
    };
  },

  async setupInitialAdminForSession(input: {
    username: string;
    displayName: string;
    password: string;
    clientType?: SessionClientType;
  }): Promise<{ user: AuthUserDTO; token: string; clientType: SessionClientType }> {
    const db = getDb();
    const normalizedUsername = input.username.trim().toLowerCase();
    const clientType = normalizeClientType(input.clientType);

    const { user, rawToken } = await db.$transaction(async (tx) => {
      const existingCount = await tx.user.count();
      if (existingCount > 0) {
        throw new AppServiceError(
          'ALREADY_INITIALIZED',
          'Administrator account is already configured. Please sign in.',
        );
      }

      const created = await tx.user.create({
        data: {
          username: normalizedUsername,
          displayName: input.displayName.trim(),
          passwordHash: hashPassword(input.password),
          role: 'ADMIN',
          isActive: true,
          lastLoginAt: new Date(),
        },
      });

      const token = crypto.randomBytes(32).toString('hex');
      await tx.userSession.create({
        data: {
          tokenHash: hashToken(token),
          userId: created.id,
          clientType,
          expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
        },
      });

      return { user: created, rawToken: token };
    });

    logger.info('Initial ADMIN user created', { username: user.username, clientType });
    return { user: mapAuthUser(user), token: rawToken, clientType };
  },

  async setupInitialAdmin(input: {
    username: string;
    displayName: string;
    password: string;
    clientType?: SessionClientType;
  }): Promise<AuthUserDTO> {
    const { user, token } = await this.setupInitialAdminForSession(input);
    activeRawToken = token;
    persistSessionToken(token);
    return user;
  },

  async loginForSession(input: {
    username: string;
    password: string;
    clientType?: SessionClientType;
    rateLimitKey?: string;
    revokePreviousToken?: string;
  }): Promise<{ user: AuthUserDTO; token: string; clientType: SessionClientType }> {
    const db = getDb();
    const normalizedUsername = input.username.trim().toLowerCase();
    const clientType = normalizeClientType(input.clientType);
    const limitKeys = [`user:${normalizedUsername}`];
    if (input.rateLimitKey) {
      limitKeys.push(`ip:${input.rateLimitKey}`);
    }

    assertLoginNotRateLimited(limitKeys);

    const user = await db.user.findUnique({ where: { username: normalizedUsername } });

    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      recordFailedLoginAttempt(limitKeys);
      throw new AppServiceError('INVALID_CREDENTIALS', 'Invalid username or password.');
    }

    if (!user.isActive) {
      throw new AppServiceError(
        'ACCOUNT_DISABLED',
        'This account has been deactivated. Contact your Administrator.',
      );
    }

    resetFailedLoginAttempts(limitKeys);

    const token = crypto.randomBytes(32).toString('hex');
    await db.$transaction(async (tx) => {
      if (input.revokePreviousToken) {
        await tx.userSession.updateMany({
          where: { tokenHash: hashToken(input.revokePreviousToken), revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      await tx.userSession.create({
        data: {
          tokenHash: hashToken(token),
          userId: user.id,
          clientType,
          expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
        },
      });
    });

    logger.info('User authenticated', { userId: user.id, role: user.role, clientType });
    return { user: mapAuthUser(user), token, clientType };
  },

  async login(input: {
    username: string;
    password: string;
    clientType?: SessionClientType;
  }): Promise<AuthUserDTO> {
    const { user, token } = await this.loginForSession({
      ...input,
      revokePreviousToken: activeRawToken ?? undefined,
    });
    activeRawToken = token;
    persistSessionToken(token);
    return user;
  },

  async logoutToken(rawToken?: string | null): Promise<{ loggedOut: boolean }> {
    const db = getDb();
    if (rawToken) {
      await db.userSession.updateMany({
        where: { tokenHash: hashToken(rawToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { loggedOut: true };
  },

  async logout(): Promise<{ loggedOut: boolean }> {
    await this.logoutToken(activeRawToken);
    activeRawToken = null;
    persistSessionToken(null);
    return { loggedOut: true };
  },

  async listUsers(): Promise<EmployeeDTO[]> {
    const db = getDb();
    const rows = await db.user.findMany({
      orderBy: [{ role: 'asc' }, { isActive: 'desc' }, { username: 'asc' }],
    });
    return rows.map(mapEmployee);
  },

  async createEmployee(input: {
    username: string;
    displayName: string;
    password: string;
  }): Promise<EmployeeDTO> {
    const db = getDb();
    const normalizedUsername = input.username.trim().toLowerCase();

    const existing = await db.user.findUnique({ where: { username: normalizedUsername } });
    if (existing) {
      throw new AppServiceError('DUPLICATE_ENTRY', `Username "${normalizedUsername}" is already taken.`);
    }

    const created = await db.user.create({
      data: {
        username: normalizedUsername,
        displayName: input.displayName.trim() || normalizedUsername,
        passwordHash: hashPassword(input.password),
        role: 'EMPLOYEE', // Strictly enforce EMPLOYEE role on employee creation
        isActive: true,
      },
    });
    logger.info('Created employee account', { id: created.id, username: created.username });
    return mapEmployee(created);
  },

  async updateEmployee(input: {
    id: number;
    displayName: string;
    isActive: boolean;
    actingUserId: number;
  }): Promise<EmployeeDTO> {
    const db = getDb();
    const target = await db.user.findUnique({ where: { id: input.id } });
    if (!target) {
      throw new AppServiceError('NOT_FOUND', 'User account not found.');
    }

    if (target.role === 'ADMIN' && !input.isActive) {
      const activeAdmins = await db.user.count({
        where: { role: 'ADMIN', isActive: true },
      });
      if (activeAdmins <= 1) {
        throw new AppServiceError(
          'LAST_ADMIN',
          'Cannot deactivate the last active Administrator account.',
        );
      }
      if (target.id === input.actingUserId) {
        throw new AppServiceError(
          'SELF_DEACTIVATE',
          'You cannot deactivate your own active Administrator account.',
        );
      }
    }

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: input.id },
        data: {
          displayName: input.displayName.trim() || target.username,
          isActive: input.isActive,
        },
      });

      if (!input.isActive) {
        await tx.userSession.updateMany({
          where: { userId: input.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return row;
    });

    return mapEmployee(updated);
  },

  async resetEmployeePassword(input: { id: number; newPassword: string }): Promise<{ reset: boolean }> {
    const db = getDb();
    const target = await db.user.findUnique({ where: { id: input.id } });
    if (!target) {
      throw new AppServiceError('NOT_FOUND', 'User account not found.');
    }

    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: input.id },
        data: { passwordHash: hashPassword(input.newPassword) },
      });
      await tx.userSession.updateMany({
        where: { userId: input.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    logger.info('Reset user password', { targetUserId: input.id });
    return { reset: true };
  },
};
