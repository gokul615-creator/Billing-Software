import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../utils/logger';

/**
 * Splits a PostgreSQL migration script into individual executable SQL statements,
 * respecting single/double-quoted strings, PostgreSQL `$$...$$` dollar-quoted blocks,
 * and `--` line comments.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let dollarTag: string | null = null;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
      }
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length - 1;
        dollarTag = null;
        continue;
      }
      current += ch;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote && ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote && ch === '$') {
      const rest = sql.slice(i);
      const tagMatch = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        current += dollarTag;
        i += dollarTag.length - 1;
        continue;
      }
    }

    if (ch === "'" && !inDoubleQuote) {
      if (inSingleQuote && next === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }

    if (ch === ';' && !inSingleQuote && !inDoubleQuote) {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail.length > 0) {
    statements.push(tail);
  }

  return statements;
}

export async function runEmbeddedMigrations(
  prisma: PrismaClient,
  migrationsDir: string,
): Promise<string[]> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "_app_migrations" (
      "id" SERIAL NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL UNIQUE,
      "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  if (!fs.existsSync(migrationsDir)) {
    logger.warn('Migrations directory not found', { migrationsDir });
    return [];
  }

  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const existingRows = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
    'SELECT "name" FROM "_app_migrations"',
  );
  const appliedSet = new Set(existingRows.map((r) => r.name));
  const newlyApplied: string[] = [];

  for (const dirName of entries) {
    if (appliedSet.has(dirName)) continue;

    const sqlPath = path.join(migrationsDir, dirName, 'migration.sql');
    if (!fs.existsSync(sqlPath)) continue;

    const sql = fs.readFileSync(sqlPath, 'utf8').replace(/^\uFEFF/, '');
    const statements = splitSqlStatements(sql);

    await prisma.$transaction(async (tx) => {
      for (const stmt of statements) {
        await tx.$executeRawUnsafe(stmt);
      }
      await tx.$executeRawUnsafe(
        'INSERT INTO "_app_migrations" ("name") VALUES ($1)',
        dirName,
      );
    });

    newlyApplied.push(dirName);
    logger.info('Applied PostgreSQL migration', { migration: dirName });
  }

  return newlyApplied;
}
