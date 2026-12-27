import { BrowserWindow, dialog } from 'electron';
import fs from 'node:fs';

export async function renderHtmlInOffscreenWindow(html: string): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return win;
}

export async function printHtmlWithSystemDialog(html: string): Promise<{ printed: boolean }> {
  const win = await renderHtmlInOffscreenWindow(html);
  try {
    const printed = await new Promise<boolean>((resolve) => {
      win.webContents.print({ silent: false, printBackground: true }, (success) => {
        resolve(success);
      });
    });
    return { printed };
  } finally {
    if (!win.isDestroyed()) win.close();
  }
}

export async function saveHtmlAsPdfWithDialog(input: {
  defaultFileName: string;
  title: string;
  html: string;
}): Promise<{ filePath: string | null }> {
  const result = await dialog.showSaveDialog({
    title: input.title,
    defaultPath: input.defaultFileName,
    filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
  });

  if (result.canceled || !result.filePath) {
    return { filePath: null };
  }

  const win = await renderHtmlInOffscreenWindow(input.html);
  try {
    const pdfBuffer = await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    fs.writeFileSync(result.filePath, pdfBuffer);
    return { filePath: result.filePath };
  } finally {
    if (!win.isDestroyed()) win.close();
  }
}
