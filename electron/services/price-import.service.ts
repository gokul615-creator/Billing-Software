import { dialog } from 'electron';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import {
  BulkPriceImportPreviewDTO,
  BulkPriceInvalidRowDTO,
  BulkPriceMatchedRowDTO,
  BulkPriceUnmatchedRowDTO,
  BulkPriceUpdateResultDTO,
} from '../../shared/types/api';
import { rupeesToPaise, toPaiseNumber } from '../../shared/utils/currency';
import { GstMode } from '../../shared/utils/gst';
import { getDb } from '../database/client';
import { AppServiceError } from '../ipc/utils';

interface RawImportRow {
  rowNumber: number;
  cells: string[];
}

function parseCsvRows(text: string): string[][] {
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

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[()₹]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseExcelCellValue(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val).trim();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
  }
  return String(val).trim();
}

async function readSpreadsheetRows(filePath: string): Promise<RawImportRow[]> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.csv') {
    const text = fs.readFileSync(filePath, 'utf8');
    return parseCsvRows(text).map((cells, idx) => ({ rowNumber: idx + 1, cells }));
  }

  if (ext === '.xlsx') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      throw new AppServiceError('INVALID_FILE', 'The Excel workbook does not contain any worksheet.');
    }

    const rawRows: RawImportRow[] = [];
    worksheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
      const cells: string[] = [];
      const colCount = Math.max(excelRow.cellCount, excelRow.actualCellCount);
      for (let c = 1; c <= colCount; c++) {
        cells.push(parseExcelCellValue(excelRow.getCell(c).value));
      }
      if (cells.some((c) => c !== '')) {
        rawRows.push({ rowNumber, cells });
      }
    });
    return rawRows;
  }

  throw new AppServiceError(
    'UNSUPPORTED_FORMAT',
    'Unsupported file type. Select a .csv or .xlsx price list file.',
  );
}

function parsePriceCell(raw: string): { ok: true; valuePaise: number | null } | { ok: false; reason: string } {
  const trimmed = raw.trim().replace(/₹/g, '').replace(/,/g, '').trim();
  if (trimmed === '') {
    return { ok: true, valuePaise: null };
  }
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, reason: `Invalid price "${raw}"` };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return { ok: false, reason: `Price must be greater than zero ("${raw}")` };
  }
  const paise = rupeesToPaise(trimmed);
  if (paise <= 0) {
    return { ok: false, reason: `Price must be at least ₹0.01 ("${raw}")` };
  }
  return { ok: true, valuePaise: paise };
}

function parseGstModeCell(
  raw: string,
  fallback: GstMode,
): { ok: true; mode: GstMode } | { ok: false; reason: string } {
  const clean = raw.trim().toUpperCase();
  if (clean === '') return { ok: true, mode: fallback };
  if (clean === 'INCLUSIVE' || clean === 'INCL' || clean === 'INC') {
    return { ok: true, mode: 'INCLUSIVE' };
  }
  if (clean === 'EXCLUSIVE' || clean === 'EXCL' || clean === 'EXC') {
    return { ok: true, mode: 'EXCLUSIVE' };
  }
  return { ok: false, reason: `Invalid GST mode "${raw}" (use Inclusive or Exclusive)` };
}

function detectColumns(headerCells: string[]) {
  const normalized = headerCells.map(normalizeHeader);
  const findIdx = (candidates: string[], excludeTerms: string[] = []): number => {
    for (const cand of candidates) {
      const idx = normalized.findIndex(
        (h) => h === cand || (h.includes(cand) && !excludeTerms.some((ex) => h.includes(ex))),
      );
      if (idx !== -1) return idx;
    }
    return -1;
  };

  return {
    skuIdx: findIdx(['sku', 'product code', 'item code', 'code']),
    nameIdx: findIdx(['product name', 'item name', 'name']),
    wholesaleIdx: findIdx(
      ['wholesale price', 'wholesale rate', 'wholesale'],
      ['gst', 'mode', 'tax'],
    ),
    wholesaleModeIdx: findIdx(['wholesale gst mode', 'wholesale mode', 'wholesale tax mode']),
    retailIdx: findIdx(['retail price', 'retail rate', 'retail'], ['gst', 'mode', 'tax']),
    retailModeIdx: findIdx(['retail gst mode', 'retail mode', 'retail tax mode']),
  };
}

export const priceImportService = {
  async previewBulkImport(explicitFilePath?: string): Promise<BulkPriceImportPreviewDTO> {
    let targetPath = explicitFilePath?.trim();
    if (!targetPath) {
      const picked = await dialog.showOpenDialog({
        title: 'Import Retail & Wholesale Price List',
        filters: [
          { name: 'Spreadsheets (CSV / Excel)', extensions: ['csv', 'xlsx'] },
          { name: 'CSV Files', extensions: ['csv'] },
          { name: 'Excel Workbooks', extensions: ['xlsx'] },
        ],
        properties: ['openFile'],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return {
          filePath: null,
          fileName: '',
          totalRows: 0,
          matched: [],
          unmatched: [],
          invalid: [],
        };
      }
      targetPath = picked.filePaths[0];
    }

    if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
      throw new AppServiceError('NOT_FOUND', 'Selected price list file was not found.');
    }

    const rawRows = await readSpreadsheetRows(targetPath);
    if (rawRows.length < 2) {
      throw new AppServiceError(
        'EMPTY_FILE',
        'The selected file must contain a header row and at least one product row.',
      );
    }

    const cols = detectColumns(rawRows[0].cells);
    if (cols.skuIdx === -1) {
      throw new AppServiceError(
        'INVALID_HEADERS',
        'Missing required "Product Code" or "SKU" column in the header row.',
      );
    }
    if (cols.wholesaleIdx === -1 && cols.retailIdx === -1) {
      throw new AppServiceError(
        'INVALID_HEADERS',
        'Include at least one price column ("Retail Price" or "Wholesale Price").',
      );
    }

    const db = getDb();
    const products = await db.product.findMany({
      select: {
        id: true,
        sku: true,
        name: true,
        wholesalePricePaise: true,
        wholesaleGstMode: true,
        retailPricePaise: true,
        retailGstMode: true,
      },
    });
    const skuMap = new Map(products.map((p) => [p.sku.trim().toUpperCase(), p]));

    const matched: BulkPriceMatchedRowDTO[] = [];
    const unmatched: BulkPriceUnmatchedRowDTO[] = [];
    const invalid: BulkPriceInvalidRowDTO[] = [];
    const seenSkus = new Set<string>();

    const dataRows = rawRows.slice(1);
    for (const row of dataRows) {
      const getCell = (idx: number) => (idx >= 0 && idx < row.cells.length ? row.cells[idx] : '');
      const sku = getCell(cols.skuIdx).trim().toUpperCase();
      const productNameFromFile = getCell(cols.nameIdx).trim();
      const wholesaleRaw = getCell(cols.wholesaleIdx);
      const wholesaleModeRaw = getCell(cols.wholesaleModeIdx);
      const retailRaw = getCell(cols.retailIdx);
      const retailModeRaw = getCell(cols.retailModeIdx);

      if (!sku) {
        invalid.push({
          rowNumber: row.rowNumber,
          sku: '(blank)',
          reason: 'Missing product code / SKU',
        });
        continue;
      }

      if (seenSkus.has(sku)) {
        invalid.push({
          rowNumber: row.rowNumber,
          sku,
          reason: `Duplicate product code "${sku}" in import file`,
        });
        continue;
      }
      seenSkus.add(sku);

      const wholesaleParsed = parsePriceCell(wholesaleRaw);
      if (!wholesaleParsed.ok) {
        invalid.push({ rowNumber: row.rowNumber, sku, reason: `Wholesale: ${wholesaleParsed.reason}` });
        continue;
      }

      const retailParsed = parsePriceCell(retailRaw);
      if (!retailParsed.ok) {
        invalid.push({ rowNumber: row.rowNumber, sku, reason: `Retail: ${retailParsed.reason}` });
        continue;
      }

      if (wholesaleParsed.valuePaise === null && retailParsed.valuePaise === null) {
        invalid.push({
          rowNumber: row.rowNumber,
          sku,
          reason: 'Both Retail and Wholesale prices are blank on this row',
        });
        continue;
      }

      const product = skuMap.get(sku);
      if (!product) {
        unmatched.push({
          rowNumber: row.rowNumber,
          sku,
          productName: productNameFromFile,
          retailRaw,
          wholesaleRaw,
        });
        continue;
      }

      const oldWholesaleMode: GstMode =
        product.wholesaleGstMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';
      const oldRetailMode: GstMode =
        product.retailGstMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

      const wModeParsed = parseGstModeCell(wholesaleModeRaw, oldWholesaleMode);
      if (!wModeParsed.ok) {
        invalid.push({ rowNumber: row.rowNumber, sku, reason: `Wholesale: ${wModeParsed.reason}` });
        continue;
      }

      const rModeParsed = parseGstModeCell(retailModeRaw, oldRetailMode);
      if (!rModeParsed.ok) {
        invalid.push({ rowNumber: row.rowNumber, sku, reason: `Retail: ${rModeParsed.reason}` });
        continue;
      }

      const oldWholesalePaise =
        product.wholesalePricePaise !== null ? toPaiseNumber(product.wholesalePricePaise) : null;
      const oldRetailPaise =
        product.retailPricePaise !== null ? toPaiseNumber(product.retailPricePaise) : null;

      matched.push({
        rowNumber: row.rowNumber,
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        oldWholesalePaise,
        newWholesalePaise:
          wholesaleParsed.valuePaise !== null ? wholesaleParsed.valuePaise : oldWholesalePaise,
        oldWholesaleGstMode: oldWholesaleMode,
        newWholesaleGstMode: wModeParsed.mode,
        oldRetailPaise,
        newRetailPaise: retailParsed.valuePaise !== null ? retailParsed.valuePaise : oldRetailPaise,
        oldRetailGstMode: oldRetailMode,
        newRetailGstMode: rModeParsed.mode,
      });
    }

    return {
      filePath: targetPath,
      fileName: path.basename(targetPath),
      totalRows: dataRows.length,
      matched,
      unmatched,
      invalid,
    };
  },

  async applyBulkImport(
    input: {
      rows: Array<{
        productId: number;
        newWholesalePaise: number | null;
        newWholesaleGstMode: GstMode;
        newRetailPaise: number | null;
        newRetailGstMode: GstMode;
      }>;
    },
    actor?: { id: number; name: string },
  ): Promise<BulkPriceUpdateResultDTO> {
    const db = getDb();
    return db.$transaction(async (tx) => {
      let updatedCount = 0;
      let skippedCount = 0;

      for (const row of input.rows) {
        const existing = await tx.product.findUnique({ where: { id: row.productId } });
        if (!existing) {
          skippedCount++;
          continue;
        }
        const syncedSelling =
          row.newWholesalePaise ??
          row.newRetailPaise ??
          toPaiseNumber(existing.sellingPricePaise);

        await tx.product.update({
          where: { id: existing.id },
          data: {
            wholesalePricePaise:
              row.newWholesalePaise !== null ? BigInt(row.newWholesalePaise) : null,
            wholesaleGstMode: row.newWholesaleGstMode,
            retailPricePaise: row.newRetailPaise !== null ? BigInt(row.newRetailPaise) : null,
            retailGstMode: row.newRetailGstMode,
            sellingPricePaise: BigInt(syncedSelling),
            ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
          },
        });
        updatedCount++;
      }

      return { updatedCount, skippedCount };
    });
  },
};
