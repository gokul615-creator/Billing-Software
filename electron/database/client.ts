import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger';

let prismaInstance: PrismaClient | null = null;
let activeDbPath: string | null = null;

export function buildSqliteUrl(dbPath: string): string {
  const normalized = dbPath.replace(/\\/g, '/');
  return `file:${normalized}`;
}

export async function configureSqlitePragmas(client: PrismaClient): Promise<void> {
  await client.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await client.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  await client.$executeRawUnsafe('PRAGMA foreign_keys = ON;');
  await client.$executeRawUnsafe('PRAGMA synchronous = NORMAL;');
}

export async function initDatabaseClient(dbPath: string): Promise<PrismaClient> {
  if (prismaInstance && activeDbPath === dbPath) {
    return prismaInstance;
  }

  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }

  activeDbPath = dbPath;
  process.env.DATABASE_URL = buildSqliteUrl(dbPath);

  const client = new PrismaClient({
    datasources: {
      db: {
        url: buildSqliteUrl(dbPath),
      },
    },
    log: [{ emit: 'event', level: 'error' }],
  });

  client.$on('error', (e) => {
    logger.error('Prisma error event', e);
  });

  await client.$connect();
  await configureSqlitePragmas(client);
  prismaInstance = client;
  logger.info('SQLite database connected', { dbPath });
  return client;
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
  }
}
