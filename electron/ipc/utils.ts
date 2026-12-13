import { ipcMain, IpcMainInvokeEvent } from 'electron';
import { z, ZodError, ZodType } from 'zod';
import { hasPermission, Permission } from '../../shared/constants/permissions';
import { ApiResult, AuthUserDTO } from '../../shared/types/api';
import { authService } from '../security/auth.service';
import { logger } from '../utils/logger';

export class AppServiceError extends Error {
  public readonly code: string;
  public readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppServiceError';
    this.code = code;
    this.details = details;
  }
}

function handleIpcError(channel: string, error: unknown): ApiResult<never> {
  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    return {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: firstIssue?.message || 'Invalid input provided',
        details: error.issues,
      },
    };
  }

  if (error instanceof AppServiceError) {
    return {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
    };
  }

  const errObj = error as { code?: string; meta?: { target?: string[] }; message?: string };
  if (errObj?.code === 'P2002') {
    const target = errObj.meta?.target?.join(', ') || 'record';
    return {
      ok: false,
      error: {
        code: 'DUPLICATE_ENTRY',
        message: `A record with the same ${target} already exists.`,
      },
    };
  }
  if (errObj?.code === 'P2003') {
    return {
      ok: false,
      error: {
        code: 'REFERENCE_CONSTRAINT',
        message: 'This record is linked to existing transactions and cannot be deleted.',
      },
    };
  }

  logger.error(`IPC handler error on ${channel}`, error);
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: errObj?.message || 'An unexpected error occurred.',
    },
  };
}

export function registerValidatedIpc<TInput, TOutput>(
  channel: string,
  schema: ZodType<TInput, z.ZodTypeDef, unknown> | null,
  handler: (input: TInput, event: IpcMainInvokeEvent) => Promise<TOutput>,
): void {
  ipcMain.handle(channel, async (event, rawInput): Promise<ApiResult<TOutput>> => {
    try {
      const parsedInput = schema ? schema.parse(rawInput) : (rawInput as TInput);
      const data = await handler(parsedInput, event);
      return { ok: true, data };
    } catch (error) {
      return handleIpcError(channel, error);
    }
  });
}

export function registerProtectedIpc<TInput, TOutput>(
  channel: string,
  permission: Permission,
  schema: ZodType<TInput, z.ZodTypeDef, unknown> | null,
  handler: (input: TInput, user: AuthUserDTO, event: IpcMainInvokeEvent) => Promise<TOutput>,
): void {
  ipcMain.handle(channel, async (event, rawInput): Promise<ApiResult<TOutput>> => {
    try {
      const user = await authService.requireAuthenticatedUser();
      if (!hasPermission(user.role, permission)) {
        logger.warn('Blocked unauthorized IPC call', {
          channel,
          permission,
          userId: user.id,
          role: user.role,
        });
        throw new AppServiceError(
          'FORBIDDEN',
          'You do not have permission to perform this action.',
        );
      }
      const parsedInput = schema ? schema.parse(rawInput) : (rawInput as TInput);
      const data = await handler(parsedInput, user, event);
      return { ok: true, data };
    } catch (error) {
      return handleIpcError(channel, error);
    }
  });
}
