import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { DesktopBridgeMissingScreen, hasDesktopBridge } from '../src/App';

describe('Preload bridge safety & missing window.api safeguard', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('keeps preload.ts sandbox-compatible (only runtime import is electron)', () => {
    const preloadSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'electron', 'preload.ts'),
      'utf8',
    );
    const runtimeImports = preloadSrc
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => (l.startsWith('import ') || l.includes('require(')) && !l.startsWith('import type '));

    expect(runtimeImports).toEqual(["import { contextBridge, ipcRenderer } from 'electron';"]);
    expect(preloadSrc).toContain("contextBridge.exposeInMainWorld('api'");
  });

  it('keeps main.ts preload resolution, preload-error logging, and sandbox security flags intact', () => {
    const mainSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'electron', 'main.ts'),
      'utf8',
    );
    expect(mainSrc).toContain('resolvePreloadPath');
    expect(mainSrc).toContain("on('preload-error'");
    expect(mainSrc).toContain('contextIsolation: true');
    expect(mainSrc).toContain('nodeIntegration: false');
    expect(mainSrc).toContain('sandbox: true');
  });

  it('safely detects missing window.api and renders clear desktop-app message instead of crashing', () => {
    (globalThis as { window?: unknown }).window = {};
    expect(hasDesktopBridge()).toBe(false);

    const html = renderToStaticMarkup(React.createElement(DesktopBridgeMissingScreen));
    expect(html).toContain('Please open GARUDA PACKS from the desktop app, not a web browser.');
    expect(html).not.toContain('Cannot read properties of undefined');
  });

  it('detects window.api.auth when preload exposes the bridge', () => {
    (globalThis as { window?: unknown }).window = {
      api: { auth: { getStatus: async () => ({ ok: true }) } },
    };
    expect(hasDesktopBridge()).toBe(true);
  });
});
