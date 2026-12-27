import 'dotenv/config';
import { disconnectDatabase, initDatabaseClient } from '../electron/database/client';
import { ensureDefaultSeedData } from '../electron/database/seed';
import { logger } from '../electron/utils/logger';
import { createApiApp } from './app';

async function bootstrapServer(): Promise<void> {
  const port = Number(process.env.PORT || 4000);
  const host = process.env.HOST || '0.0.0.0';

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL environment variable is required to start the API server.');
  }

  const prisma = await initDatabaseClient(process.env.DATABASE_URL);
  await ensureDefaultSeedData(prisma);

  const app = createApiApp();
  const server = app.listen(port, host, () => {
    logger.info('GARUDA PACKS API server listening', { host, port });
  });

  const gracefulShutdown = async (signal: string) => {
    logger.info('Shutting down GARUDA PACKS API server', { signal });
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.once('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.once('SIGTERM', () => void gracefulShutdown('SIGTERM'));
}

bootstrapServer().catch((err) => {
  logger.error('Fatal API server startup failure', err);
  process.exit(1);
});
