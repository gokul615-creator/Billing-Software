import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { AppServiceError } from '../../shared/errors';

export interface RawSpreadsheetRow {
  rowNumber: number;
  cells: string[];
}

export function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

export function normalizeSpreadsheetHeader(h: string): string {
  return h
    .replace(/\u00A0/g, ' ')
    .toLowerCase()
    .replace(/[()₹?]/g, ' ')
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim();
}

export function parseExcelCellValue(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val).replace(/\u00A0/g, ' ').trim();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).replace(/\u00A0/g, ' ').trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.replace(/\u00A0/g, ' ').trim();
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText
        .map((r) => r.text)
        .join('')
        .replace(/\u00A0/g, ' ')
        .trim();
    }
  }
  return String(val).replace(/\u00A0/g, ' ').trim();
}

async function extractSpreadsheetRows(
  ext: string,
  content: { filePath?: string; buffer?: Buffer },
  preferredSheetNames: string[] = [],
): Promise<{
  ext: '.csv' | '.xlsx';
  sheetName: string;
  sheetNames: string[];
  rows: RawSpreadsheetRow[];
}> {
  if (ext === '.csv') {
    const text = content.buffer
      ? content.buffer.toString('utf8')
      : fs.readFileSync(content.filePath!, 'utf8');
    return {
      ext: '.csv',
      sheetName: 'CSV',
      sheetNames: ['CSV'],
      rows: parseCsvRows(text).map((cells, idx) => ({ rowNumber: idx + 1, cells })),
    };
  }

  if (ext === '.xlsx') {
    const workbook = new ExcelJS.Workbook();
    if (content.buffer) {
      await workbook.xlsx.load(content.buffer as unknown as ArrayBuffer);
    } else {
      await workbook.xlsx.readFile(content.filePath!);
    }
    if (workbook.worksheets.length === 0) {
      throw new AppServiceError('INVALID_FILE', 'The Excel workbook does not contain any worksheet.');
    }

    const sheetNames = workbook.worksheets.map((w) => w.name);
    let worksheet = workbook.worksheets[0];
    for (const pref of preferredSheetNames) {
      const match = workbook.worksheets.find(
        (w) => w.name.trim().toLowerCase() === pref.trim().toLowerCase(),
      );
      if (match) {
        worksheet = match;
        break;
      }
    }

    const rows: RawSpreadsheetRow[] = [];
    worksheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
      const cells: string[] = [];
      const colCount = Math.max(excelRow.cellCount, excelRow.actualCellCount);
      for (let c = 1; c <= colCount; c++) {
        cells.push(parseExcelCellValue(excelRow.getCell(c).value));
      }
      if (cells.some((c) => c !== '')) {
        rows.push({ rowNumber, cells });
      }
    });

    return {
      ext: '.xlsx',
      sheetName: worksheet.name,
      sheetNames,
      rows,
    };
  }

  throw new AppServiceError(
    'UNSUPPORTED_FORMAT',
    'Unsupported file type. Select a .csv or .xlsx file.',
  );
}

export async function readSpreadsheetData(
  filePath: string,
  preferredSheetNames: string[] = [],
): Promise<{
  ext: '.csv' | '.xlsx';
  sheetName: string;
  sheetNames: string[];
  rows: RawSpreadsheetRow[];
}> {
  const ext = path.extname(filePath).toLowerCase();
  return extractSpreadsheetRows(ext, { filePath }, preferredSheetNames);
}

export async function readSpreadsheetBuffer(
  buffer: Buffer,
  fileName: string,
  preferredSheetNames: string[] = [],
): Promise<{
  ext: '.csv' | '.xlsx';
  sheetName: string;
  sheetNames: string[];
  rows: RawSpreadsheetRow[];
}> {
  const ext = path.extname(fileName).toLowerCase();
  return extractSpreadsheetRows(ext, { buffer }, preferredSheetNames);
}
