import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_WINDOW_STATE,
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  sanitizeWindowState,
  saveWindowState,
} from '../electron/utils/window-state';

describe('Window state persistence and bounds sanitization', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-win-state-'));
  const displays = [{ x: 0, y: 0, width: 1920, height: 1040 }];

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup
    }
  });

  it('enforces minimum dimensions and strips off-screen coordinates', () => {
    const tooSmall = sanitizeWindowState(
      { x: 100, y: 50, width: 800, height: 500, isMaximized: false },
      displays,
    );
    expect(tooSmall).toEqual({
      x: 100,
      y: 50,
      width: MIN_WINDOW_WIDTH,
      height: MIN_WINDOW_HEIGHT,
      isMaximized: false,
    });

    const offScreen = sanitizeWindowState(
      { x: 3500, y: 1200, width: 1400, height: 860, isMaximized: false },
      displays,
    );
    expect(offScreen).toEqual({
      width: 1400,
      height: 860,
      isMaximized: false,
    });
  });

  it('persists and restores window size, position, and maximized flag safely', () => {
    expect(loadWindowState(tempDir, displays)).toEqual(DEFAULT_WINDOW_STATE);

    saveWindowState(tempDir, {
      x: 140,
      y: 90,
      width: 1500,
      height: 900,
      isMaximized: true,
    });

    expect(loadWindowState(tempDir, displays)).toEqual({
      x: 140,
      y: 90,
      width: 1500,
      height: 900,
      isMaximized: true,
    });

    fs.writeFileSync(path.join(tempDir, 'window-state.json'), '{not-valid-json', 'utf8');
    expect(loadWindowState(tempDir, displays)).toEqual(DEFAULT_WINDOW_STATE);
  });
});
