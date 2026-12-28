import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_API_BASE_URL =
  process.env.GARUDA_DEFAULT_API_URL || 'https://garuda-packs-api.onrender.com';

export function validateApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Server URL cannot be empty.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid URL (for example https://api.example.com).');
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (parsed.protocol !== 'https:' && !(isLocalHost && parsed.protocol === 'http:')) {
    throw new Error('Remote servers must use HTTPS (http:// is allowed only for localhost).');
  }

  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function getApiConfigFilePath(userDataDir: string): string {
  return path.join(userDataDir, 'api-config.json');
}

export function resolveApiBaseUrl(userDataDir: string): {
  apiBaseUrl: string;
  source: 'env' | 'userData' | 'default';
} {
  const envUrl = process.env.GARUDA_API_URL?.trim();
  if (envUrl) {
    try {
      return { apiBaseUrl: validateApiBaseUrl(envUrl), source: 'env' };
    } catch {
      // Fallback cleanly if malformed env URL
    }
  }

  const cfgPath = getApiConfigFilePath(userDataDir);
  if (fs.existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiBaseUrl?: string };
      if (parsed.apiBaseUrl) {
        return { apiBaseUrl: validateApiBaseUrl(parsed.apiBaseUrl), source: 'userData' };
      }
    } catch {
      // Ignore corrupt config file and use default
    }
  }

  return { apiBaseUrl: validateApiBaseUrl(DEFAULT_API_BASE_URL), source: 'default' };
}

export function saveApiBaseUrl(userDataDir: string, nextUrl: string): string {
  const validated = validateApiBaseUrl(nextUrl);
  const cfgPath = getApiConfigFilePath(userDataDir);
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify({ apiBaseUrl: validated }, null, 2), 'utf8');
  return validated;
}

function getTokenFilePath(userDataDir: string): string {
  return path.join(userDataDir, 'session.bin');
}

export function loadDesktopSessionToken(userDataDir: string): string | null {
  const filePath = getTokenFilePath(userDataDir);
  if (!fs.existsSync(filePath)) return null;
  if (!safeStorage.isEncryptionAvailable()) return null;
  try {
    const encrypted = fs.readFileSync(filePath);
    return safeStorage.decryptString(encrypted);
  } catch {
    return null;
  }
}

export function saveDesktopSessionToken(userDataDir: string, rawToken: string | null): void {
  const filePath = getTokenFilePath(userDataDir);
  if (!rawToken) {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    return;
  }

  if (!safeStorage.isEncryptionAvailable()) {
    // Never write plaintext session tokens to disk
    return;
  }

  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, safeStorage.encryptString(rawToken));
  } catch {
    // ignore disk failure; memory token remains active
  }
}
