import fs from 'node:fs';
import path from 'node:path';

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

export interface DisplayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_WINDOW_STATE: WindowBounds = {
  width: 1380,
  height: 880,
  isMaximized: false,
};

export const MIN_WINDOW_WIDTH = 1120;
export const MIN_WINDOW_HEIGHT = 720;

export function sanitizeWindowState(
  raw: Partial<WindowBounds> | null | undefined,
  displays: DisplayRect[],
): WindowBounds {
  const width =
    typeof raw?.width === 'number' && Number.isFinite(raw.width)
      ? Math.max(MIN_WINDOW_WIDTH, Math.round(raw.width))
      : DEFAULT_WINDOW_STATE.width;
  const height =
    typeof raw?.height === 'number' && Number.isFinite(raw.height)
      ? Math.max(MIN_WINDOW_HEIGHT, Math.round(raw.height))
      : DEFAULT_WINDOW_STATE.height;
  const isMaximized = Boolean(raw?.isMaximized);

  const hasValidCoords =
    typeof raw?.x === 'number' &&
    Number.isFinite(raw.x) &&
    typeof raw?.y === 'number' &&
    Number.isFinite(raw.y);

  if (!hasValidCoords || displays.length === 0) {
    return { width, height, isMaximized };
  }

  const x = Math.round(raw.x as number);
  const y = Math.round(raw.y as number);

  // Ensure at least a 120x80 region of the window stays visible on an active monitor
  const visibleOnDisplay = displays.some((d) => {
    const overlapW = Math.min(x + width, d.x + d.width) - Math.max(x, d.x);
    const overlapH = Math.min(y + height, d.y + d.height) - Math.max(y, d.y);
    return overlapW >= 120 && overlapH >= 80;
  });

  if (!visibleOnDisplay) {
    return { width, height, isMaximized };
  }

  return { x, y, width, height, isMaximized };
}

export function loadWindowState(userDataDir: string, displays: DisplayRect[]): WindowBounds {
  const filePath = path.join(userDataDir, 'window-state.json');
  try {
    if (!fs.existsSync(filePath)) {
      return { ...DEFAULT_WINDOW_STATE };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<WindowBounds>;
    return sanitizeWindowState(parsed, displays);
  } catch {
    return { ...DEFAULT_WINDOW_STATE };
  }
}

export function saveWindowState(userDataDir: string, state: WindowBounds): void {
  const filePath = path.join(userDataDir, 'window-state.json');
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Non-fatal: ignore write failures for non-critical UI preferences
  }
}
