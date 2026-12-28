import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { productCreateSchema, productUpdateSchema } from '../../shared/schemas';
import {
  ProductImportApplyResultDTO,
  ProductImportCategoryMapDTO,
  ProductImportHeldBackRowDTO,
  ProductImportInvalidRowDTO,
  ProductImportPreviewDTO,
  ProductImportPriceListRowDTO,
  ProductImportStandardValidRowDTO,
} from '../../shared/types/api';
import { buildCsvContent } from '../../shared/utils/csv';
import { paiseToDecimalString, toPaiseNumber } from '../../shared/utils/currency';
import { GstMode } from '../../shared/utils/gst';
import {
  buildProductDisplayName,
  DEFAULT_MIN_STOCK_MILLI,
  generateDeterministicSku,
  inferProductUnit,
  isForbiddenCategoryName,
  isValidGstSlabBps,
  mapSheetCategory,
  normalizeImportText,
  normalizeImportUnit,
  parseImportGstSlab,
  parseStrictQtyToMilli,
  parseStrictRupeesToPaise,
} from '../../shared/utils/product-import';
import { getDb } from '../database/client';
import { AppServiceError } from '../../shared/errors';
import {
  normalizeSpreadsheetHeader,
  RawSpreadsheetRow,
  readSpreadsheetBuffer,
  readSpreadsheetData,
} from '../utils/spreadsheet';

const TEMPLATE_HEADERS = [
  'Product code',
  'Product name',
  'Category',
  'Unit',
  'GST slab (%)',
  'Wholesale price (₹)',
  'Wholesale GST mode',
  'Retail price (₹)',
  'Retail GST mode',
  'Purchase price (₹)',
  'Opening stock',
  'Minimum stock alert',
  'HSN',
];

function parseGstModeCell(
  raw: string,
  fallback: GstMode,
): { ok: true; mode: GstMode } | { ok: false; reason: string } {
  const clean = normalizeImportText(raw).toUpperCase();
  if (clean === '') return { ok: true, mode: fallback };
  if (clean === 'INCLUSIVE' || clean === 'INCL' || clean === 'INC') {
    return { ok: true, mode: 'INCLUSIVE' };
  }
  if (clean === 'EXCLUSIVE' || clean === 'EXCL' || clean === 'EXC') {
    return { ok: true, mode: 'EXCLUSIVE' };
  }
  return { ok: false, reason: `Invalid GST mode "${raw}" (use Inclusive or Exclusive)` };
}

function findHeaderIndex(
  normalizedHeaders: string[],
  candidates: string[],
  excludeTerms: string[] = [],
): number {
  for (const cand of candidates) {
    const exactIdx = normalizedHeaders.findIndex((h) => h === cand);
    if (exactIdx !== -1) return exactIdx;
  }
  for (const cand of candidates) {
    const partialIdx = normalizedHeaders.findIndex(
      (h) => h.includes(cand) && !excludeTerms.some((ex) => h.includes(ex)),
    );
    if (partialIdx !== -1) return partialIdx;
  }
  return -1;
}

function isPriceListFormat(sheetName: string, headerCells: string[]): boolean {
  const normSheet = sheetName.trim().toLowerCase();
  const normHeaders = headerCells.map(normalizeSpreadsheetHeader);
  const hasProductSize = normHeaders.some(
    (h) => h === 'product / size' || h === 'product size',
  );
  const hasCheckCol = normHeaders.some((h) => h === 'check' || h === 'check?');
  const hasWholesale = normHeaders.some((h) => h.includes('wholesale price'));
  return (normSheet === 'price list' && hasProductSize) || (hasProductSize && hasWholesale && hasCheckCol);
}

function formatPriceListWarnings(purchasePaise: number, wholesalePaise: number, wholesaleRaw: string): string[] {
  const warnings: string[] = [];
  if (purchasePaise > 0) {
    if (wholesalePaise < purchasePaise) {
      warnings.push('Wholesale price is lower than purchase cost');
    } else {
      const marginPct = ((wholesalePaise - purchasePaise) * 100) / purchasePaise;
      if (marginPct > 150) {
        warnings.push(`Margin is ${Math.round(marginPct)}% (> 150%) — please verify`);
      }
    }
  }
  const cleanRaw = normalizeImportText(wholesaleRaw);
  const dotParts = cleanRaw.split('.');
  if (dotParts[1] && dotParts[1] !== '00' && dotParts[1] !== '50' && dotParts[1] !== '5') {
    warnings.push(`Unusual price precision (${cleanRaw})`);
  }
  return warnings;
}

function buildPriceListPreview(params: {
  filePath: string;
  fileName: string;
  rawRows: RawSpreadsheetRow[];
  existingProducts: Array<{
    id: number;
    sku: string;
    name: string;
    wholesalePricePaise: bigint | null;
    purchasePricePaise: bigint;
  }>;
  existingCategories: Array<{ id: number; name: string }>;
}): ProductImportPreviewDTO {
  const { filePath, fileName, rawRows, existingProducts, existingCategories } = params;
  const headerCells = rawRows[0].cells;
  const norm = headerCells.map(normalizeSpreadsheetHeader);

  const cols = {
    sr: findHeaderIndex(norm, ['sr', 's r', 'serial']),
    code: findHeaderIndex(norm, ['product code fill', 'product code', 'code']),
    category: findHeaderIndex(norm, ['category']),
    productSize: findHeaderIndex(norm, ['product / size', 'product size']),
    packQty: findHeaderIndex(norm, ['pack / qty as written', 'pack / qty', 'pack qty']),
    purchaseCost: findHeaderIndex(norm, ['buying unit cost'], ['total']),
    wholesalePrice: findHeaderIndex(norm, ['wholesale price gst included', 'wholesale price'], ['bracket', 'red']),
    checkFlag: findHeaderIndex(norm, ['check']),
    notes: findHeaderIndex(norm, ['notes', 'note']),
  };

  const missingHeaders: string[] = [];
  if (cols.sr === -1) missingHeaders.push('Sr');
  if (cols.category === -1) missingHeaders.push('Category');
  if (cols.productSize === -1) missingHeaders.push('Product / size');
  if (cols.purchaseCost === -1) missingHeaders.push('Buying unit cost (₹)');
  if (cols.wholesalePrice === -1) missingHeaders.push('Wholesale price (₹, GST included)');
  if (cols.checkFlag === -1) missingHeaders.push('Check?');
  if (cols.notes === -1) missingHeaders.push('Notes');

  if (missingHeaders.length > 0) {
    throw new AppServiceError(
      'INVALID_HEADERS',
      `Missing required Price List column(s): ${missingHeaders.join(', ')}`,
    );
  }

  const skuLookup = new Map(existingProducts.map((p) => [p.sku.trim().toUpperCase(), p]));
  const existingCatLower = new Set(existingCategories.map((c) => c.name.trim().toLowerCase()));

  const sheetSkus = new Set<string>();
  const sheetNames = new Set<string>();
  const categoryMapTracker = new Map<string, { target: string; count: number }>();

  const priceListRows: ProductImportPriceListRowDTO[] = [];
  const heldBackRows: ProductImportHeldBackRowDTO[] = [];
  const alreadyExistsRows: ProductImportPriceListRowDTO[] = [];
  const invalidRows: ProductImportInvalidRowDTO[] = [];

  const dataRows = rawRows.slice(1);
  for (const row of dataRows) {
    const get = (idx: number) => (idx >= 0 && idx < row.cells.length ? row.cells[idx] : '');
    const sr = normalizeImportText(get(cols.sr));
    const explicitCodeRaw = normalizeImportText(get(cols.code));
    const rawCategory = normalizeImportText(get(cols.category));
    const rawProductSize = normalizeImportText(get(cols.productSize));
    const packQty = normalizeImportText(get(cols.packQty));
    const purchaseRaw = normalizeImportText(get(cols.purchaseCost));
    const wholesaleRaw = normalizeImportText(get(cols.wholesalePrice));
    const checkVal = normalizeImportText(get(cols.checkFlag));
    const notes = normalizeImportText(get(cols.notes));

    // Ignore completely blank trailing rows
    if (!sr && !rawCategory && !rawProductSize && !wholesaleRaw) {
      continue;
    }

    const parsedWholesalePreview = parseStrictRupeesToPaise(wholesaleRaw, { allowZero: false });

    // Hold back any row where Check? column is non-empty
    if (checkVal !== '') {
      heldBackRows.push({
        rowNumber: row.rowNumber,
        sr,
        category: rawCategory,
        productSize: rawProductSize,
        wholesaleRaw,
        wholesalePaise: parsedWholesalePreview.ok ? parsedWholesalePreview.valuePaise : null,
        notes,
        reason: notes || `Flagged "${checkVal}" in sheet`,
      });
      continue;
    }

    // Clean row validations
    if (!rawProductSize) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: explicitCodeRaw || `(Sr ${sr || row.rowNumber})`,
        reason: 'Clean row is missing Product / size',
      });
      continue;
    }

    if (isForbiddenCategoryName(rawCategory)) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: explicitCodeRaw || `(Sr ${sr || row.rowNumber})`,
        name: rawProductSize,
        reason: `Category "${rawCategory || '(blank)'}" is invalid for import`,
      });
      continue;
    }

    if (!parsedWholesalePreview.ok) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: explicitCodeRaw || `(Sr ${sr || row.rowNumber})`,
        name: rawProductSize,
        reason: `Wholesale price: ${parsedWholesalePreview.reason}`,
      });
      continue;
    }
    if (parsedWholesalePreview.valuePaise === null || parsedWholesalePreview.valuePaise <= 0) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: explicitCodeRaw || `(Sr ${sr || row.rowNumber})`,
        name: rawProductSize,
        reason: 'Missing wholesale price on clean row',
      });
      continue;
    }

    const parsedPurchase = parseStrictRupeesToPaise(purchaseRaw, { allowZero: true });
    if (!parsedPurchase.ok) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: explicitCodeRaw || `(Sr ${sr || row.rowNumber})`,
        name: rawProductSize,
        reason: `Buying unit cost: ${parsedPurchase.reason}`,
      });
      continue;
    }
    const purchasePricePaise = parsedPurchase.valuePaise ?? 0;

    const targetCategory = mapSheetCategory(rawCategory);
    if (isForbiddenCategoryName(targetCategory)) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: explicitCodeRaw || `(Sr ${sr || row.rowNumber})`,
        name: rawProductSize,
        reason: `Mapped category "${targetCategory}" is not permitted`,
      });
      continue;
    }

    const name = buildProductDisplayName(rawCategory, rawProductSize, packQty, sheetNames);

    let sku: string;
    if (explicitCodeRaw) {
      const candidate = explicitCodeRaw.toUpperCase().replace(/\s+/g, '-');
      if (!/^[A-Z0-9-]+$/.test(candidate)) {
        invalidRows.push({
          rowNumber: row.rowNumber,
          sku: candidate,
          name,
          reason: `Product code "${explicitCodeRaw}" may only contain A-Z, 0-9, and -`,
        });
        continue;
      }
      if (sheetSkus.has(candidate)) {
        invalidRows.push({
          rowNumber: row.rowNumber,
          sku: candidate,
          name,
          isDuplicate: true,
          reason: `Duplicate product code "${candidate}" in file`,
        });
        continue;
      }
      sheetSkus.add(candidate);
      sku = candidate;
    } else {
      sku = generateDeterministicSku(rawCategory, rawProductSize, sheetSkus);
    }

    const unitInfo = inferProductUnit({ packRaw: packQty, notesRaw: notes });
    const warnings = formatPriceListWarnings(
      purchasePricePaise,
      parsedWholesalePreview.valuePaise,
      wholesaleRaw,
    );

    const catStats = categoryMapTracker.get(rawCategory) ?? { target: targetCategory, count: 0 };
    catStats.count += 1;
    categoryMapTracker.set(rawCategory, catStats);

    const existing = skuLookup.get(sku);
    if (existing) {
      alreadyExistsRows.push({
        rowNumber: row.rowNumber,
        sr,
        rawCategory,
        targetCategory,
        rawProductSize,
        packQty,
        notes,
        name: existing.name,
        sku: existing.sku,
        unit: unitInfo.unit,
        unitReason: unitInfo.reason,
        needsUnitConfirm: false,
        unitConfirmed: true,
        purchasePricePaise,
        wholesalePricePaise: parsedWholesalePreview.valuePaise,
        wholesaleGstMode: 'INCLUSIVE',
        retailPricePaise: null,
        status: 'ALREADY_EXISTS',
        existingProductId: existing.id,
        existingWholesalePaise:
          existing.wholesalePricePaise !== null ? toPaiseNumber(existing.wholesalePricePaise) : null,
        existingPurchasePricePaise: toPaiseNumber(existing.purchasePricePaise),
        warnings,
      });
      continue;
    }

    priceListRows.push({
      rowNumber: row.rowNumber,
      sr,
      rawCategory,
      targetCategory,
      rawProductSize,
      packQty,
      notes,
      name,
      sku,
      unit: unitInfo.unit,
      unitReason: unitInfo.reason,
      needsUnitConfirm: unitInfo.needsConfirm,
      unitConfirmed: !unitInfo.needsConfirm,
      purchasePricePaise,
      wholesalePricePaise: parsedWholesalePreview.valuePaise,
      wholesaleGstMode: 'INCLUSIVE',
      retailPricePaise: null,
      status: 'WILL_IMPORT',
      warnings,
    });
  }

  const categoryMappings: ProductImportCategoryMapDTO[] = Array.from(categoryMapTracker.entries())
    .map(([sourceLabel, info]) => ({
      sourceLabel,
      targetCategory: info.target,
      rowCount: info.count,
      alreadyExistsInDb: existingCatLower.has(info.target.trim().toLowerCase()),
    }))
    .sort((a, b) => a.sourceLabel.localeCompare(b.sourceLabel));

  const missingCategories = Array.from(
    new Set(
      categoryMappings
        .filter((m) => !m.alreadyExistsInDb)
        .map((m) => m.targetCategory),
    ),
  ).sort((a, b) => a.localeCompare(b));

  return {
    filePath,
    fileName,
    mode: 'PRICE_LIST',
    totalRows: dataRows.length,
    missingCategories,
    standardRows: [],
    priceListRows,
    heldBackRows,
    alreadyExistsRows,
    categoryMappings,
    invalidRows,
  };
}

function buildStandardProductPreview(params: {
  filePath: string;
  fileName: string;
  rawRows: RawSpreadsheetRow[];
  existingProducts: Array<{
    id: number;
    sku: string;
    name: string;
    hsnCode: string;
    unit: string;
    gstBps: number;
    minStockMilli: number;
    purchasePricePaise: bigint;
    wholesalePricePaise: bigint | null;
    wholesaleGstMode: string;
    retailPricePaise: bigint | null;
    retailGstMode: string;
    category: { name: string } | null;
  }>;
  existingCategories: Array<{ id: number; name: string }>;
}): ProductImportPreviewDTO {
  const { filePath, fileName, rawRows, existingProducts, existingCategories } = params;
  const norm = rawRows[0].cells.map(normalizeSpreadsheetHeader);

  const cols = {
    sku: findHeaderIndex(norm, ['product code', 'sku', 'item code', 'code']),
    name: findHeaderIndex(norm, ['product name', 'item name', 'name']),
    category: findHeaderIndex(norm, ['category', 'category name']),
    unit: findHeaderIndex(norm, ['unit', 'uom']),
    gstSlab: findHeaderIndex(norm, ['gst slab', 'gst rate', 'gst %', 'gst']),
    wholesalePrice: findHeaderIndex(
      norm,
      ['wholesale price', 'wholesale rate', 'wholesale'],
      ['gst', 'mode', 'tax'],
    ),
    wholesaleMode: findHeaderIndex(norm, ['wholesale gst mode', 'wholesale mode', 'wholesale tax mode']),
    retailPrice: findHeaderIndex(
      norm,
      ['retail price', 'retail rate', 'retail'],
      ['gst', 'mode', 'tax'],
    ),
    retailMode: findHeaderIndex(norm, ['retail gst mode', 'retail mode', 'retail tax mode']),
    purchasePrice: findHeaderIndex(norm, ['purchase/buying price', 'purchase price', 'buying price', 'cost price']),
    openingStock: findHeaderIndex(norm, ['opening stock', 'initial stock', 'stock']),
    minStock: findHeaderIndex(norm, ['minimum stock alert', 'minimum stock', 'min stock']),
    hsn: findHeaderIndex(norm, ['hsn', 'hsn code']),
  };

  const missingHeaders: string[] = [];
  if (cols.sku === -1) missingHeaders.push('Product code');
  if (cols.name === -1) missingHeaders.push('Product name');
  if (cols.unit === -1) missingHeaders.push('Unit');
  if (cols.gstSlab === -1) missingHeaders.push('GST slab (%)');
  if (cols.wholesalePrice === -1) missingHeaders.push('Wholesale price (₹)');

  if (missingHeaders.length > 0) {
    throw new AppServiceError(
      'INVALID_HEADERS',
      `Missing required column(s): ${missingHeaders.join(', ')}. Download the template for the exact columns.`,
    );
  }

  const skuLookup = new Map(existingProducts.map((p) => [p.sku.trim().toUpperCase(), p]));
  const existingCatLower = new Set(existingCategories.map((c) => c.name.trim().toLowerCase()));
  const seenSkus = new Set<string>();
  const missingCategorySet = new Set<string>();

  const standardRows: ProductImportStandardValidRowDTO[] = [];
  const invalidRows: ProductImportInvalidRowDTO[] = [];

  const dataRows = rawRows.slice(1);
  for (const row of dataRows) {
    const get = (idx: number) => (idx >= 0 && idx < row.cells.length ? row.cells[idx] : '');

    const rawSku = normalizeImportText(get(cols.sku)).toUpperCase();
    const name = normalizeImportText(get(cols.name));
    const categoryName = normalizeImportText(get(cols.category));
    const unitRaw = normalizeImportText(get(cols.unit));
    const gstRaw = normalizeImportText(get(cols.gstSlab));
    const wholesaleRaw = normalizeImportText(get(cols.wholesalePrice));
    const wholesaleModeRaw = normalizeImportText(get(cols.wholesaleMode));
    const retailRaw = normalizeImportText(get(cols.retailPrice));
    const retailModeRaw = normalizeImportText(get(cols.retailMode));
    const purchaseRaw = normalizeImportText(get(cols.purchasePrice));
    const openingRaw = normalizeImportText(get(cols.openingStock));
    const minStockRaw = normalizeImportText(get(cols.minStock));
    const hsnCode = normalizeImportText(get(cols.hsn));

    if (!rawSku) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: '(blank)',
        name: name || undefined,
        reason: 'Missing product code',
      });
      continue;
    }

    if (rawSku.length > 60) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: rawSku.slice(0, 60),
        name: name || undefined,
        reason: 'Product code exceeds 60 characters',
      });
      continue;
    }

    if (seenSkus.has(rawSku)) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        sku: rawSku,
        name: name || undefined,
        isDuplicate: true,
        reason: `Duplicate product code "${rawSku}" in import file`,
      });
      continue;
    }
    seenSkus.add(rawSku);

    if (!name) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, reason: 'Missing product name' });
      continue;
    }
    if (name.length > 150) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: 'Product name exceeds 150 characters' });
      continue;
    }

    const unitParsed = normalizeImportUnit(unitRaw);
    if (!unitParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: unitParsed.reason });
      continue;
    }

    const gstParsed = parseImportGstSlab(gstRaw);
    if (!gstParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: gstParsed.reason });
      continue;
    }

    const wholesaleParsed = parseStrictRupeesToPaise(wholesaleRaw, { allowZero: false });
    if (!wholesaleParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: `Wholesale: ${wholesaleParsed.reason}` });
      continue;
    }
    if (wholesaleParsed.valuePaise === null) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: 'Wholesale price is required' });
      continue;
    }

    const retailParsed = parseStrictRupeesToPaise(retailRaw, { allowZero: false });
    if (!retailParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: `Retail: ${retailParsed.reason}` });
      continue;
    }

    const purchaseParsed = parseStrictRupeesToPaise(purchaseRaw, { allowZero: true });
    if (!purchaseParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: `Purchase: ${purchaseParsed.reason}` });
      continue;
    }

    const openingParsed = parseStrictQtyToMilli(openingRaw, { defaultMilli: 0 });
    if (!openingParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: `Opening stock: ${openingParsed.reason}` });
      continue;
    }

    const minStockParsed = parseStrictQtyToMilli(minStockRaw, { defaultMilli: DEFAULT_MIN_STOCK_MILLI });
    if (!minStockParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: `Minimum stock: ${minStockParsed.reason}` });
      continue;
    }

    const existing = skuLookup.get(rawSku);
    const defaultWholesaleMode: GstMode =
      existing?.wholesaleGstMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';
    const defaultRetailMode: GstMode =
      existing?.retailGstMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

    const wModeParsed = parseGstModeCell(wholesaleModeRaw, defaultWholesaleMode);
    if (!wModeParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: `Wholesale: ${wModeParsed.reason}` });
      continue;
    }

    const rModeParsed = parseGstModeCell(retailModeRaw, defaultRetailMode);
    if (!rModeParsed.ok) {
      invalidRows.push({ rowNumber: row.rowNumber, sku: rawSku, name, reason: `Retail: ${rModeParsed.reason}` });
      continue;
    }

    if (categoryName && !existingCatLower.has(categoryName.toLowerCase())) {
      missingCategorySet.add(categoryName);
    }

    standardRows.push({
      rowNumber: row.rowNumber,
      action: existing ? 'UPDATE' : 'NEW',
      existingProductId: existing?.id,
      sku: existing ? existing.sku : rawSku,
      name,
      categoryName,
      unit: unitParsed.unit,
      gstBps: gstParsed.gstBps,
      wholesalePricePaise: wholesaleParsed.valuePaise,
      wholesaleGstMode: wModeParsed.mode,
      retailPricePaise: retailParsed.valuePaise,
      retailGstMode: rModeParsed.mode,
      purchasePricePaise: purchaseParsed.valuePaise ?? 0,
      openingStockMilli: existing ? 0 : openingParsed.valueMilli,
      minStockMilli: minStockParsed.valueMilli,
      hsnCode,
      ...(existing
        ? {
            oldValues: {
              name: existing.name,
              categoryName: existing.category?.name ?? null,
              unit: existing.unit,
              gstBps: existing.gstBps,
              wholesalePricePaise:
                existing.wholesalePricePaise !== null
                  ? toPaiseNumber(existing.wholesalePricePaise)
                  : null,
              wholesaleGstMode: defaultWholesaleMode,
              retailPricePaise:
                existing.retailPricePaise !== null
                  ? toPaiseNumber(existing.retailPricePaise)
                  : null,
              retailGstMode: defaultRetailMode,
              purchasePricePaise: toPaiseNumber(existing.purchasePricePaise),
              minStockMilli: existing.minStockMilli,
              hsnCode: existing.hsnCode,
            },
          }
        : {}),
    });
  }

  return {
    filePath,
    fileName,
    mode: 'STANDARD',
    totalRows: dataRows.length,
    missingCategories: Array.from(missingCategorySet).sort((a, b) => a.localeCompare(b)),
    standardRows,
    priceListRows: [],
    heldBackRows: [],
    alreadyExistsRows: [],
    categoryMappings: [],
    invalidRows,
  };
}

async function buildProductImportPreviewFromRaw(
  sheetName: string,
  rawRows: RawSpreadsheetRow[],
  fileName: string,
  filePath: string,
): Promise<ProductImportPreviewDTO> {
  if (rawRows.length < 2) {
    throw new AppServiceError(
      'EMPTY_FILE',
      'The selected file must contain a header row and at least one product row.',
    );
  }

  const db = getDb();
  const [existingProducts, existingCategories] = await Promise.all([
    db.product.findMany({
      include: { category: { select: { name: true } } },
    }),
    db.category.findMany({ select: { id: true, name: true } }),
  ]);

  if (isPriceListFormat(sheetName, rawRows[0].cells)) {
    return buildPriceListPreview({
      filePath,
      fileName,
      rawRows,
      existingProducts,
      existingCategories,
    });
  }

  return buildStandardProductPreview({
    filePath,
    fileName,
    rawRows,
    existingProducts,
    existingCategories,
  });
}

export const productImportService = {
  async buildImportTemplateBuffer(format: 'csv' | 'xlsx' = 'csv'): Promise<{
    buffer: Buffer;
    mimeType: string;
    fileName: string;
  }> {
    const ext = format === 'xlsx' ? 'xlsx' : 'csv';
    const fileName = `garuda-packs-product-import-template.${ext}`;

    if (ext === 'csv') {
      const content = buildCsvContent(TEMPLATE_HEADERS, []);
      return {
        buffer: Buffer.from(content, 'utf8'),
        mimeType: 'text/csv; charset=utf-8',
        fileName,
      };
    }

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Products');
    ws.addRow(TEMPLATE_HEADERS);
    ws.getRow(1).font = { bold: true };

    const guide = wb.addWorksheet('Instructions');
    guide.addRow(['Field', 'Allowed Values & Notes']);
    guide.addRow(['Product code', 'Required unique uppercase code (matched case-insensitively on update)']);
    guide.addRow(['Product name', 'Required (max 150 characters)']);
    guide.addRow(['Category', 'Optional; missing categories are created automatically upon confirm']);
    guide.addRow(['Unit', 'PCS, PACKET, PACK, BOX, BUNDLE, KG, GM, ROLL, DOZEN, SET, CARTON, LTR, MTR']);
    guide.addRow(['GST slab (%)', 'Required: 0, 5, 12, 18, or 28 only']);
    guide.addRow(['Wholesale price (₹)', 'Required: positive number with at most 2 decimal places (e.g. 280 or 17.50)']);
    guide.addRow(['Wholesale GST mode', 'Inclusive or Exclusive (defaults to Exclusive if blank)']);
    guide.addRow(['Retail price (₹)', 'Optional: leave blank so product shows "Retail price missing"']);
    guide.addRow(['Retail GST mode', 'Inclusive or Exclusive (defaults to Exclusive if blank)']);
    guide.addRow(['Purchase price (₹)', 'Optional buying cost in ₹ (at most 2 decimal places)']);
    guide.addRow(['Opening stock', 'Optional initial quantity for new products (creates opening stock movement)']);
    guide.addRow(['Minimum stock alert', 'Optional low-stock threshold (defaults to 5)']);
    guide.addRow(['HSN', 'Optional HSN code']);

    const arrayBuffer = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName,
    };
  },

  async downloadImportTemplate(format: 'csv' | 'xlsx' = 'csv'): Promise<{ filePath: string | null }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { dialog } = require('electron') as typeof import('electron');
    const ext = format === 'xlsx' ? 'xlsx' : 'csv';
    const result = await dialog.showSaveDialog({
      title: 'Save Product Import Template',
      defaultPath: `garuda-packs-product-import-template.${ext}`,
      filters:
        ext === 'xlsx'
          ? [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
          : [{ name: 'CSV Spreadsheet (UTF-8)', extensions: ['csv'] }],
    });

    if (result.canceled || !result.filePath) {
      return { filePath: null };
    }

    const { buffer } = await this.buildImportTemplateBuffer(ext);
    fs.writeFileSync(result.filePath, buffer);
    return { filePath: result.filePath };
  },

  async previewProductImportBuffer(
    buffer: Buffer,
    fileName: string,
  ): Promise<ProductImportPreviewDTO> {
    const { sheetName, rows: rawRows } = await readSpreadsheetBuffer(buffer, fileName, ['Price List']);
    return buildProductImportPreviewFromRaw(sheetName, rawRows, fileName, fileName);
  },

  async previewProductImport(explicitFilePath?: string): Promise<ProductImportPreviewDTO> {
    let targetPath = explicitFilePath?.trim();
    if (!targetPath) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { dialog } = require('electron') as typeof import('electron');
      const picked = await dialog.showOpenDialog({
        title: 'Import Products / Price List (CSV or Excel)',
        filters: [
          { name: 'Spreadsheets (CSV / Excel)', extensions: ['xlsx', 'csv'] },
          { name: 'Excel Workbooks', extensions: ['xlsx'] },
          { name: 'CSV Files', extensions: ['csv'] },
        ],
        properties: ['openFile'],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return {
          filePath: null,
          fileName: '',
          mode: 'STANDARD',
          totalRows: 0,
          missingCategories: [],
          standardRows: [],
          priceListRows: [],
          heldBackRows: [],
          alreadyExistsRows: [],
          categoryMappings: [],
          invalidRows: [],
        };
      }
      targetPath = picked.filePaths[0];
    }

    if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
      throw new AppServiceError('NOT_FOUND', 'Selected import file was not found.');
    }

    const { sheetName, rows: rawRows } = await readSpreadsheetData(targetPath, ['Price List']);
    return buildProductImportPreviewFromRaw(
      sheetName,
      rawRows,
      path.basename(targetPath),
      targetPath,
    );
  },

  async applyProductImport(
    input:
      | {
          mode: 'STANDARD';
          rows: ProductImportStandardValidRowDTO[];
        }
      | {
          mode: 'PRICE_LIST';
          gstBps: number;
          updateExistingPrices: boolean;
          rows: Array<{
            rowNumber: number;
            sku: string;
            name: string;
            rawCategory: string;
            targetCategory: string;
            unit: string;
            unitConfirmed: boolean;
            purchasePricePaise: number;
            wholesalePricePaise: number;
            status: 'WILL_IMPORT' | 'ALREADY_EXISTS';
            existingProductId?: number;
          }>;
        },
    actor?: { id: number; name: string },
  ): Promise<ProductImportApplyResultDTO> {
    const db = getDb();

    return db.$transaction(async (tx) => {
      const existingCats = await tx.category.findMany();
      const categoryIdByLower = new Map(
        existingCats.map((c) => [c.name.trim().toLowerCase(), c.id]),
      );
      const createdCategories: string[] = [];

      const ensureCategoryId = async (categoryName: string): Promise<number | null> => {
        const clean = normalizeImportText(categoryName);
        if (!clean) return null;
        if (isForbiddenCategoryName(clean)) {
          throw new AppServiceError(
            'VALIDATION_ERROR',
            `Forbidden category name "${clean}" cannot be created.`,
          );
        }
        const key = clean.toLowerCase();
        const existingId = categoryIdByLower.get(key);
        if (existingId !== undefined) return existingId;

        const created = await tx.category.create({
          data: { name: clean, description: '' },
        });
        categoryIdByLower.set(key, created.id);
        createdCategories.push(created.name);
        return created.id;
      };

      if (input.mode === 'STANDARD') {
        let createdCount = 0;
        let updatedCount = 0;
        let openingMovementsCount = 0;
        const fileSkuSet = new Set<string>();

        for (const row of input.rows) {
          const skuUpper = normalizeImportText(row.sku).toUpperCase();
          if (fileSkuSet.has(skuUpper)) {
            throw new AppServiceError(
              'DUPLICATE_SKU',
              `Duplicate product code "${skuUpper}" in import batch.`,
            );
          }
          fileSkuSet.add(skuUpper);

          const categoryId = await ensureCategoryId(row.categoryName);
          const existing = await tx.product.findFirst({
            where: { sku: skuUpper },
          });

          if (!existing) {
            const validated = productCreateSchema.safeParse({
              name: row.name,
              sku: skuUpper,
              barcode: '',
              hsnCode: row.hsnCode,
              description: '',
              categoryId,
              unit: row.unit.toUpperCase(),
              purchasePricePaise: row.purchasePricePaise,
              sellingPricePaise: row.wholesalePricePaise,
              wholesalePricePaise: row.wholesalePricePaise,
              wholesaleGstMode: row.wholesaleGstMode,
              retailPricePaise: row.retailPricePaise,
              retailGstMode: row.retailGstMode,
              mrpPaise: null,
              gstBps: row.gstBps,
              stockMilli: row.openingStockMilli,
              minStockMilli: row.minStockMilli,
            });
            if (!validated.success) {
              throw new AppServiceError(
                'VALIDATION_ERROR',
                `Row ${row.rowNumber} (${skuUpper}): ${validated.error.issues[0]?.message || 'Invalid product data'}`,
              );
            }

            const created = await tx.product.create({
              data: {
                name: validated.data.name,
                sku: validated.data.sku.toUpperCase(),
                barcode: '',
                hsnCode: validated.data.hsnCode,
                description: '',
                categoryId: validated.data.categoryId ?? null,
                unit: validated.data.unit.toUpperCase(),
                purchasePricePaise: BigInt(validated.data.purchasePricePaise),
                sellingPricePaise: BigInt(validated.data.wholesalePricePaise ?? validated.data.retailPricePaise ?? 0),
                wholesalePricePaise:
                  validated.data.wholesalePricePaise !== null &&
                  validated.data.wholesalePricePaise !== undefined
                    ? BigInt(validated.data.wholesalePricePaise)
                    : null,
                wholesaleGstMode: validated.data.wholesaleGstMode,
                retailPricePaise:
                  validated.data.retailPricePaise !== null &&
                  validated.data.retailPricePaise !== undefined
                    ? BigInt(validated.data.retailPricePaise)
                    : null,
                retailGstMode: validated.data.retailGstMode,
                mrpPaise: null,
                gstBps: validated.data.gstBps,
                stockMilli: validated.data.stockMilli,
                minStockMilli: validated.data.minStockMilli,
                createdByUserId: actor?.id ?? null,
                updatedByUserId: actor?.id ?? null,
                createdByName: actor?.name ?? '',
                updatedByName: actor?.name ?? '',
              },
            });

            if (validated.data.stockMilli > 0) {
              await tx.stockMovement.create({
                data: {
                  productId: created.id,
                  movementType: 'OPENING_STOCK',
                  qtyChangeMilli: validated.data.stockMilli,
                  beforeMilli: 0,
                  afterMilli: validated.data.stockMilli,
                  unitCostPaise: BigInt(validated.data.purchasePricePaise),
                  referenceType: 'OPENING',
                  referenceId: created.id,
                  referenceNumber: created.sku,
                  reason: 'Opening stock',
                },
              });
              openingMovementsCount++;
            }

            createdCount++;
          } else {
            const validated = productUpdateSchema.safeParse({
              id: existing.id,
              name: row.name,
              sku: existing.sku,
              barcode: existing.barcode,
              hsnCode: row.hsnCode || existing.hsnCode,
              description: existing.description,
              categoryId: categoryId ?? existing.categoryId,
              unit: row.unit.toUpperCase(),
              purchasePricePaise: row.purchasePricePaise,
              sellingPricePaise: row.wholesalePricePaise,
              wholesalePricePaise: row.wholesalePricePaise,
              wholesaleGstMode: row.wholesaleGstMode,
              retailPricePaise: row.retailPricePaise,
              retailGstMode: row.retailGstMode,
              mrpPaise: existing.mrpPaise !== null ? toPaiseNumber(existing.mrpPaise) : null,
              gstBps: row.gstBps,
              minStockMilli: row.minStockMilli,
              isActive: existing.isActive,
            });
            if (!validated.success) {
              throw new AppServiceError(
                'VALIDATION_ERROR',
                `Row ${row.rowNumber} (${skuUpper}): ${validated.error.issues[0]?.message || 'Invalid update data'}`,
              );
            }

            await tx.product.update({
              where: { id: existing.id },
              data: {
                name: validated.data.name,
                categoryId: validated.data.categoryId ?? null,
                unit: validated.data.unit.toUpperCase(),
                gstBps: validated.data.gstBps,
                purchasePricePaise: BigInt(validated.data.purchasePricePaise),
                sellingPricePaise: BigInt(validated.data.wholesalePricePaise ?? validated.data.retailPricePaise ?? 0),
                wholesalePricePaise:
                  validated.data.wholesalePricePaise !== null &&
                  validated.data.wholesalePricePaise !== undefined
                    ? BigInt(validated.data.wholesalePricePaise)
                    : null,
                wholesaleGstMode: validated.data.wholesaleGstMode,
                retailPricePaise:
                  validated.data.retailPricePaise !== null &&
                  validated.data.retailPricePaise !== undefined
                    ? BigInt(validated.data.retailPricePaise)
                    : null,
                retailGstMode: validated.data.retailGstMode,
                minStockMilli: validated.data.minStockMilli,
                hsnCode: validated.data.hsnCode,
                ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
              },
            });
            updatedCount++;
          }
        }

        return {
          mode: 'STANDARD',
          createdCount,
          updatedCount,
          skippedCount: 0,
          categoriesCreatedCount: createdCategories.length,
          openingMovementsCount,
          createdCategories,
        };
      }

      // PRICE_LIST mode
      if (!isValidGstSlabBps(input.gstBps)) {
        throw new AppServiceError(
          'VALIDATION_ERROR',
          'Select a valid GST slab before importing the price list.',
        );
      }

      const unconfirmed = input.rows.filter((r) => !r.unitConfirmed);
      if (unconfirmed.length > 0) {
        throw new AppServiceError(
          'VALIDATION_ERROR',
          `${unconfirmed.length} row(s) have unconfirmed ambiguous units. Confirm all units before importing.`,
        );
      }

      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const seenSkus = new Set<string>();

      for (const row of input.rows) {
        const skuUpper = normalizeImportText(row.sku).toUpperCase();
        if (seenSkus.has(skuUpper)) {
          throw new AppServiceError(
            'DUPLICATE_SKU',
            `Duplicate product code "${skuUpper}" in import confirmation.`,
          );
        }
        seenSkus.add(skuUpper);

        const existing = await tx.product.findFirst({ where: { sku: skuUpper } });
        if (existing) {
          if (!input.updateExistingPrices) {
            skippedCount++;
            continue;
          }
          // Explicit opt-in price update only — never modifies stock, retail price, or manual edits
          await tx.product.update({
            where: { id: existing.id },
            data: {
              purchasePricePaise: BigInt(row.purchasePricePaise),
              wholesalePricePaise: BigInt(row.wholesalePricePaise),
              wholesaleGstMode: 'INCLUSIVE',
              sellingPricePaise: BigInt(row.wholesalePricePaise),
              ...(actor ? { updatedByUserId: actor.id, updatedByName: actor.name } : {}),
            },
          });
          updatedCount++;
          continue;
        }

        const categoryId = await ensureCategoryId(row.targetCategory);
        const unitNormalized = normalizeImportUnit(row.unit);
        if (!unitNormalized.ok) {
          throw new AppServiceError('VALIDATION_ERROR', `Row ${row.rowNumber} (${skuUpper}): ${unitNormalized.reason}`);
        }

        const validated = productCreateSchema.safeParse({
          name: normalizeImportText(row.name),
          sku: skuUpper,
          barcode: '',
          hsnCode: '',
          description: '',
          categoryId,
          unit: unitNormalized.unit,
          purchasePricePaise: row.purchasePricePaise,
          sellingPricePaise: row.wholesalePricePaise,
          wholesalePricePaise: row.wholesalePricePaise,
          wholesaleGstMode: 'INCLUSIVE',
          retailPricePaise: null,
          retailGstMode: 'EXCLUSIVE',
          mrpPaise: null,
          gstBps: input.gstBps,
          stockMilli: 0,
          minStockMilli: DEFAULT_MIN_STOCK_MILLI,
        });

        if (!validated.success) {
          throw new AppServiceError(
            'VALIDATION_ERROR',
            `Row ${row.rowNumber} (${skuUpper}): ${validated.error.issues[0]?.message || 'Invalid product data'}`,
          );
        }

        await tx.product.create({
          data: {
            name: validated.data.name,
            sku: validated.data.sku.toUpperCase(),
            barcode: '',
            hsnCode: '',
            description: '',
            categoryId: validated.data.categoryId ?? null,
            unit: validated.data.unit,
            purchasePricePaise: BigInt(validated.data.purchasePricePaise),
            sellingPricePaise: BigInt(row.wholesalePricePaise),
            wholesalePricePaise: BigInt(row.wholesalePricePaise),
            wholesaleGstMode: 'INCLUSIVE',
            retailPricePaise: null,
            retailGstMode: 'EXCLUSIVE',
            mrpPaise: null,
            gstBps: input.gstBps,
            stockMilli: 0,
            minStockMilli: DEFAULT_MIN_STOCK_MILLI,
            createdByUserId: actor?.id ?? null,
            updatedByUserId: actor?.id ?? null,
            createdByName: actor?.name ?? '',
            updatedByName: actor?.name ?? '',
          },
        });
        createdCount++;
      }

      return {
        mode: 'PRICE_LIST',
        createdCount,
        updatedCount,
        skippedCount,
        categoriesCreatedCount: createdCategories.length,
        openingMovementsCount: 0,
        createdCategories,
      };
    });
  },

  buildHeldBackCsvText(input: {
    rows: Array<{
      sr: string;
      category: string;
      productSize: string;
      wholesaleRaw: string;
      wholesalePaise: number | null;
      notes: string;
    }>;
  }): string {
    const headers = ['Sr', 'Category', 'Product / size', 'Wholesale price (INR)', 'Notes'];
    const csvRows = input.rows.map((r) => [
      r.sr,
      r.category,
      r.productSize,
      r.wholesalePaise !== null ? paiseToDecimalString(r.wholesalePaise) : r.wholesaleRaw,
      r.notes,
    ]);
    return buildCsvContent(headers, csvRows);
  },

  async exportHeldBackCsv(input: {
    rows: Array<{
      sr: string;
      category: string;
      productSize: string;
      wholesaleRaw: string;
      wholesalePaise: number | null;
      notes: string;
    }>;
  }): Promise<{ filePath: string | null }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { dialog } = require('electron') as typeof import('electron');
    const result = await dialog.showSaveDialog({
      title: 'Download Held-Back (CHECK) Rows CSV',
      defaultPath: 'garuda-packs-held-back-rows.csv',
      filters: [{ name: 'CSV Spreadsheet (UTF-8)', extensions: ['csv'] }],
    });

    if (result.canceled || !result.filePath) {
      return { filePath: null };
    }

    const csvText = this.buildHeldBackCsvText(input);
    fs.writeFileSync(result.filePath, csvText, 'utf8');
    return { filePath: result.filePath };
  },
};
