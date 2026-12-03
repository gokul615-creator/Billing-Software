import { ipcMain, IpcMainInvokeEvent } from 'electron';
import { z, ZodError, ZodType } from 'zod';
import { ApiResult } from '../../shared/types/api';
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

      // Prisma unique constraint / FK violation friendly mapping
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
  });
}
