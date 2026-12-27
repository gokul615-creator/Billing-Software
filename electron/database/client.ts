import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';
import { assertSafeTestDatabaseUrl, deriveTestDatabaseName } from '../../shared/utils/db-guard';
import { logger } from '../utils/logger';

let prismaInstance: PrismaClient | null = null;
let activeDbUrl: string | null = null;

async function ensurePostgresDatabaseExists(adminUrl: string, dbName: string): Promise<void> {
  assertSafeTestDatabaseUrl(adminUrl, { allowAdminDb: true });
  const pgClient = new Client({ connectionString: adminUrl });
  await pgClient.connect();
  try {
    const existsRes = await pgClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [dbName],
    );
    if (existsRes.rowCount === 0) {
      await pgClient.query(
        `CREATE DATABASE "${dbName.replace(/"/g, '')}" WITH TEMPLATE template0 ENCODING 'UTF8'`,
      );
    }
  } finally {
    await pgClient.end();
  }
}

function resolveDatabaseUrl(dbTarget?: string): { targetUrl: string; createDb?: { adminUrl: string; dbName: string } } {
  const testBaseUrl = process.env.GARUDA_TEST_PG_BASE_URL;
  if (testBaseUrl) {
    if (dbTarget && (dbTarget.startsWith('postgres://') || dbTarget.startsWith('postgresql://'))) {
      const parsed = assertSafeTestDatabaseUrl(dbTarget);
      const dbName = parsed.pathname.replace(/^\/+/, '');
      return {
        targetUrl: dbTarget,
        createDb: { adminUrl: `${testBaseUrl}/postgres`, dbName },
      };
    }

    const dbName = deriveTestDatabaseName(dbTarget || 'default_test_db');
    const targetUrl = `${testBaseUrl}/${dbName}`;
    assertSafeTestDatabaseUrl(targetUrl);
    return {
      targetUrl,
      createDb: { adminUrl: `${testBaseUrl}/postgres`, dbName },
    };
  }

  if (process.env.VITEST) {
    if (!dbTarget || (!dbTarget.startsWith('postgres://') && !dbTarget.startsWith('postgresql://'))) {
      throw new Error(
        'UNSAFE_TEST_DATABASE_URL: Missing embedded Postgres test cluster URL (GARUDA_TEST_PG_BASE_URL).',
      );
    }
    assertSafeTestDatabaseUrl(dbTarget);
    return { targetUrl: dbTarget };
  }

  const resolvedUrl =
    dbTarget && (dbTarget.startsWith('postgres://') || dbTarget.startsWith('postgresql://'))
      ? dbTarget
      : process.env.DATABASE_URL;

  if (!resolvedUrl) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  return { targetUrl: resolvedUrl };
}

export async function initDatabaseClient(dbTarget?: string): Promise<PrismaClient> {
  const resolved = resolveDatabaseUrl(dbTarget);

  if (prismaInstance && activeDbUrl === resolved.targetUrl) {
    return prismaInstance;
  }

  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }

  if (resolved.createDb) {
    await ensurePostgresDatabaseExists(resolved.createDb.adminUrl, resolved.createDb.dbName);
  }

  activeDbUrl = resolved.targetUrl;
  process.env.DATABASE_URL = resolved.targetUrl;

  const client = new PrismaClient({
    datasources: {
      db: {
        url: resolved.targetUrl,
      },
    },
    log: [{ emit: 'event', level: 'error' }],
  });

  client.$on('error', (e) => {
    logger.error('Prisma error event', e);
  });

  await client.$connect();
  prismaInstance = client;
  logger.info('PostgreSQL database connected', {
    db: new URL(resolved.targetUrl).pathname.replace(/^\/+/, ''),
  });
  return client;
}

export function setDbClient(client: PrismaClient, url?: string): void {
  prismaInstance = client;
  if (url) {
    activeDbUrl = url;
  }
}

export function getDb(): PrismaClient {
  if (!prismaInstance) {
    throw new Error('Database client has not been initialized yet.');
  }
  return prismaInstance;
}

export async function disconnectDatabase(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
    activeDbUrl = null;
  }
}
