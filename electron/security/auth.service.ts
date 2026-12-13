import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { User } from '@prisma/client';
import { getPermissionsForRole, UserRole } from '../../shared/constants/permissions';
import { AuthStatusDTO, AuthUserDTO, EmployeeDTO } from '../../shared/types/api';
import { getDb } from '../database/client';
import { AppServiceError } from '../ipc/utils';
import { logger } from '../utils/logger';
import { hashPassword, verifyPassword } from './password';

const SESSION_DURATION_MS = 12 * 60 * 60 * 1000; // 12 hours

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

  async getCurrentUser(): Promise<AuthUserDTO | null> {
    if (!activeRawToken) {
      activeRawToken = loadPersistedSessionToken();
    }
    if (!activeRawToken) return null;

    const db = getDb();
    const tokenHash = hashToken(activeRawToken);
    const session = await db.userSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.isActive) {
      activeRawToken = null;
      persistSessionToken(null);
      return null;
    }

    return mapAuthUser(session.user);
  },

  async requireAuthenticatedUser(): Promise<AuthUserDTO> {
    const user = await this.getCurrentUser();
    if (!user) {
      throw new AppServiceError('UNAUTHORIZED', 'Please log in to continue.');
    }
    return user;
  },

  async getStatus(): Promise<AuthStatusDTO> {
    const db = getDb();
    const userCount = await db.user.count();
    const user = userCount === 0 ? null : await this.getCurrentUser();
    return {
      needsInitialSetup: userCount === 0,
      user,
    };
  },

  async setupInitialAdmin(input: {
    username: string;
    displayName: string;
    password: string;
  }): Promise<AuthUserDTO> {
    const db = getDb();
    const normalizedUsername = input.username.trim().toLowerCase();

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
          expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
        },
      });

      return { user: created, rawToken: token };
    });

    activeRawToken = rawToken;
    persistSessionToken(rawToken);
    logger.info('Initial ADMIN user created', { username: user.username });
    return mapAuthUser(user);
  },

  async login(input: { username: string; password: string }): Promise<AuthUserDTO> {
    const db = getDb();
    const normalizedUsername = input.username.trim().toLowerCase();
    const user = await db.user.findUnique({ where: { username: normalizedUsername } });

    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      throw new AppServiceError('INVALID_CREDENTIALS', 'Invalid username or password.');
    }

    if (!user.isActive) {
      throw new AppServiceError(
        'ACCOUNT_DISABLED',
        'This account has been deactivated. Contact your Administrator.',
      );
    }

    const token = crypto.randomBytes(32).toString('hex');
    await db.$transaction(async (tx) => {
      // Revoke previous active sessions for clean single-desktop-session control
      if (activeRawToken) {
        await tx.userSession.updateMany({
          where: { tokenHash: hashToken(activeRawToken), revokedAt: null },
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
          expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
        },
      });
    });

    activeRawToken = token;
    persistSessionToken(token);
    logger.info('User authenticated', { userId: user.id, role: user.role });
    return mapAuthUser(user);
  },

  async logout(): Promise<{ loggedOut: boolean }> {
    const db = getDb();
    if (activeRawToken) {
      await db.userSession.updateMany({
        where: { tokenHash: hashToken(activeRawToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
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
