import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { copySqliteToPostgres } from '../server/migration/sqlite-to-postgres';

async function main(): Promise<void> {
  const sqlitePath = process.argv[2];
  const clearTarget = process.argv.includes('--clear');
  const dryRun = process.argv.includes('--dry-run');
  const targetUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;

  if (!sqlitePath) {
    console.error('Usage: node dist-server/scripts/copy-sqlite-to-postgres.js <path-to-copy.db> [--dry-run] [--clear]');
    process.exit(1);
  }
  if (!targetUrl) {
    console.error('Missing DIRECT_URL or DATABASE_URL environment variable.');
    process.exit(1);
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: targetUrl } },
  });

  try {
    await prisma.$connect();
    const report = await copySqliteToPostgres({
      sqlitePath,
      prisma,
      clearTargetBeforeCopy: clearTarget,
      dryRun,
    });
    console.log(JSON.stringify(report, null, 2));
    if (!report.dryRun && (!report.allCountsMatch || !report.allMoneySumsMatch || !report.sequencesVerified)) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
