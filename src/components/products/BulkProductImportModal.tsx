import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderPlus,
  Upload,
} from 'lucide-react';
import { GST_RATE_SLABS, PRODUCT_UNITS } from '@shared/constants/gst';
import {
  ProductImportApplyResultDTO,
  ProductImportCategoryMapDTO,
  ProductImportPreviewDTO,
  ProductImportPriceListRowDTO,
} from '@shared/types/api';
import { formatINR, paiseToDecimalString } from '@shared/utils/currency';
import { formatGstRate } from '@shared/utils/gst';
import {
  isForbiddenCategoryName,
  normalizeImportText,
  parseStrictRupeesToPaise,
} from '@shared/utils/product-import';
import { formatQty } from '@shared/utils/quantity';
import { useToast } from '../../hooks/useToast';
import { apiClient, unwrapApi } from '../../lib/api';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';

interface BulkProductImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

type StandardTab = 'valid' | 'invalid';
type PriceListTab = 'import' | 'categories' | 'heldBack' | 'exists' | 'errors';

interface EditablePriceListRow extends ProductImportPriceListRowDTO {
  purchaseText: string;
  wholesaleText: string;
  priceInputError?: string;
}

function toEditablePriceRows(rows: ProductImportPriceListRowDTO[]): EditablePriceListRow[] {
  return rows.map((r) => ({
    ...r,
    purchaseText: r.purchasePricePaise > 0 ? paiseToDecimalString(r.purchasePricePaise) : '',
    wholesaleText: paiseToDecimalString(r.wholesalePricePaise),
  }));
}

export const BulkProductImportModal: React.FC<BulkProductImportModalProps> = ({
  open,
  onClose,
  onImported,
}) => {
  const toast = useToast();

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exportingHeldBack, setExportingHeldBack] = useState(false);

  const [preview, setPreview] = useState<ProductImportPreviewDTO | null>(null);
  const [result, setResult] = useState<ProductImportApplyResultDTO | null>(null);

  // STANDARD mode UI state
  const [standardTab, setStandardTab] = useState<StandardTab>('valid');

  // PRICE_LIST mode UI state
  const [priceListTab, setPriceListTab] = useState<PriceListTab>('import');
  const [selectedGstBps, setSelectedGstBps] = useState<string>('');
  const [updateExistingPrices, setUpdateExistingPrices] = useState(false);
  const [editableRows, setEditableRows] = useState<EditablePriceListRow[]>([]);
  const [editableCategories, setEditableCategories] = useState<ProductImportCategoryMapDTO[]>([]);

  const handleClose = () => {
    if (applying) return;
    setPreview(null);
    setResult(null);
    setSelectedGstBps('');
    setUpdateExistingPrices(false);
    setEditableRows([]);
    setEditableCategories([]);
    onClose();
  };

  const handleDownloadTemplate = async (format: 'csv' | 'xlsx') => {
    setDownloadingTemplate(true);
    try {
      const res = await unwrapApi(apiClient.products.downloadImportTemplate(format));
      if (res.filePath) {
        toast.success('Template saved', res.filePath);
      }
    } catch (err) {
      toast.error('Template download failed', err instanceof Error ? err.message : undefined);
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleChooseFile = async () => {
    setLoadingPreview(true);
    setResult(null);
    try {
      const data = await unwrapApi(apiClient.products.previewProductImport());
      if (data.filePath) {
        setPreview(data);
        setSelectedGstBps('');
        setUpdateExistingPrices(false);
        if (data.mode === 'PRICE_LIST') {
          setEditableRows(toEditablePriceRows(data.priceListRows));
          setEditableCategories(data.categoryMappings);
          setPriceListTab('import');
        } else {
          setEditableRows([]);
          setEditableCategories([]);
          setStandardTab(data.standardRows.length > 0 ? 'valid' : 'invalid');
        }
      }
    } catch (err) {
      toast.error('Failed to read import file', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleExportHeldBack = async () => {
    if (!preview || preview.heldBackRows.length === 0) return;
    setExportingHeldBack(true);
    try {
      const res = await unwrapApi(
        apiClient.products.exportHeldBackCsv({
          rows: preview.heldBackRows.map((r) => ({
            sr: r.sr,
            category: r.category,
            productSize: r.productSize,
            wholesaleRaw: r.wholesaleRaw,
            wholesalePaise: r.wholesalePaise,
            notes: r.notes,
          })),
        }),
      );
      if (res.filePath) {
        toast.success('Held-back CSV downloaded', res.filePath);
      }
    } catch (err) {
      toast.error('Export failed', err instanceof Error ? err.message : undefined);
    } finally {
      setExportingHeldBack(false);
    }
  };

  const unconfirmedUnitCount = useMemo(
    () => editableRows.filter((r) => !r.unitConfirmed).length,
    [editableRows],
  );

  const rowErrorsCount = useMemo(
    () => editableRows.filter((r) => Boolean(r.priceInputError) || !r.name.trim() || !r.sku.trim() || isForbiddenCategoryName(r.targetCategory)).length,
    [editableRows],
  );

  const handleAcceptAllUnits = () => {
    setEditableRows((prev) => prev.map((r) => ({ ...r, unitConfirmed: true })));
  };

  const updateRowField = (rowNumber: number, patch: Partial<EditablePriceListRow>) => {
    setEditableRows((prev) =>
      prev.map((r) => (r.rowNumber === rowNumber ? { ...r, ...patch } : r)),
    );
  };

  const handlePriceEdit = (
    rowNumber: number,
    kind: 'purchase' | 'wholesale',
    text: string,
  ) => {
    setEditableRows((prev) =>
      prev.map((r) => {
        if (r.rowNumber !== rowNumber) return r;
        const nextRow: EditablePriceListRow = {
          ...r,
          ...(kind === 'purchase' ? { purchaseText: text } : { wholesaleText: text }),
        };
        const pRes = parseStrictRupeesToPaise(nextRow.purchaseText, { allowZero: true });
        const wRes = parseStrictRupeesToPaise(nextRow.wholesaleText, { allowZero: false });
        if (!pRes.ok) {
          nextRow.priceInputError = `Purchase: ${pRes.reason}`;
        } else if (!wRes.ok) {
          nextRow.priceInputError = `Wholesale: ${wRes.reason}`;
        } else if (wRes.valuePaise === null) {
          nextRow.priceInputError = 'Wholesale price is required';
        } else {
          nextRow.purchasePricePaise = pRes.valuePaise ?? 0;
          nextRow.wholesalePricePaise = wRes.valuePaise;
          nextRow.priceInputError = undefined;
        }
        return nextRow;
      }),
    );
  };

  const handleCategoryTargetEdit = (sourceLabel: string, newTarget: string) => {
    setEditableCategories((prev) =>
      prev.map((m) => (m.sourceLabel === sourceLabel ? { ...m, targetCategory: newTarget } : m)),
    );
    setEditableRows((prev) =>
      prev.map((r) =>
        r.rawCategory === sourceLabel ? { ...r, targetCategory: newTarget } : r,
      ),
    );
  };

  const handleConfirmStandardImport = async () => {
    if (!preview || preview.mode !== 'STANDARD' || preview.standardRows.length === 0) return;
    setApplying(true);
    try {
      const res = await unwrapApi(
        apiClient.products.applyProductImport({
          mode: 'STANDARD',
          rows: preview.standardRows,
        }),
      );
      setResult(res);
      await onImported();
      toast.success(
        'Products imported',
        `${res.createdCount} created, ${res.updatedCount} updated cleanly.`,
      );
    } catch (err) {
      toast.error('Import rolled back', err instanceof Error ? err.message : undefined);
    } finally {
      setApplying(false);
    }
  };

  const handleConfirmPriceListImport = async () => {
    if (!preview || preview.mode !== 'PRICE_LIST') return;
    if (!selectedGstBps) {
      toast.error('Select GST slab', 'Choose a GST slab for this import before continuing.');
      return;
    }
    if (unconfirmedUnitCount > 0) {
      toast.error(
        'Confirm units',
        `${unconfirmedUnitCount} row(s) still require unit confirmation.`,
      );
      return;
    }
    if (rowErrorsCount > 0) {
      toast.error('Fix row errors', 'Resolve highlighted row errors before importing.');
      return;
    }

    const combinedRows = [
      ...editableRows.map((r) => ({
        rowNumber: r.rowNumber,
        sku: normalizeImportText(r.sku).toUpperCase(),
        name: normalizeImportText(r.name),
        rawCategory: r.rawCategory,
        targetCategory: normalizeImportText(r.targetCategory),
        unit: r.unit,
        unitConfirmed: r.unitConfirmed,
        purchasePricePaise: r.purchasePricePaise,
        wholesalePricePaise: r.wholesalePricePaise,
        status: r.status,
      })),
      ...(updateExistingPrices
        ? preview.alreadyExistsRows.map((r) => ({
            rowNumber: r.rowNumber,
            sku: r.sku,
            name: r.name,
            rawCategory: r.rawCategory,
            targetCategory: r.targetCategory,
            unit: r.unit,
            unitConfirmed: true,
            purchasePricePaise: r.purchasePricePaise,
            wholesalePricePaise: r.wholesalePricePaise,
            status: 'ALREADY_EXISTS' as const,
            existingProductId: r.existingProductId,
          }))
        : []),
    ];

    if (combinedRows.length === 0) {
      toast.info('Nothing to import', 'No clean new rows selected for import.');
      return;
    }

    setApplying(true);
    try {
      const res = await unwrapApi(
        apiClient.products.applyProductImport({
          mode: 'PRICE_LIST',
          gstBps: Number(selectedGstBps),
          updateExistingPrices,
          rows: combinedRows,
        }),
      );
      setResult(res);
      await onImported();
      toast.success(
        'Price list imported',
        `${res.createdCount} created, ${res.updatedCount} updated, ${res.skippedCount} skipped.`,
      );
    } catch (err) {
      toast.error('Import rolled back', err instanceof Error ? err.message : undefined);
    } finally {
      setApplying(false);
    }
  };

  const canConfirmStandard =
    preview?.mode === 'STANDARD' && preview.standardRows.length > 0 && !result;

  const canConfirmPriceList =
    preview?.mode === 'PRICE_LIST' &&
    !result &&
    selectedGstBps !== '' &&
    unconfirmedUnitCount === 0 &&
    rowErrorsCount === 0 &&
    (editableRows.length > 0 || (updateExistingPrices && preview.alreadyExistsRows.length > 0));

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import Products & Price List"
      subtitle="Admin-only bulk product creation/update from CSV (UTF-8) or Excel (.xlsx). Nothing saves until confirmed."
      maxWidthClass="max-w-6xl"
      hasUnsavedChanges={Boolean(preview && !result)}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={applying}>
            {result ? 'Done' : 'Cancel'}
          </Button>
          {canConfirmStandard && (
            <Button loading={applying} onClick={() => void handleConfirmStandardImport()}>
              Confirm & Import {preview.standardRows.length} Row(s)
            </Button>
          )}
          {preview?.mode === 'PRICE_LIST' && !result && (
            <Button
              loading={applying}
              disabled={!canConfirmPriceList}
              onClick={() => void handleConfirmPriceListImport()}
            >
              Confirm & Import{' '}
              {editableRows.length + (updateExistingPrices ? preview.alreadyExistsRows.length : 0)}{' '}
              Product(s)
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* Step 1: File Picker & Template Download */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-olive-border bg-olive-tint p-4">
          <div className="min-w-0 flex-1 text-xs leading-relaxed text-olive-ink">
            <p className="font-semibold text-olive-dark">
              Supports Standard Product CSV/XLSX and the GARUDA PACKS Price List Workbook (.xlsx)
            </p>
            <p className="mt-0.5 text-olive-muted">
              Accepts GST slabs 0, 5, 12, 18, 28%. Rejects &gt;2 decimal places, negative numbers,
              and duplicates. Missing Retail price stays empty.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={downloadingTemplate}
              icon={<Download strokeWidth={1.75} className="h-4 w-4 text-olive-primary" />}
              onClick={() => void handleDownloadTemplate('csv')}
            >
              CSV Template
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={downloadingTemplate}
              icon={<FileSpreadsheet strokeWidth={1.75} className="h-4 w-4 text-olive-primary" />}
              onClick={() => void handleDownloadTemplate('xlsx')}
            >
              Excel Template
            </Button>
            <Button
              size="sm"
              loading={loadingPreview}
              icon={<Upload strokeWidth={1.75} className="h-4 w-4" />}
              onClick={() => void handleChooseFile()}
            >
              {preview ? 'Choose Different File' : 'Choose CSV / Excel File'}
            </Button>
          </div>
        </div>

        {/* Result Summary Screen */}
        {result && (
          <div className="rounded-[12px] border border-olive-primary/30 bg-olive-light/50 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-semantic-success" />
                <div>
                  <h3 className="text-base font-bold text-olive-dark">
                    Import Completed Successfully
                  </h3>
                  <p className="mt-1 text-sm text-olive-ink">
                    All changes were applied atomically in a single database transaction.
                  </p>
                </div>
              </div>
              {preview && preview.heldBackRows.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={exportingHeldBack}
                  icon={<Download strokeWidth={1.75} className="h-4 w-4" />}
                  onClick={() => void handleExportHeldBack()}
                >
                  Download Held-Back CSV ({preview.heldBackRows.length})
                </Button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">Created</p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-semantic-success">
                  {result.createdCount}
                </p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">Updated</p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-olive-dark">
                  {result.updatedCount}
                </p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">Skipped</p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-olive-muted">
                  {result.skippedCount}
                </p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">
                  Categories Added
                </p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-olive-dark">
                  {result.categoriesCreatedCount}
                </p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">
                  Opening Stock Moves
                </p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-olive-dark">
                  {result.openingMovementsCount}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* STANDARD MODE PREVIEW */}
        {preview && preview.mode === 'STANDARD' && !result && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-olive-muted">
              <span>
                File: <strong className="font-mono text-olive-ink">{preview.fileName}</strong> (
                {preview.totalRows} data rows)
              </span>
              <div className="flex flex-wrap gap-2">
                <Badge tone="green">
                  New: {preview.standardRows.filter((r) => r.action === 'NEW').length}
                </Badge>
                <Badge tone="slate">
                  Update: {preview.standardRows.filter((r) => r.action === 'UPDATE').length}
                </Badge>
                <Badge tone={preview.invalidRows.length > 0 ? 'red' : 'slate'}>
                  Invalid / Duplicate: {preview.invalidRows.length}
                </Badge>
              </div>
            </div>

            {preview.missingCategories.length > 0 && (
              <div className="flex items-start gap-2 rounded-[8px] border border-olive-border bg-olive-tint px-3 py-2 text-xs text-olive-ink">
                <FolderPlus className="mt-0.5 h-4 w-4 shrink-0 text-olive-primary" />
                <div>
                  <span className="font-semibold">
                    Missing categories to be created automatically ({preview.missingCategories.length}):
                  </span>{' '}
                  {preview.missingCategories.join(', ')}
                </div>
              </div>
            )}

            <div className="flex gap-2 border-b border-olive-border">
              <button
                type="button"
                onClick={() => setStandardTab('valid')}
                className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                  standardTab === 'valid'
                    ? 'border-olive-primary text-olive-dark'
                    : 'border-transparent text-olive-muted hover:text-olive-ink'
                }`}
              >
                New & Updates ({preview.standardRows.length})
              </button>
              <button
                type="button"
                onClick={() => setStandardTab('invalid')}
                className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                  standardTab === 'invalid'
                    ? 'border-semantic-danger text-semantic-danger'
                    : 'border-transparent text-olive-muted hover:text-olive-ink'
                }`}
              >
                Invalid & Duplicates ({preview.invalidRows.length})
              </button>
            </div>

            <div className="max-h-80 overflow-auto rounded-[8px] border border-olive-border">
              {standardTab === 'valid' ? (
                preview.standardRows.length === 0 ? (
                  <p className="p-6 text-center text-xs text-olive-muted">
                    No valid rows to import. Check the Invalid & Duplicates tab for details.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-olive-tint text-[11px] font-semibold uppercase text-olive-muted">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Action</th>
                        <th className="px-3 py-2">Code & Name</th>
                        <th className="px-3 py-2">Category / Unit / GST</th>
                        <th className="px-3 py-2 text-right">Wholesale</th>
                        <th className="px-3 py-2 text-right">Retail</th>
                        <th className="px-3 py-2 text-right">Purchase / Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-olive-border">
                      {preview.standardRows.map((r) => (
                        <tr key={r.rowNumber} className="hover:bg-olive-tint/40">
                          <td className="px-3 py-2 font-mono text-olive-muted">#{r.rowNumber}</td>
                          <td className="px-3 py-2">
                            <Badge tone={r.action === 'NEW' ? 'green' : 'slate'}>
                              {r.action}
                            </Badge>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-mono text-[11px] font-semibold text-olive-dark">
                              {r.sku}
                            </div>
                            <div className="font-medium text-olive-ink">{r.name}</div>
                            {r.oldValues && r.oldValues.name !== r.name && (
                              <div className="text-[11px] text-olive-muted">
                                Old: {r.oldValues.name}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-olive-ink">
                            <div>
                              {r.categoryName || 'Uncategorized'} • {r.unit} •{' '}
                              {formatGstRate(r.gstBps)}
                            </div>
                            {r.oldValues && (
                              <div className="text-[11px] text-olive-muted">
                                Old: {r.oldValues.categoryName || 'None'} • {r.oldValues.unit} •{' '}
                                {formatGstRate(r.oldValues.gstBps)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            <div className="font-semibold text-olive-ink">
                              {formatINR(r.wholesalePricePaise)} ({r.wholesaleGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'})
                            </div>
                            {r.oldValues && (
                              <div className="text-[11px] text-olive-muted">
                                Old:{' '}
                                {r.oldValues.wholesalePricePaise !== null
                                  ? formatINR(r.oldValues.wholesalePricePaise)
                                  : '—'}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {r.retailPricePaise !== null ? (
                              <span className="font-semibold text-olive-ink">
                                {formatINR(r.retailPricePaise)} ({r.retailGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'})
                              </span>
                            ) : (
                              <Badge tone="amber">Retail price missing</Badge>
                            )}
                            {r.oldValues && (
                              <div className="text-[11px] text-olive-muted">
                                Old:{' '}
                                {r.oldValues.retailPricePaise !== null
                                  ? formatINR(r.oldValues.retailPricePaise)
                                  : 'Missing'}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            <div>Buy: {formatINR(r.purchasePricePaise)}</div>
                            {r.action === 'NEW' ? (
                              <div className="text-[11px] text-olive-muted">
                                Open: {formatQty(r.openingStockMilli, r.unit)}
                              </div>
                            ) : (
                              <div className="text-[11px] text-olive-muted">
                                Stock preserved
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : preview.invalidRows.length === 0 ? (
                <p className="p-6 text-center text-xs text-olive-muted">
                  No invalid or duplicate rows found.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-olive-tint text-[11px] font-semibold uppercase text-olive-muted">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Product Code</th>
                      <th className="px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-olive-border">
                    {preview.invalidRows.map((r, i) => (
                      <tr key={`${r.rowNumber}-${i}`}>
                        <td className="px-3 py-2 font-mono text-olive-muted">#{r.rowNumber}</td>
                        <td className="px-3 py-2">
                          <Badge tone="red">{r.isDuplicate ? 'DUPLICATE' : 'INVALID'}</Badge>
                        </td>
                        <td className="px-3 py-2 font-mono">{r.sku}</td>
                        <td className="px-3 py-2 text-semantic-danger">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* GARUDA PACKS PRICE LIST WORKBOOK PREVIEW */}
        {preview && preview.mode === 'PRICE_LIST' && !result && (
          <div className="space-y-3">
            {/* Counts Summary Bar */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">Total Read</p>
                <p className="text-lg font-bold tabular-nums text-olive-ink">{preview.totalRows}</p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">Will Import</p>
                <p className="text-lg font-bold tabular-nums text-semantic-success">
                  {editableRows.length}
                </p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">
                  Held Back (CHECK)
                </p>
                <p className="text-lg font-bold tabular-nums text-semantic-warning">
                  {preview.heldBackRows.length}
                </p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">
                  Already Exists
                </p>
                <p className="text-lg font-bold tabular-nums text-olive-ink">
                  {preview.alreadyExistsRows.length}
                </p>
              </div>
              <div className="rounded-[8px] border border-olive-border bg-white px-3 py-2">
                <p className="text-[11px] font-semibold uppercase text-olive-muted">Errors</p>
                <p className="text-lg font-bold tabular-nums text-semantic-danger">
                  {preview.invalidRows.length + rowErrorsCount}
                </p>
              </div>
            </div>

            {/* Required Controls: GST Slab + Unit Confirmation */}
            <div className="grid grid-cols-1 gap-3 rounded-[10px] border border-olive-border bg-olive-tint/60 p-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-5">
                <Select
                  label="GST slab for this import"
                  required
                  value={selectedGstBps}
                  onChange={(e) => setSelectedGstBps(e.target.value)}
                  error={!selectedGstBps ? 'Choose a GST slab before importing' : undefined}
                >
                  <option value="">-- Select GST slab --</option>
                  {GST_RATE_SLABS.map((s) => (
                    <option key={s.bps} value={String(s.bps)}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="md:col-span-4 text-xs text-olive-ink">
                <p className="font-semibold">Retail price stays blank; Wholesale is GST-inclusive.</p>
                <p className="mt-0.5 text-olive-muted">
                  HSN stays empty; Opening stock = 0 (editable later in Products / Stock).
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-3">
                {unconfirmedUnitCount > 0 ? (
                  <Button variant="secondary" size="sm" onClick={handleAcceptAllUnits}>
                    Accept all suggestions ({unconfirmedUnitCount})
                  </Button>
                ) : (
                  <Badge tone="green">All units confirmed</Badge>
                )}
              </div>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-olive-border">
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setPriceListTab('import')}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold ${
                    priceListTab === 'import'
                      ? 'border-olive-primary text-olive-dark'
                      : 'border-transparent text-olive-muted hover:text-olive-ink'
                  }`}
                >
                  Will Import ({editableRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPriceListTab('categories')}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold ${
                    priceListTab === 'categories'
                      ? 'border-olive-primary text-olive-dark'
                      : 'border-transparent text-olive-muted hover:text-olive-ink'
                  }`}
                >
                  Category Mapping ({editableCategories.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPriceListTab('heldBack')}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold ${
                    priceListTab === 'heldBack'
                      ? 'border-semantic-warning text-semantic-warning'
                      : 'border-transparent text-olive-muted hover:text-olive-ink'
                  }`}
                >
                  Held Back ({preview.heldBackRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPriceListTab('exists')}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold ${
                    priceListTab === 'exists'
                      ? 'border-olive-primary text-olive-dark'
                      : 'border-transparent text-olive-muted hover:text-olive-ink'
                  }`}
                >
                  Already Exists ({preview.alreadyExistsRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPriceListTab('errors')}
                  className={`border-b-2 px-3 py-2 text-xs font-semibold ${
                    priceListTab === 'errors'
                      ? 'border-semantic-danger text-semantic-danger'
                      : 'border-transparent text-olive-muted hover:text-olive-ink'
                  }`}
                >
                  Errors ({preview.invalidRows.length})
                </button>
              </div>

              {preview.heldBackRows.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={exportingHeldBack}
                  icon={<Download strokeWidth={1.75} className="h-3.5 w-3.5" />}
                  onClick={() => void handleExportHeldBack()}
                >
                  Held-Back CSV
                </Button>
              )}
            </div>

            {/* Tab Content */}
            <div className="max-h-80 overflow-auto rounded-[8px] border border-olive-border">
              {priceListTab === 'import' && (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-olive-tint text-[11px] font-semibold uppercase text-olive-muted">
                    <tr>
                      <th className="px-2 py-2">Sr</th>
                      <th className="px-2 py-2 min-w-[200px]">Product Name</th>
                      <th className="px-2 py-2 min-w-[140px]">Code</th>
                      <th className="px-2 py-2 min-w-[130px]">Category</th>
                      <th className="px-2 py-2 min-w-[130px]">Unit</th>
                      <th className="px-2 py-2 min-w-[95px]">Buy Cost ₹</th>
                      <th className="px-2 py-2 min-w-[105px]">Wholesale ₹ (Incl)</th>
                      <th className="px-2 py-2 min-w-[160px]">Warnings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-olive-border">
                    {editableRows.map((row) => (
                      <tr key={row.rowNumber} className="align-top hover:bg-olive-tint/30">
                        <td className="px-2 py-2 font-mono text-olive-muted">{row.sr || row.rowNumber}</td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            aria-label={`Name row ${row.rowNumber}`}
                            value={row.name}
                            onChange={(e) =>
                              updateRowField(row.rowNumber, { name: e.target.value })
                            }
                            className="h-8 w-full rounded-[6px] border border-olive-border bg-white px-2 text-xs text-olive-ink focus:border-olive-primary focus:outline-none"
                          />
                          {row.packQty && (
                            <span className="mt-0.5 block text-[10px] text-olive-muted">
                              Pack: {row.packQty}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            aria-label={`Code row ${row.rowNumber}`}
                            value={row.sku}
                            onChange={(e) =>
                              updateRowField(row.rowNumber, {
                                sku: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                              })
                            }
                            className="h-8 w-full rounded-[6px] border border-olive-border bg-white px-2 font-mono text-[11px] uppercase text-olive-dark focus:border-olive-primary focus:outline-none"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            aria-label={`Category row ${row.rowNumber}`}
                            value={row.targetCategory}
                            onChange={(e) =>
                              updateRowField(row.rowNumber, { targetCategory: e.target.value })
                            }
                            className="h-8 w-full rounded-[6px] border border-olive-border bg-white px-2 text-xs text-olive-ink focus:border-olive-primary focus:outline-none"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-1">
                            <select
                              aria-label={`Unit row ${row.rowNumber}`}
                              value={row.unit}
                              onChange={(e) =>
                                updateRowField(row.rowNumber, {
                                  unit: e.target.value,
                                  unitConfirmed: true,
                                })
                              }
                              className="h-8 rounded-[6px] border border-olive-border bg-white px-1.5 text-xs text-olive-ink focus:border-olive-primary focus:outline-none"
                            >
                              {PRODUCT_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                            {!row.unitConfirmed && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateRowField(row.rowNumber, { unitConfirmed: true })
                                }
                                title={row.unitReason}
                                className="rounded bg-amber-100 px-1.5 py-1 text-[10px] font-semibold text-amber-800 hover:bg-amber-200"
                              >
                                Confirm
                              </button>
                            )}
                          </div>
                          <span className="mt-0.5 block text-[10px] text-olive-muted">
                            {row.unitReason}
                          </span>
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            aria-label={`Purchase price row ${row.rowNumber}`}
                            value={row.purchaseText}
                            placeholder="0.00"
                            onChange={(e) =>
                              handlePriceEdit(row.rowNumber, 'purchase', e.target.value)
                            }
                            className="h-8 w-full rounded-[6px] border border-olive-border bg-white px-2 text-right font-mono text-xs tabular-nums focus:border-olive-primary focus:outline-none"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            aria-label={`Wholesale price row ${row.rowNumber}`}
                            value={row.wholesaleText}
                            onChange={(e) =>
                              handlePriceEdit(row.rowNumber, 'wholesale', e.target.value)
                            }
                            className="h-8 w-full rounded-[6px] border border-olive-border bg-white px-2 text-right font-mono text-xs font-semibold tabular-nums focus:border-olive-primary focus:outline-none"
                          />
                          {row.priceInputError && (
                            <span className="mt-0.5 block text-[10px] text-semantic-danger">
                              {row.priceInputError}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {row.warnings.length > 0 ? (
                            <div className="space-y-1">
                              {row.warnings.map((w, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-start gap-1 text-[10px] text-amber-800"
                                >
                                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                                  <span>{w}</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] text-olive-muted">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {priceListTab === 'categories' && (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-olive-tint text-[11px] font-semibold uppercase text-olive-muted">
                    <tr>
                      <th className="px-3 py-2">Sheet Category Label</th>
                      <th className="px-3 py-2">Target App Category (Editable)</th>
                      <th className="px-3 py-2 text-right">Rows</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-olive-border">
                    {editableCategories.map((m) => (
                      <tr key={m.sourceLabel}>
                        <td className="px-3 py-2 font-medium text-olive-ink">{m.sourceLabel}</td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            aria-label={`Target category for ${m.sourceLabel}`}
                            value={m.targetCategory}
                            onChange={(e) =>
                              handleCategoryTargetEdit(m.sourceLabel, e.target.value)
                            }
                            className="h-8 w-full max-w-xs rounded-[6px] border border-olive-border bg-white px-2 text-xs text-olive-ink focus:border-olive-primary focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {m.rowCount}
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={m.alreadyExistsInDb ? 'slate' : 'amber'}>
                            {m.alreadyExistsInDb ? 'Existing' : 'New (auto-create)'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {priceListTab === 'heldBack' && (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-olive-tint text-[11px] font-semibold uppercase text-olive-muted">
                    <tr>
                      <th className="px-3 py-2">Sr</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Product / size</th>
                      <th className="px-3 py-2 text-right">Wholesale Read</th>
                      <th className="px-3 py-2">Reason / Notes (CHECK)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-olive-border">
                    {preview.heldBackRows.map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="px-3 py-2 font-mono text-olive-muted">{r.sr}</td>
                        <td className="px-3 py-2">{r.category}</td>
                        <td className="px-3 py-2 font-medium">{r.productSize}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.wholesalePaise !== null
                            ? formatINR(r.wholesalePaise)
                            : r.wholesaleRaw || '—'}
                        </td>
                        <td className="px-3 py-2 text-amber-800">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {priceListTab === 'exists' && (
                <div className="space-y-3 p-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-olive-ink">
                    <input
                      type="checkbox"
                      checked={updateExistingPrices}
                      onChange={(e) => setUpdateExistingPrices(e.target.checked)}
                      className="h-4 w-4 rounded border-olive-border text-olive-primary"
                    />
                    Update prices of existing products (off by default; never touches stock or manually edited names)
                  </label>
                  {preview.alreadyExistsRows.length === 0 ? (
                    <p className="py-4 text-center text-xs text-olive-muted">
                      No matching existing product codes found in the database.
                    </p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-olive-tint text-[11px] font-semibold uppercase text-olive-muted">
                        <tr>
                          <th className="px-3 py-2">Code</th>
                          <th className="px-3 py-2">Existing Name</th>
                          <th className="px-3 py-2 text-right">Old Wholesale</th>
                          <th className="px-3 py-2 text-right">Sheet Wholesale</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-olive-border">
                        {preview.alreadyExistsRows.map((r) => (
                          <tr key={r.rowNumber}>
                            <td className="px-3 py-2 font-mono">{r.sku}</td>
                            <td className="px-3 py-2">{r.name}</td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {r.existingWholesalePaise !== undefined &&
                              r.existingWholesalePaise !== null
                                ? formatINR(r.existingWholesalePaise)
                                : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {formatINR(r.wholesalePricePaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {priceListTab === 'errors' && (
                preview.invalidRows.length === 0 ? (
                  <p className="p-6 text-center text-xs text-olive-muted">
                    Zero unexpected errors on clean rows.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-olive-tint text-[11px] font-semibold uppercase text-olive-muted">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Code</th>
                        <th className="px-3 py-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-olive-border">
                      {preview.invalidRows.map((r, i) => (
                        <tr key={`${r.rowNumber}-${i}`}>
                          <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                          <td className="px-3 py-2 font-mono">{r.sku}</td>
                          <td className="px-3 py-2 text-semantic-danger">{r.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
