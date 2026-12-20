import { GST_RATE_SLABS, PRODUCT_UNITS } from '../constants/gst';
import { QTY_SCALE } from './quantity';

export const ALLOWED_IMPORT_GST_PERCENTS = [0, 5, 12, 18, 28] as const;
export const MAX_UNIT_PRICE_RUPEES = 10_000_000; // ₹1,00,00,000 cap to reject absurd/overflow inputs
export const MAX_SKU_LENGTH = 60;
export const DEFAULT_MIN_STOCK_MILLI = 5000;

export function normalizeImportText(raw: string | null | undefined): string {
  return (raw ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Exact integer conversion from rupee text to paise (zero floating-point arithmetic).
 * Rejects negative numbers, non-numeric text, absurdly large values, and > 2 decimal digits.
 */
export function parseStrictRupeesToPaise(
  raw: string,
  options: { allowZero?: boolean; maxRupees?: number } = {},
): { ok: true; valuePaise: number | null } | { ok: false; reason: string } {
  const { allowZero = false, maxRupees = MAX_UNIT_PRICE_RUPEES } = options;
  const cleaned = normalizeImportText(raw).replace(/₹/g, '').replace(/,/g, '').replace(/\s+/g, '');
  if (cleaned === '') {
    return { ok: true, valuePaise: null };
  }

  if (cleaned.startsWith('-')) {
    return { ok: false, reason: `Negative amount is not allowed ("${raw}")` };
  }

  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    return { ok: false, reason: `Invalid numeric amount ("${raw}")` };
  }

  const [wholeStr, fracStr = ''] = cleaned.split('.');
  if (fracStr.length > 2) {
    return {
      ok: false,
      reason: `More than 2 decimal places is not allowed ("${raw}")`,
    };
  }

  // Strip leading zeros safely before length check
  const trimmedWhole = wholeStr.replace(/^0+(?=\d)/, '') || '0';
  if (trimmedWhole.length > 10) {
    return { ok: false, reason: `Amount is too large ("${raw}")` };
  }

  const whole = Number(trimmedWhole);
  const frac = Number((fracStr + '00').slice(0, 2));
  const paise = whole * 100 + frac;

  if (!Number.isSafeInteger(paise) || paise > maxRupees * 100) {
    return { ok: false, reason: `Amount exceeds allowed limit ("${raw}")` };
  }

  if (!allowZero && paise <= 0) {
    return { ok: false, reason: `Amount must be greater than zero ("${raw}")` };
  }

  return { ok: true, valuePaise: paise };
}

/**
 * Exact integer conversion from quantity text to milli-units (scale 1000).
 * Rejects negative values, non-numeric text, > 3 decimals, and values above 1,000,000 units.
 */
export function parseStrictQtyToMilli(
  raw: string,
  options: { defaultMilli?: number } = {},
): { ok: true; valueMilli: number } | { ok: false; reason: string } {
  const cleaned = normalizeImportText(raw).replace(/,/g, '').replace(/\s+/g, '');
  if (cleaned === '') {
    return { ok: true, valueMilli: options.defaultMilli ?? 0 };
  }

  if (cleaned.startsWith('-')) {
    return { ok: false, reason: `Negative quantity is not allowed ("${raw}")` };
  }

  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    return { ok: false, reason: `Invalid quantity ("${raw}")` };
  }

  const [wholeStr, fracStr = ''] = cleaned.split('.');
  if (fracStr.length > 3) {
    return { ok: false, reason: `Quantity cannot have more than 3 decimal places ("${raw}")` };
  }

  const trimmedWhole = wholeStr.replace(/^0+(?=\d)/, '') || '0';
  if (trimmedWhole.length > 7) {
    return { ok: false, reason: `Quantity is too large ("${raw}")` };
  }

  const milli = Number(trimmedWhole) * QTY_SCALE + Number((fracStr + '000').slice(0, 3));
  if (!Number.isSafeInteger(milli) || milli > 1_000_000_000) {
    return { ok: false, reason: `Quantity exceeds allowed limit ("${raw}")` };
  }

  return { ok: true, valueMilli: milli };
}

export function parseImportGstSlab(
  raw: string,
): { ok: true; gstBps: number } | { ok: false; reason: string } {
  const cleaned = normalizeImportText(raw).replace(/%/g, '').trim();
  if (cleaned === '') {
    return { ok: false, reason: 'Missing GST slab (%)' };
  }
  if (!/^\d+(?:\.0+)?$/.test(cleaned)) {
    return {
      ok: false,
      reason: `Invalid GST slab "${raw}" (allowed: 0, 5, 12, 18, 28)`,
    };
  }
  const pct = Number(cleaned);
  if (!(ALLOWED_IMPORT_GST_PERCENTS as readonly number[]).includes(pct)) {
    return {
      ok: false,
      reason: `Unsupported GST slab "${raw}" (allowed: 0, 5, 12, 18, 28)`,
    };
  }
  return { ok: true, gstBps: pct * 100 };
}

export function isValidGstSlabBps(bps: number): boolean {
  return GST_RATE_SLABS.some((s) => s.bps === bps);
}

const STANDARD_UNIT_SET = new Set<string>(PRODUCT_UNITS);

export function normalizeImportUnit(
  raw: string,
): { ok: true; unit: string } | { ok: false; reason: string } {
  const cleaned = normalizeImportText(raw).toUpperCase();
  if (!cleaned) {
    return { ok: false, reason: 'Missing unit' };
  }
  const aliasMap: Record<string, string> = {
    PC: 'PCS',
    PIECE: 'PCS',
    PIECES: 'PCS',
    PKT: 'PACKET',
    PACKETS: 'PACKET',
    PACKS: 'PACK',
    BUNDLES: 'BUNDLE',
    BOXES: 'BOX',
    KGS: 'KG',
    KILOGRAM: 'KG',
    KILOGRAMS: 'KG',
    ROLLS: 'ROLL',
    GMS: 'GM',
    GRAM: 'GM',
    GRAMS: 'GM',
  };
  const mapped = aliasMap[cleaned] ?? cleaned;
  if (mapped.length > 30) {
    return { ok: false, reason: 'Unit exceeds 30 characters' };
  }
  if (!STANDARD_UNIT_SET.has(mapped) && !/^[A-Z0-9][A-Z0-9 /-]{0,29}$/.test(mapped)) {
    return { ok: false, reason: `Invalid unit "${raw}"` };
  }
  return { ok: true, unit: mapped };
}

// ---------- GARUDA PACKS Price List Helpers (Sections 6, 7, 8) ----------

export function isForbiddenCategoryName(name: string): boolean {
  const lower = normalizeImportText(name).toLowerCase();
  return lower === '' || lower === 'unlabelled' || lower.includes('(heading unreadable)');
}

function toTitleCaseCategory(text: string): string {
  const upperPreserve = new Set(['PP', 'CP', 'BOPP', 'HDPE', 'LDPE', 'PET']);
  return text
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (word === '/' || word === '-' || word === '&') return word;
      const upper = word.toUpperCase();
      if (upperPreserve.has(upper)) return upper;
      if (/^\d/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

export function mapSheetCategory(rawCategory: string): string {
  const clean = normalizeImportText(rawCategory);
  if (!clean) return '';
  const lower = clean.toLowerCase();

  if (lower.startsWith('areca plate')) {
    return 'Areca Plates';
  }
  if (lower === 'tin - square' || lower === 'tin - round' || lower === 'tin - rectangle') {
    return 'Baking Tins';
  }
  if (lower === 'brownie tin') {
    return 'Brownie Tins';
  }
  if (lower === 'bread mould') {
    return 'Bread Moulds';
  }
  if (lower === 'couverture chocolate' || lower === 'chocolate compound') {
    return 'Chocolate';
  }

  return toTitleCaseCategory(clean);
}

const SINGULAR_CATEGORY_PREFIX: Record<string, string> = {
  'foil covers': 'Foil Cover',
  'bio covers': 'Bio Cover',
  'courier cover': 'Courier Cover',
  'garbage cover': 'Garbage Cover',
  covers: 'Cover',
  'brownie box': 'Brownie Box',
  'paper plate': 'Paper Plate',
  'cake boxes': 'Cake Box',
  boxes: 'Box',
  cups: 'Cup',
  wraps: 'Wrap',
  tape: 'Tape',
  donnai: 'Donnai',
  'juice plastic': 'Juice Plastic',
  'burger box': 'Burger Box',
  containers: 'Container',
  'silver foil container': 'Silver Foil Container',
  'paper cup': 'Paper Cup',
  'hood cap': 'Hood Cap',
  gloves: 'Gloves',
  'brown bag': 'Brown Bag',
  'juice cup': 'Juice Cup',
  tissue: 'Tissue',
  plates: 'Plate',
  plastic: 'Plastic',
  'sugar cup': 'Sugar Cup',
  'tin - round': 'Round Tin',
  'tin - square': 'Square Tin',
  'tin - rectangle': 'Rectangle Tin',
  'brownie tin': 'Brownie Tin',
  'bread mould': 'Bread Mould',
  'wooden spoon': 'Wooden Spoon',
  'chocolate compound': 'Chocolate Compound',
  'couverture chocolate': 'Couverture Chocolate',
  'sugarcane plate': 'Sugarcane Plate',
  baking: 'Baking',
  spreads: 'Spread',
  biscuit: 'Biscuit',
  dairy: 'Dairy',
  sauce: 'Sauce',
  paper: 'Paper',
  straw: 'Straw',
  misc: 'Misc',
};

export function buildProductDisplayName(
  rawCategory: string,
  rawProductSize: string,
  packText = '',
  existingNames?: Set<string>,
): string {
  const cat = normalizeImportText(rawCategory);
  const prod = normalizeImportText(rawProductSize);
  const catLower = cat.toLowerCase();
  const prodLower = prod.toLowerCase();

  let baseName: string;

  if (!cat) {
    baseName = prod;
  } else if (catLower === 'spoon / fork') {
    if (/\bspoon\b/i.test(prod)) {
      baseName = `Spoon ${prod.replace(/\bspoon\b/gi, '').replace(/\s+/g, ' ').trim()}`.trim();
    } else if (/\bfork\b/i.test(prod)) {
      baseName = `Fork ${prod.replace(/\bfork\b/gi, '').replace(/\s+/g, ' ').trim()}`.trim();
    } else {
      baseName = `${cat} ${prod}`.trim();
    }
  } else if (catLower.startsWith('areca plate - ')) {
    const variant = normalizeImportText(cat.slice('Areca Plate - '.length));
    baseName = `Areca Plate ${variant} ${prod}`.replace(/\s+/g, ' ').trim();
  } else {
    const singularPrefix = SINGULAR_CATEGORY_PREFIX[catLower] ?? toTitleCaseCategory(cat);
    const prefixLower = singularPrefix.toLowerCase();
    const catRootTokens = prefixLower.split(/\s+/).filter((t) => t.length >= 3);
    const prodAlreadyHasRoot =
      prodLower.includes(prefixLower) ||
      prodLower.includes(catLower) ||
      (catRootTokens.length === 1 && new RegExp(`\\b${catRootTokens[0]}`, 'i').test(prod));

    if (prodAlreadyHasRoot) {
      baseName = prod;
    } else {
      baseName = `${singularPrefix} ${prod}`.replace(/\s+/g, ' ').trim();
    }
  }

  baseName = normalizeImportText(baseName).slice(0, 150);

  if (existingNames) {
    const lowerKey = baseName.toLowerCase();
    if (existingNames.has(lowerKey)) {
      const cleanPack = normalizeImportText(packText);
      const withPack = cleanPack ? normalizeImportText(`${baseName} (${cleanPack})`) : '';
      if (withPack && !existingNames.has(withPack.toLowerCase())) {
        baseName = withPack.slice(0, 150);
      } else {
        let suffix = 2;
        while (existingNames.has(`${baseName} (${suffix})`.toLowerCase())) {
          suffix++;
        }
        baseName = `${baseName} (${suffix})`.slice(0, 150);
      }
    }
    existingNames.add(baseName.toLowerCase());
  }

  return baseName;
}

const CATEGORY_ABBR_MAP: Record<string, string> = {
  'foil covers': 'FOIL',
  'paper plate': 'PLATE',
  'areca plate - a grade': 'ARECA-A',
  'areca plate - b grade': 'ARECA-B',
  'areca plate - premium': 'ARECA-PREM',
  'areca plate - premium square': 'ARECA-PREM-SQ',
  'areca plate - square b grade': 'ARECA-SQ-B',
  'tin - round': 'TIN-RND',
  'tin - square': 'TIN-SQ',
  'tin - rectangle': 'TIN-RECT',
  'brownie tin': 'BTIN',
  'brownie box': 'BBOX',
  'bread mould': 'MOULD',
  'spoon / fork': 'CUTLERY',
  'bio covers': 'BIO',
  'courier cover': 'COURIER',
  'garbage cover': 'GARBAGE',
  'cake boxes': 'CAKEBOX',
  'burger box': 'BURGER',
  boxes: 'BOX',
  cups: 'CUP',
  'paper cup': 'PCUP',
  'juice cup': 'JCUP',
  'juice plastic': 'JPLAST',
  'sugar cup': 'SCUP',
  'silver foil container': 'SFCONT',
  containers: 'CONT',
  wraps: 'WRAP',
  covers: 'COVER',
  tape: 'TAPE',
  donnai: 'DONNAI',
  'hood cap': 'HCAP',
  gloves: 'GLOVES',
  'brown bag': 'BBAG',
  tissue: 'TISSUE',
  plates: 'PLATE',
  plastic: 'PLAST',
  'wooden spoon': 'WSPOON',
  'chocolate compound': 'CHOC-CMP',
  'couverture chocolate': 'CHOC-COV',
  'sugarcane plate': 'SUGAR-PLATE',
  baking: 'BAKE',
  spreads: 'SPREAD',
  biscuit: 'BISCUIT',
  dairy: 'DAIRY',
  sauce: 'SAUCE',
  paper: 'PAPER',
  straw: 'STRAW',
  misc: 'MISC',
};

function sanitizeSkuToken(text: string): string {
  return normalizeImportText(text)
    .toUpperCase()
    .replace(/\bINCH(ES)?\b/g, '')
    .replace(/["'()]/g, ' ')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function generateDeterministicSku(
  rawCategory: string,
  rawProductSize: string,
  usedSkus: Set<string>,
): string {
  const catClean = normalizeImportText(rawCategory);
  const prodClean = normalizeImportText(rawProductSize);
  const catLower = catClean.toLowerCase();

  let catAbbr = CATEGORY_ABBR_MAP[catLower];
  if (!catAbbr) {
    catAbbr = sanitizeSkuToken(catClean).slice(0, 14) || 'ITEM';
  }

  let prodRaw = prodClean;
  if (catLower === 'spoon / fork') {
    if (/\bspoon\b/i.test(prodClean)) {
      catAbbr = 'SPOON';
      prodRaw = prodClean.replace(/\bspoon\b/gi, '');
    } else if (/\bfork\b/i.test(prodClean)) {
      catAbbr = 'FORK';
      prodRaw = prodClean.replace(/\bfork\b/gi, '');
    }
  }

  let prodToken = sanitizeSkuToken(prodRaw);
  // Avoid redundant prefix when product text repeats category prefix (e.g., Brownie Box / Burger Box / Tape 1 inch)
  const catWord = sanitizeSkuToken(SINGULAR_CATEGORY_PREFIX[catLower] ?? catClean);
  if (catWord && prodToken.startsWith(`${catWord}-`)) {
    prodToken = prodToken.slice(catWord.length + 1);
  } else if (prodToken === catWord) {
    prodToken = '';
  }

  const baseRaw = prodToken ? `${catAbbr}-${prodToken}` : catAbbr;
  const base = baseRaw.replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, MAX_SKU_LENGTH - 4) || 'ITEM';

  let candidate = base;
  let seq = 2;
  while (usedSkus.has(candidate)) {
    const suffix = `-${seq}`;
    candidate = `${base.slice(0, MAX_SKU_LENGTH - suffix.length)}${suffix}`;
    seq++;
  }
  usedSkus.add(candidate);
  return candidate;
}

export function inferProductUnit(params: {
  packRaw: string;
  notesRaw: string;
}): { unit: string; reason: string; needsConfirm: boolean } {
  const pack = normalizeImportText(params.packRaw);
  const packLower = pack.toLowerCase();
  const notesLower = normalizeImportText(params.notesRaw).toLowerCase();

  // Rule 1: Pack contains "kg" -> KG
  if (/\bkg\b/i.test(packLower)) {
    return {
      unit: 'KG',
      reason: `Pack "${pack}" specifies kg`,
      needsConfirm: false,
    };
  }

  // Rule 2: Notes say "Price is for the pack" -> PACK
  if (notesLower.includes('price is for the pack')) {
    return {
      unit: 'PACK',
      reason: 'Notes specify price is for the pack',
      needsConfirm: false,
    };
  }

  // Rule 3: Empty pack text (single items: tins, bread moulds, loose areca plates) -> PCS
  if (pack === '') {
    return {
      unit: 'PCS',
      reason: 'Single item (no pack size)',
      needsConfirm: false,
    };
  }

  // Rule 4: Pack is a number >= 100 (e.g. "300", "300 pcs", "100", "200") -> PCS
  const numMatch = /^(\d+)(?:\s*pcs)?$/i.exec(packLower);
  if (numMatch) {
    const qty = Number(numMatch[1]);
    if (qty >= 100) {
      return {
        unit: 'PCS',
        reason: `Bulk pack count (${qty}) implies per-piece pricing`,
        needsConfirm: false,
      };
    }
    // Rule 5: Plain number < 100 without "pcs" -> ambiguous, suggest PACK & confirm
    if (!packLower.includes('pcs')) {
      return {
        unit: 'PACK',
        reason: `Pack count ${qty} (< 100 without "pcs") — confirm PCS or PACK`,
        needsConfirm: true,
      };
    }
    return {
      unit: 'PACK',
      reason: `Small pack (${pack}) — confirm PCS or PACK`,
      needsConfirm: true,
    };
  }

  // Fallback for composite pack expressions (e.g. "2 (50)")
  return {
    unit: 'PACK',
    reason: `Pack "${pack}" requires unit confirmation`,
    needsConfirm: true,
  };
}

export type BulkPriceTarget = 'WHOLESALE' | 'RETAIL' | 'BOTH';
export type PriceAdjustmentDirection = 'INCREASE' | 'DECREASE';

export interface RupeePriceCellPreview {
  applicable: boolean;
  oldPaise: number | null;
  newPaise: number | null;
  status: 'UNCHANGED' | 'UPDATE' | 'SKIPPED_NO_PRICE' | 'ERROR_NEGATIVE';
  errorReason?: string;
}

export interface RupeePriceRowPreview {
  productId: number;
  name: string;
  sku: string;
  wholesale: RupeePriceCellPreview;
  retail: RupeePriceCellPreview;
  hasError: boolean;
  willUpdate: boolean;
}

export interface RupeePriceChangePreview {
  rows: RupeePriceRowPreview[];
  hasErrors: boolean;
  updatableCount: number;
  skippedCount: number;
}

export function computeRupeeAdjustedCell(
  currentPaise: number | null,
  applicable: boolean,
  direction: PriceAdjustmentDirection,
  amountPaise: number | null,
): RupeePriceCellPreview {
  if (!applicable) {
    return {
      applicable: false,
      oldPaise: currentPaise,
      newPaise: currentPaise,
      status: 'UNCHANGED',
    };
  }
  if (currentPaise === null) {
    return {
      applicable: true,
      oldPaise: null,
      newPaise: null,
      status: 'SKIPPED_NO_PRICE',
    };
  }
  if (amountPaise === null || amountPaise <= 0) {
    return {
      applicable: true,
      oldPaise: currentPaise,
      newPaise: currentPaise,
      status: 'UNCHANGED',
    };
  }
  const delta = direction === 'INCREASE' ? amountPaise : -amountPaise;
  const next = currentPaise + delta;
  if (next < 0) {
    return {
      applicable: true,
      oldPaise: currentPaise,
      newPaise: next,
      status: 'ERROR_NEGATIVE',
      errorReason: 'Cannot fall below ₹0.00',
    };
  }
  return {
    applicable: true,
    oldPaise: currentPaise,
    newPaise: next,
    status: 'UPDATE',
  };
}

export function buildRupeePriceChangePreview(
  products: Array<{
    id: number;
    name: string;
    sku: string;
    wholesalePricePaise: number | null;
    retailPricePaise: number | null;
  }>,
  target: BulkPriceTarget,
  direction: PriceAdjustmentDirection,
  amountPaise: number | null,
): RupeePriceChangePreview {
  const applyWholesale = target === 'WHOLESALE' || target === 'BOTH';
  const applyRetail = target === 'RETAIL' || target === 'BOTH';

  let hasErrors = false;
  let updatableCount = 0;
  let skippedCount = 0;

  const rows: RupeePriceRowPreview[] = products.map((p) => {
    const wholesale = computeRupeeAdjustedCell(
      p.wholesalePricePaise,
      applyWholesale,
      direction,
      amountPaise,
    );
    const retail = computeRupeeAdjustedCell(
      p.retailPricePaise,
      applyRetail,
      direction,
      amountPaise,
    );
    const rowError = wholesale.status === 'ERROR_NEGATIVE' || retail.status === 'ERROR_NEGATIVE';
    const willUpdate = wholesale.status === 'UPDATE' || retail.status === 'UPDATE';

    if (rowError) hasErrors = true;
    if (willUpdate && !rowError) updatableCount++;
    else if (!rowError) skippedCount++;

    return {
      productId: p.id,
      name: p.name,
      sku: p.sku,
      wholesale,
      retail,
      hasError: rowError,
      willUpdate,
    };
  });

  return { rows, hasErrors, updatableCount, skippedCount };
}
