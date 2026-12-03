import fs from 'node:fs';
import path from 'node:path';

let logFilePath: string | null = null;

export function initLogger(logsDir: string): void {
  fs.mkdirSync(logsDir, { recursive: true });
  const dateStr = new Date().toISOString().slice(0, 10);
  logFilePath = path.join(logsDir, `app-${dateStr}.log`);
}

function writeLine(level: 'INFO' | 'WARN' | 'ERROR', message: string, meta?: unknown): void {
  const timestamp = new Date().toISOString();
  const metaStr = meta !== undefined ? ` | ${serializeMeta(meta)}` : '';
  const line = `[${timestamp}] [${level}] ${message}${metaStr}\n`;

  if (level === 'ERROR') {
    console.error(line.trimEnd());
  } else {
    console.log(line.trimEnd());
  }

  if (logFilePath) {
    try {
      fs.appendFileSync(logFilePath, line, 'utf8');
    } catch {
      // Ignore file logging failure to avoid crashing app
    }
  }
}

function serializeMeta(meta: unknown): string {
  if (meta instanceof Error) {
    return `${meta.name}: ${meta.message}${meta.stack ? `\n${meta.stack}` : ''}`;
  }
  try {
    return JSON.stringify(meta);
  } catch {
    return String(meta);
  }
}

export const logger = {
  info: (message: string, meta?: unknown) => writeLine('INFO', message, meta),
  warn: (message: string, meta?: unknown) => writeLine('WARN', message, meta),
  error: (message: string, meta?: unknown) => writeLine('ERROR', message, meta),
};
