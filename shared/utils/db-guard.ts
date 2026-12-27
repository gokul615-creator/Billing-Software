import crypto from 'node:crypto';

const SAFE_TEST_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function assertSafeTestDatabaseUrl(
  rawUrl: string,
  options: { allowAdminDb?: boolean; expectedPort?: string } = {},
): URL {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('UNSAFE_TEST_DATABASE_URL: Missing test database URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('UNSAFE_TEST_DATABASE_URL: Invalid test database URL format.');
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(
      `UNSAFE_TEST_DATABASE_URL: Expected postgresql:// URL for tests, got "${parsed.protocol}".`,
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!SAFE_TEST_HOSTS.has(host)) {
    throw new Error(
      `UNSAFE_TEST_DATABASE_URL: Refusing to run tests against non-local host "${parsed.hostname}". Tests may only target localhost / 127.0.0.1 embedded Postgres.`,
    );
  }

  const expectedPort = options.expectedPort ?? process.env.GARUDA_TEST_PG_PORT;
  if (expectedPort && parsed.port !== expectedPort) {
    throw new Error(
      `UNSAFE_TEST_DATABASE_URL: Refusing port "${parsed.port || 'default'}"; expected embedded test Postgres port "${expectedPort}".`,
    );
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  const isValidTestDb = dbName.startsWith('test_') || (options.allowAdminDb && dbName === 'postgres');
  if (!isValidTestDb) {
    throw new Error(
      `UNSAFE_TEST_DATABASE_URL: Database name "${dbName}" must start with "test_" so tests stay isolated.`,
    );
  }

  return parsed;
}

export function deriveTestDatabaseName(seedKey: string): string {
  const hash = crypto.createHash('sha1').update(seedKey).digest('hex').slice(0, 14);
  return `test_${hash}`;
}
