import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function resolvePgCtlPath(): string | null {
  const platformBin =
    process.platform === 'win32'
      ? path.resolve('node_modules', '@embedded-postgres', 'windows-x64', 'native', 'bin', 'pg_ctl.exe')
      : path.resolve('node_modules', 'embedded-postgres', 'native', 'bin', 'pg_ctl');
  return fs.existsSync(platformBin) ? platformBin : null;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function stopPgDataDir(pgDataDir: string, pgCtl: string | null): void {
  const pidFile = path.join(pgDataDir, 'postmaster.pid');
  if (!fs.existsSync(pidFile)) return;

  if (pgCtl) {
    try {
      execFileSync(pgCtl, ['-D', pgDataDir, 'stop', '-m', 'fast', '-t', '10'], {
        stdio: 'ignore',
      });
      return;
    } catch {
      try {
        execFileSync(pgCtl, ['-D', pgDataDir, 'stop', '-m', 'immediate', '-t', '5'], {
          stdio: 'ignore',
        });
        return;
      } catch {
        // Fallback to PID termination if stale
      }
    }
  }

  try {
    const firstLine = fs.readFileSync(pidFile, 'utf8').split(/\r?\n/)[0]?.trim();
    const pid = Number(firstLine);
    if (isPidAlive(pid)) {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // Ignore stale pid cleanup failure
  }
}

function cleanupStaleTestClusters(pgCtl: string | null): void {
  const tmpRoot = os.tmpdir();
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(tmpRoot, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('garuda-embpg-')) continue;
    const dirPath = path.join(tmpRoot, entry.name);
    const pgDataDir = path.join(dirPath, 'pgdata');
    const pidFile = path.join(pgDataDir, 'postmaster.pid');

    if (fs.existsSync(pidFile)) {
      try {
        const firstLine = fs.readFileSync(pidFile, 'utf8').split(/\r?\n/)[0]?.trim();
        const pid = Number(firstLine);
        if (isPidAlive(pid)) {
          // Stop any stuck previous test postgres instance left behind by a killed run
          stopPgDataDir(pgDataDir, pgCtl);
        }
      } catch {
        // Ignore read error
      }
    }

    try {
      fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {
      // Ignore locked folder from unrelated run
    }
  }
}

export default async function setupEmbeddedPostgres(): Promise<() => Promise<void>> {
  const pgCtl = resolvePgCtlPath();
  cleanupStaleTestClusters(pgCtl);

  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-embpg-'));
  const pgDataDir = path.join(rootDir, 'pgdata');
  const port = await getFreePort();
  const password = 'test_password';

  const cluster = new EmbeddedPostgres({
    databaseDir: pgDataDir,
    user: 'postgres',
    password,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: () => {},
  });

  let cleanedUp = false;
  const shutdown = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
      stopPgDataDir(pgDataDir, pgCtl);
    } catch {
      await cluster.stop().catch(() => {});
    }
    try {
      fs.rmSync(rootDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Best-effort cleanup
    }
  };

  const onSignal = () => {
    void shutdown().finally(() => process.exit(1));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    await cluster.initialise();
    await cluster.start();

    process.env.GARUDA_TEST_PG_BASE_URL = `postgresql://postgres:${password}@127.0.0.1:${port}`;
    process.env.GARUDA_TEST_PG_PORT = String(port);
    process.env.GARUDA_TEST_PG_DATA_DIR = pgDataDir;
    process.env.DATABASE_URL = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
    process.env.DIRECT_URL = process.env.DATABASE_URL;
  } catch (err) {
    await shutdown();
    throw err;
  }

  return async () => {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await shutdown();
  };
}
