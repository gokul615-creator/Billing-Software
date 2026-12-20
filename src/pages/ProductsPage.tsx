import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Edit2,
  FileSpreadsheet,
  FolderTree,
  IndianRupee,
  Package,
  Plus,
  Power,
  Trash2,
  Upload,
} from 'lucide-react';
import { GST_RATE_SLABS, PRODUCT_UNITS } from '@shared/constants/gst';
import { hasPermission } from '@shared/constants/permissions';
import {
  AuthUserDTO,
  BulkPriceImportPreviewDTO,
  CategoryDTO,
  ProductDTO,
} from '@shared/types/api';
import { formatINR, paiseToDecimalString, rupeesToPaise } from '@shared/utils/currency';
import { formatGstRate, GstMode } from '@shared/utils/gst';
import {
  buildRupeePriceChangePreview,
  BulkPriceTarget,
  parseStrictRupeesToPaise,
  PriceAdjustmentDirection,
} from '@shared/utils/product-import';
import { formatQty, milliToQty, qtyToMilli } from '@shared/utils/quantity';
import { SearchInput } from '../components/common/SearchInput';
import { BulkProductImportModal } from '../components/products/BulkProductImportModal';
import { Badge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { CurrencyInput } from '../components/ui/CurrencyInput';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Input } from '../components/ui/Input';
import { LoadingState } from '../components/ui/LoadingState';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Select } from '../components/ui/Select';
import { SortableHeader, SortDirection } from '../components/ui/SortableHeader';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

interface ProductFormState {
  id?: number;
  name: string;
  sku: string;
  hsnCode: string;
  categoryId: string;
  unitChoice: string;
  customUnit: string;
  purchasePricePaise: number;
  wholesalePriceStr: string;
  wholesaleGstMode: GstMode;
  retailPriceStr: string;
  retailGstMode: GstMode;
  gstBps: number;
  stockQty: string;
  minStockQty: string;
  isActive: boolean;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  sku: '',
  hsnCode: '',
  categoryId: '',
  unitChoice: 'PACKET',
  customUnit: '',
  purchasePricePaise: 0,
  wholesalePriceStr: '',
  wholesaleGstMode: 'EXCLUSIVE',
  retailPriceStr: '',
  retailGstMode: 'EXCLUSIVE',
  gstBps: 1800,
  stockQty: '0',
  minStockQty: '5',
  isActive: true,
};

interface ProductsPageProps {
  currentUser: AuthUserDTO;
  openNewOnMount?: boolean;
  onConsumedOpenNew?: () => void;
}

export const ProductsPage: React.FC<ProductsPageProps> = ({
  currentUser,
  openNewOnMount,
  onConsumedOpenNew,
}) => {
  const canDeleteProduct = hasPermission(currentUser.role, 'products.delete');
  const canManageCategories = hasPermission(currentUser.role, 'categories.manage');
  const canBulkPriceUpdate = hasPermission(currentUser.role, 'products.bulkPriceUpdate');
  const toast = useToast();
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [priceMissingFilter, setPriceMissingFilter] = useState<'' | 'ANY' | 'RETAIL' | 'WHOLESALE'>('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Bulk Price Update Modal state (Admin only)
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [productImportModalOpen, setProductImportModalOpen] = useState(false);
  const [bulkTab, setBulkTab] = useState<'import' | 'rupee'>('import');
  const [bulkPreview, setBulkPreview] = useState<BulkPriceImportPreviewDTO | null>(null);
  const [bulkPreviewTab, setBulkPreviewTab] = useState<'matched' | 'unmatched' | 'invalid'>('matched');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkApplying, setBulkApplying] = useState(false);
  const [rupeeTarget, setRupeeTarget] = useState<BulkPriceTarget>('BOTH');
  const [rupeeDirection, setRupeeDirection] = useState<PriceAdjustmentDirection>('INCREASE');
  const [rupeeAmountStr, setRupeeAmountStr] = useState('5.00');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'sku' | 'retail' | 'wholesale' | 'stockMilli'>('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const [toggleTarget, setToggleTarget] = useState<ProductDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductDTO | null>(null);

  // Category Manager Modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catEditId, setCatEditId] = useState<number | null>(null);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [catDeleteTarget, setCatDeleteTarget] = useState<CategoryDTO | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [prods, cats] = await Promise.all([
        unwrapApi(
          window.api.products.list({
            search: search || undefined,
            categoryId: categoryFilter ? Number(categoryFilter) : undefined,
            lowStockOnly,
            priceMissing: priceMissingFilter || undefined,
          }),
        ),
        unwrapApi(window.api.categories.list()),
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load products';
      setLoadError(msg);
      toast.error('Failed to load products', msg);
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, lowStockOnly, priceMissingFilter, toast]);

  useEffect(() => {
    const timer = setTimeout(loadData, 160);
    return () => clearTimeout(timer);
  }, [loadData]);

  const openCreate = useCallback(() => {
    setForm(EMPTY_FORM);
    setInitialFormSnapshot(EMPTY_FORM);
    setModalOpen(true);
  }, []);

  useEffect(() => {
    if (openNewOnMount && !loading) {
      openCreate();
      onConsumedOpenNew?.();
    }
  }, [openNewOnMount, loading, openCreate, onConsumedOpenNew]);

  const openEdit = (p: ProductDTO) => {
    const isStandard = (PRODUCT_UNITS as readonly string[]).includes(p.unit);
    const loaded: ProductFormState = {
      id: p.id,
      name: p.name,
      sku: p.sku,
      hsnCode: p.hsnCode,
      categoryId: p.categoryId ? String(p.categoryId) : '',
      unitChoice: isStandard ? p.unit : 'CUSTOM',
      customUnit: isStandard ? '' : p.unit,
      purchasePricePaise: p.purchasePricePaise,
      wholesalePriceStr:
        p.wholesalePricePaise !== null ? paiseToDecimalString(p.wholesalePricePaise) : '',
      wholesaleGstMode: p.wholesaleGstMode,
      retailPriceStr: p.retailPricePaise !== null ? paiseToDecimalString(p.retailPricePaise) : '',
      retailGstMode: p.retailGstMode,
      gstBps: p.gstBps,
      stockQty: String(milliToQty(p.stockMilli)),
      minStockQty: String(milliToQty(p.minStockMilli)),
      isActive: p.isActive,
    };
    setForm(loaded);
    setInitialFormSnapshot(loaded);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedUnit =
      form.unitChoice === 'CUSTOM' ? form.customUnit.trim().toUpperCase() : form.unitChoice;
    if (!resolvedUnit) {
      toast.error('Unit required', 'Please enter a unit name (e.g. PACKET, BOX, KG).');
      return;
    }

    const wholesalePricePaise = form.wholesalePriceStr.trim()
      ? rupeesToPaise(form.wholesalePriceStr)
      : null;
    const retailPricePaise = form.retailPriceStr.trim()
      ? rupeesToPaise(form.retailPriceStr)
      : null;

    if (
      (wholesalePricePaise === null || wholesalePricePaise <= 0) &&
      (retailPricePaise === null || retailPricePaise <= 0)
    ) {
      toast.error(
        'Selling price required',
        'Enter at least one selling price (Wholesale or Retail). Both are recommended.',
      );
      return;
    }

    setSaving(true);
    try {
      const basePayload = {
        name: form.name,
        sku: form.sku,
        barcode: '',
        hsnCode: form.hsnCode,
        description: '',
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        unit: resolvedUnit,
        purchasePricePaise: form.purchasePricePaise,
        sellingPricePaise: wholesalePricePaise ?? retailPricePaise ?? 0,
        wholesalePricePaise,
        wholesaleGstMode: form.wholesaleGstMode,
        retailPricePaise,
        retailGstMode: form.retailGstMode,
        mrpPaise: null,
        gstBps: form.gstBps,
        minStockMilli: qtyToMilli(form.minStockQty || '0'),
      };

      if (form.id) {
        await unwrapApi(
          window.api.products.update({
            ...basePayload,
            id: form.id,
            isActive: form.isActive,
          }),
        );
        toast.success('Product updated');
      } else {
        await unwrapApi(
          window.api.products.create({
            ...basePayload,
            stockMilli: qtyToMilli(form.stockQty || '0'),
          }),
        );
        toast.success('Product added');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error('Unable to save product', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async () => {
    if (!toggleTarget) return;
    await unwrapApi(window.api.products.toggleActive(toggleTarget.id, !toggleTarget.isActive));
    toast.success(toggleTarget.isActive ? 'Product deactivated' : 'Product reactivated');
    setToggleTarget(null);
    await loadData();
  };

  const handleDeleteProduct = async () => {
    if (!deleteTarget) return;
    await unwrapApi(window.api.products.delete(deleteTarget.id));
    toast.success('Product deleted');
    setDeleteTarget(null);
    await loadData();
  };

  // Category CRUD handlers
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setCatSaving(true);
    try {
      if (catEditId) {
        await unwrapApi(
          window.api.categories.update({
            id: catEditId,
            name: catName.trim(),
            description: catDesc.trim(),
          }),
        );
        toast.success('Category updated');
      } else {
        await unwrapApi(
          window.api.categories.create({
            name: catName.trim(),
            description: catDesc.trim(),
          }),
        );
        toast.success('Category added');
      }
      setCatEditId(null);
      setCatName('');
      setCatDesc('');
      await loadData();
    } catch (err) {
      toast.error('Category save failed', err instanceof Error ? err.message : undefined);
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async () => {
    if (!catDeleteTarget) return;
    await unwrapApi(window.api.categories.delete(catDeleteTarget.id));
    toast.success('Category deleted');
    setCatDeleteTarget(null);
    if (categoryFilter === String(catDeleteTarget.id)) {
      setCategoryFilter('');
    }
    await loadData();
  };

  const handleChooseImportFile = async () => {
    setBulkLoading(true);
    try {
      const preview = await unwrapApi(window.api.products.previewBulkImport());
      if (preview.filePath) {
        setBulkPreview(preview);
        setBulkPreviewTab('matched');
      }
    } catch (err) {
      toast.error('Failed to read price list', err instanceof Error ? err.message : undefined);
    } finally {
      setBulkLoading(false);
    }
  };

  const handleApplyBulkImport = async () => {
    if (!bulkPreview || bulkPreview.matched.length === 0) return;
    setBulkApplying(true);
    try {
      const res = await unwrapApi(
        window.api.products.applyBulkImport({
          rows: bulkPreview.matched.map((r) => ({
            productId: r.productId,
            newWholesalePaise: r.newWholesalePaise,
            newWholesaleGstMode: r.newWholesaleGstMode,
            newRetailPaise: r.newRetailPaise,
            newRetailGstMode: r.newRetailGstMode,
          })),
        }),
      );
      toast.success('Bulk prices updated', `${res.updatedCount} product(s) updated cleanly.`);
      setBulkPreview(null);
      setBulkModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error('Failed to apply price update', err instanceof Error ? err.message : undefined);
    } finally {
      setBulkApplying(false);
    }
  };

  const selectedProducts = products.filter((p) => selectedIds.includes(p.id));
  const parsedRupeeAmount = parseStrictRupeesToPaise(rupeeAmountStr, { allowZero: false });
  const rupeeAmountPaise =
    parsedRupeeAmount.ok && parsedRupeeAmount.valuePaise !== null
      ? parsedRupeeAmount.valuePaise
      : null;
  const rupeeAmountError =
    rupeeAmountStr.trim() === ''
      ? 'Enter a positive rupee amount (e.g. 5 or 2.50)'
      : !parsedRupeeAmount.ok
        ? parsedRupeeAmount.reason
        : parsedRupeeAmount.valuePaise === null
          ? 'Enter a positive rupee amount (e.g. 5 or 2.50)'
          : undefined;
  const rupeePreview = buildRupeePriceChangePreview(
    selectedProducts,
    rupeeTarget,
    rupeeDirection,
    rupeeAmountPaise,
  );

  const handleApplyRupeePriceChange = async () => {
    if (selectedIds.length === 0) {
      toast.error('Select products', 'Tick one or more products in the table first.');
      return;
    }
    if (!parsedRupeeAmount.ok || parsedRupeeAmount.valuePaise === null) {
      toast.error('Invalid amount', rupeeAmountError ?? 'Enter a valid rupee amount.');
      return;
    }
    if (rupeePreview.hasErrors) {
      toast.error(
        'Price cannot drop below ₹0.00',
        'Reduce the amount or deselect products whose new price would become negative.',
      );
      return;
    }
    if (rupeePreview.updatableCount === 0) {
      toast.info(
        'Nothing to update',
        'None of the selected products have a price set for the chosen price list.',
      );
      return;
    }
    setBulkApplying(true);
    try {
      const res = await unwrapApi(
        window.api.products.applyRupeePriceChange({
          productIds: selectedIds,
          target: rupeeTarget,
          direction: rupeeDirection,
          amountPaise: parsedRupeeAmount.valuePaise,
        }),
      );
      toast.success(
        'Prices adjusted',
        `Updated ${res.updatedCount} product(s)${res.skippedCount > 0 ? `, skipped ${res.skippedCount} (no price)` : ''}.`,
      );
      setBulkModalOpen(false);
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      toast.error('Rupee price update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBulkApplying(false);
    }
  };
  const formRetailPaise = form.retailPriceStr.trim() ? rupeesToPaise(form.retailPriceStr) : null;
  const retailBelowPurchase =
    formRetailPaise !== null && formRetailPaise > 0 && formRetailPaise < form.purchasePricePaise;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products & Categories"
        subtitle="Manage disposable products, packaging items, baking supplies, Retail & Wholesale prices, GST slabs, and stock alerts."
        actions={
          <>
            {canBulkPriceUpdate && (
              <Button
                variant="secondary"
                icon={<FileSpreadsheet strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />}
                onClick={() => setProductImportModalOpen(true)}
              >
                Import Products
              </Button>
            )}
            {canBulkPriceUpdate && (
              <Button
                variant="secondary"
                icon={<Upload strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />}
                onClick={() => {
                  setBulkTab(selectedIds.length > 0 ? 'rupee' : 'import');
                  setBulkModalOpen(true);
                }}
              >
                Bulk Price Update{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
              </Button>
            )}
            {canManageCategories && (
              <Button
                variant="secondary"
                icon={<FolderTree strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />}
                onClick={() => {
                  setCatEditId(null);
                  setCatName('');
                  setCatDesc('');
                  setCatModalOpen(true);
                }}
              >
                Categories
              </Button>
            )}
            <Button
              icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              onClick={openCreate}
            >
              Add Product
            </Button>
          </>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by product name or product code..."
            className="min-w-[220px] flex-1"
          />
          <select
            aria-label="Filter by product category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by price missing"
            value={priceMissingFilter}
            onChange={(e) =>
              setPriceMissingFilter(e.target.value as '' | 'ANY' | 'RETAIL' | 'WHOLESALE')
            }
            className="h-10 rounded-[8px] border border-olive-border bg-white px-3 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
          >
            <option value="">All Price Status</option>
            <option value="RETAIL">Retail Price Missing</option>
            <option value="WHOLESALE">Wholesale Price Missing</option>
            <option value="ANY">Any Price Missing</option>
          </select>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-olive-border bg-olive-pale px-3 text-[13px] font-semibold text-olive-dark">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
              className="h-4 w-4 rounded border-olive-border accent-olive-primary"
            />
            Low Stock Only
          </label>
        </div>

        {loading ? (
          <LoadingState label="Loading products..." />
        ) : loadError ? (
          <div className="p-4">
            <ErrorState message={loadError} onRetry={() => void loadData()} />
          </div>
        ) : products.length === 0 ? (
          (() => {
            const hasFilters = Boolean(
              search || categoryFilter || priceMissingFilter || lowStockOnly,
            );
            return (
              <EmptyState
                icon={<Package strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                title={hasFilters ? 'No matching products' : 'No products found'}
                description={
                  hasFilters
                    ? 'Clear your search or filters to see all items in your catalog.'
                    : 'Add your disposable, packaging, or baking supply products to start billing.'
                }
                action={
                  hasFilters ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSearch('');
                        setCategoryFilter('');
                        setPriceMissingFilter('');
                        setLowStockOnly(false);
                      }}
                    >
                      Clear Filters
                    </Button>
                  ) : (
                    <Button onClick={openCreate}>Add First Product</Button>
                  )
                }
              />
            );
          })()
        ) : (
          <div className="overflow-x-auto">
            <table className="ui-table text-[13px]">
              <thead>
                <tr>
                  {canBulkPriceUpdate && (
                    <th className="w-[34px] !px-2">
                      <input
                        type="checkbox"
                        aria-label="Select all products"
                        checked={
                          products.length > 0 && products.every((p) => selectedIds.includes(p.id))
                        }
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? products.map((p) => p.id) : [])
                        }
                        className="h-4 w-4 rounded border-olive-border accent-olive-primary"
                      />
                    </th>
                  )}
                  <SortableHeader
                    label="Product Name"
                    active={sortBy === 'name'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'name') setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('name');
                        setSortDir('asc');
                      }
                    }}
                    className="!px-2"
                  />
                  <SortableHeader
                    label="Code"
                    active={sortBy === 'sku'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'sku') setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('sku');
                        setSortDir('asc');
                      }
                    }}
                    className="!px-1.5"
                  />
                  <th className="!px-1.5">Category</th>
                  <th className="!px-1.5">Unit</th>
                  <th className="!px-1.5 text-right">Purchase</th>
                  <SortableHeader
                    label="Retail"
                    align="right"
                    active={sortBy === 'retail'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'retail') setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('retail');
                        setSortDir('asc');
                      }
                    }}
                    className="!px-1.5 text-right"
                  />
                  <SortableHeader
                    label="Wholesale"
                    align="right"
                    active={sortBy === 'wholesale'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'wholesale')
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('wholesale');
                        setSortDir('asc');
                      }
                    }}
                    className="!px-1.5 text-right"
                  />
                  <th className="!px-1.5 text-right">GST</th>
                  <SortableHeader
                    label="Stock"
                    align="right"
                    active={sortBy === 'stockMilli'}
                    direction={sortDir}
                    onClick={() => {
                      if (sortBy === 'stockMilli')
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                      else {
                        setSortBy('stockMilli');
                        setSortDir('desc');
                      }
                    }}
                    className="!px-1.5 text-right"
                  />
                  <th className="!px-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {[...products]
                  .sort((a, b) => {
                    let cmp = 0;
                    if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
                    else if (sortBy === 'sku') cmp = a.sku.localeCompare(b.sku);
                    else if (sortBy === 'retail')
                      cmp = (a.retailPricePaise ?? -1) - (b.retailPricePaise ?? -1);
                    else if (sortBy === 'wholesale')
                      cmp = (a.wholesalePricePaise ?? -1) - (b.wholesalePricePaise ?? -1);
                    else cmp = a.stockMilli - b.stockMilli;
                    return sortDir === 'asc' ? cmp : -cmp;
                  })
                  .map((p) => {
                  const isOut = p.stockMilli <= 0;
                  const isLow = p.stockMilli > 0 && p.stockMilli <= p.minStockMilli;
                  const isSelected = selectedIds.includes(p.id);
                  return (
                    <tr key={p.id}>
                      {canBulkPriceUpdate && (
                        <td className="!px-2">
                          <input
                            type="checkbox"
                            aria-label={`Select ${p.name}`}
                            checked={isSelected}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, p.id]
                                  : prev.filter((id) => id !== p.id),
                              )
                            }
                            className="h-4 w-4 rounded border-olive-border accent-olive-primary"
                          />
                        </td>
                      )}
                      <td className="!px-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="max-w-[155px] truncate font-medium text-olive-ink"
                            title={p.name}
                          >
                            {p.name}
                          </span>
                          {!p.isActive && <Badge tone="slate">Inactive</Badge>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap !px-1.5 font-mono text-[12px] text-olive-muted">
                        {p.sku}
                      </td>
                      <td
                        className="max-w-[105px] truncate !px-1.5 text-olive-muted"
                        title={p.categoryName || 'Uncategorized'}
                      >
                        {p.categoryName || 'Uncategorized'}
                      </td>
                      <td className="whitespace-nowrap !px-1.5 text-[12px] font-semibold text-olive-dark">
                        {p.unit}
                      </td>
                      <td className="whitespace-nowrap !px-1.5 text-right tabular-nums text-olive-muted">
                        {formatINR(p.purchasePricePaise)}
                      </td>
                      <td className="whitespace-nowrap !px-1.5 text-right tabular-nums">
                        {p.retailPriceMissing ? (
                          <Badge tone="amber">Retail missing</Badge>
                        ) : (
                          <div>
                            <span className="font-semibold text-olive-dark">
                              {formatINR(p.retailPricePaise ?? 0)}
                            </span>
                            <span className="ml-1 text-[10px] text-olive-muted">
                              {p.retailGstMode === 'INCLUSIVE' ? 'Incl.' : 'Excl.'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap !px-1.5 text-right tabular-nums">
                        {p.wholesalePriceMissing ? (
                          <Badge tone="red">Missing</Badge>
                        ) : (
                          <div>
                            <span className="font-semibold text-olive-dark">
                              {formatINR(p.wholesalePricePaise ?? 0)}
                            </span>
                            <span className="ml-1 text-[10px] text-olive-muted">
                              {p.wholesaleGstMode === 'INCLUSIVE' ? 'Incl.' : 'Excl.'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap !px-1.5 text-right text-[12px] tabular-nums text-olive-muted">
                        {formatGstRate(p.gstBps)}
                      </td>
                      <td className="whitespace-nowrap !px-1.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-semibold tabular-nums text-olive-ink">
                            {formatQty(p.stockMilli, p.unit)}
                          </span>
                          <StatusBadge
                            status={isOut ? 'OUT_OF_STOCK' : isLow ? 'LOW_STOCK' : 'IN_STOCK'}
                          />
                        </div>
                      </td>
                      <td className="whitespace-nowrap !px-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Edit2 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                            onClick={() => openEdit(p)}
                            title={`Edit ${p.name}`}
                          >
                            Edit
                          </Button>
                          {canDeleteProduct && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Power strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                                onClick={() => setToggleTarget(p)}
                                title={p.isActive ? 'Deactivate Product' : 'Activate Product'}
                                aria-label={p.isActive ? 'Deactivate Product' : 'Activate Product'}
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={
                                  <Trash2
                                    strokeWidth={1.75}
                                    className="h-[18px] w-[18px] text-olive-danger"
                                  />
                                }
                                onClick={() => setDeleteTarget(p)}
                                title="Delete Product"
                                aria-label="Delete Product"
                              />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add / Edit Product Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        hasUnsavedChanges={JSON.stringify(form) !== JSON.stringify(initialFormSnapshot)}
        title={form.id ? 'Edit Product' : 'Add New Product'}
        subtitle="Enter item identity, pricing, GST slab, and minimum stock threshold."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="product-form" loading={saving}>
              {form.id ? 'Save Changes' : 'Save Product'}
            </Button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSave} className="space-y-5">
          {/* Group 1: Item Identity */}
          <div className="space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Item Details
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Input
                label="Product Name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. 8x8 Paper Plate (100 Pcs)"
              />
              <Input
                label="Product Code"
                required
                value={form.sku}
                className="font-mono uppercase"
                onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                placeholder="e.g. PP-8X8-100"
              />
              <Select
                label="Category"
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              >
                <option value="">Uncategorized</option>
                {categories
                  .filter((c) => c.isActive || String(c.id) === form.categoryId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Unit"
                  required
                  value={form.unitChoice}
                  onChange={(e) => setForm({ ...form, unitChoice: e.target.value })}
                >
                  {PRODUCT_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                  <option value="CUSTOM">Custom Unit...</option>
                </Select>
                {form.unitChoice === 'CUSTOM' ? (
                  <Input
                    label="Custom Unit"
                    required
                    value={form.customUnit}
                    className="uppercase"
                    onChange={(e) => setForm({ ...form, customUnit: e.target.value.toUpperCase() })}
                    placeholder="e.g. CASE"
                  />
                ) : (
                  <Input
                    label="HSN Code (Optional)"
                    value={form.hsnCode}
                    className="font-mono"
                    onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                    placeholder="e.g. 4823"
                  />
                )}
              </div>
              {form.unitChoice === 'CUSTOM' && (
                <Input
                  label="HSN Code (Optional)"
                  value={form.hsnCode}
                  className="font-mono"
                  onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                  placeholder="e.g. 4823"
                />
              )}
            </div>
          </div>

          {/* Group 2: Dual Pricing & GST */}
          <div className="space-y-4 border-t border-olive-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
                Pricing &amp; GST
              </p>
              <span className="text-[12px] text-olive-muted">
                Enter at least one selling price (both Retail &amp; Wholesale recommended)
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <CurrencyInput
                label="Purchase Price (₹)"
                required
                valuePaise={form.purchasePricePaise}
                onChangePaise={(v) => setForm({ ...form, purchasePricePaise: v })}
              />
              <Select
                label="GST Rate"
                value={form.gstBps}
                onChange={(e) => setForm({ ...form, gstBps: Number(e.target.value) })}
              >
                {GST_RATE_SLABS.map((s) => (
                  <option key={s.bps} value={s.bps}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-[10px] border border-olive-border bg-olive-pale/50 p-3">
                <p className="text-[12px] font-semibold text-olive-dark">Wholesale Price</p>
                <Input
                  label="Wholesale Price (₹)"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Leave blank if missing"
                  value={form.wholesalePriceStr}
                  onChange={(e) => setForm({ ...form, wholesalePriceStr: e.target.value })}
                />
                <Select
                  label="Wholesale GST Mode"
                  value={form.wholesaleGstMode}
                  onChange={(e) =>
                    setForm({ ...form, wholesaleGstMode: e.target.value as GstMode })
                  }
                >
                  <option value="EXCLUSIVE">GST Exclusive (+ GST added)</option>
                  <option value="INCLUSIVE">GST Inclusive (tax included)</option>
                </Select>
              </div>

              <div className="space-y-3 rounded-[10px] border border-olive-border bg-olive-pale/50 p-3">
                <p className="text-[12px] font-semibold text-olive-dark">Retail Price</p>
                <Input
                  label="Retail Price (₹)"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Leave blank if missing"
                  value={form.retailPriceStr}
                  onChange={(e) => setForm({ ...form, retailPriceStr: e.target.value })}
                />
                <Select
                  label="Retail GST Mode"
                  value={form.retailGstMode}
                  onChange={(e) =>
                    setForm({ ...form, retailGstMode: e.target.value as GstMode })
                  }
                >
                  <option value="EXCLUSIVE">GST Exclusive (+ GST added)</option>
                  <option value="INCLUSIVE">GST Inclusive (tax included)</option>
                </Select>
              </div>
            </div>

            {retailBelowPurchase && (
              <div className="flex items-center gap-2 rounded-[8px] border border-[#EED9A4] bg-olive-warningBg px-3 py-2 text-[13px] text-olive-warning">
                <AlertTriangle strokeWidth={1.75} className="h-[18px] w-[18px] shrink-0" />
                <span>
                  Warning: Retail price ({formatINR(formRetailPaise ?? 0)}) is lower than Purchase
                  price ({formatINR(form.purchasePricePaise)}).
                </span>
              </div>
            )}
          </div>

          {/* Group 3: Stock Levels */}
          <div className="space-y-3 border-t border-olive-border pt-4">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Inventory Thresholds
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {!form.id && (
                <Input
                  label="Opening Stock"
                  type="number"
                  step="0.001"
                  min="0"
                  value={form.stockQty}
                  onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
                  hint="Supports decimal quantities (e.g. 2.5)"
                />
              )}
              <Input
                label="Minimum Stock (Alert Level)"
                type="number"
                step="0.001"
                min="0"
                value={form.minStockQty}
                onChange={(e) => setForm({ ...form, minStockQty: e.target.value })}
                hint="Low-stock alert triggers at or below this quantity"
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Manage Categories Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        hasUnsavedChanges={Boolean(catName.trim() || catDesc.trim())}
        title="Product Categories"
        subtitle="Create, edit, or remove product categories for GARUDA PACKS."
        maxWidthClass="max-w-2xl"
        footer={
          <Button variant="secondary" onClick={() => setCatModalOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="space-y-5">
          <form
            onSubmit={handleSaveCategory}
            className="grid grid-cols-1 gap-3 rounded-[12px] border border-olive-border bg-olive-pale/60 p-4 md:grid-cols-5"
          >
            <div className="md:col-span-2">
              <Input
                label="Category Name"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Cake Boxes"
              />
            </div>
            <div className="md:col-span-2">
              <Input
                label="Description (Optional)"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Short note..."
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" loading={catSaving} className="w-full">
                {catEditId ? 'Update' : 'Add'}
              </Button>
              {catEditId && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCatEditId(null);
                    setCatName('');
                    setCatDesc('');
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
          </form>

          <div className="max-h-72 overflow-y-auto rounded-[12px] border border-olive-border">
            <table className="ui-table text-[13px]">
              <thead>
                <tr>
                  <th>Category</th>
                  <th className="text-right">Products</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((cat) => (
                  <tr key={cat.id}>
                    <td>
                      <p className="font-semibold text-olive-dark">{cat.name}</p>
                      {cat.description && (
                        <p className="text-[12px] text-olive-muted">{cat.description}</p>
                      )}
                    </td>
                    <td className="text-right tabular-nums text-olive-muted">
                      {cat.productCount ?? 0}
                    </td>
                    <td className="text-right">
                      <div className="inline-flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Edit2 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                          onClick={() => {
                            setCatEditId(cat.id);
                            setCatName(cat.name);
                            setCatDesc(cat.description);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={
                            <Trash2
                              strokeWidth={1.75}
                              className="h-[18px] w-[18px] text-olive-danger"
                            />
                          }
                          onClick={() => setCatDeleteTarget(cat)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleActive}
        title={toggleTarget?.isActive ? 'Deactivate Product?' : 'Reactivate Product?'}
        message={
          toggleTarget?.isActive
            ? `Deactivating "${toggleTarget.name}" hides it from new billing while keeping past records intact.`
            : `Reactivate "${toggleTarget?.name}" for billing and purchases?`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Reactivate'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteProduct}
        title="Delete Product?"
        message={`Permanently delete "${deleteTarget?.name}"? Products with existing sales or purchases cannot be deleted and should be deactivated instead.`}
        confirmLabel="Delete Product"
        variant="danger"
      />

      <ConfirmDialog
        open={!!catDeleteTarget}
        onClose={() => setCatDeleteTarget(null)}
        onConfirm={handleDeleteCategory}
        title="Delete Category?"
        message={`Delete category "${catDeleteTarget?.name}"? Any products in this category will become Uncategorized.`}
        confirmLabel="Delete Category"
        variant="danger"
      />

      {/* Admin-Only Bulk Price Update & Rupee Price Change Modal */}
      {canBulkPriceUpdate && (
        <BulkProductImportModal
          open={productImportModalOpen}
          onClose={() => setProductImportModalOpen(false)}
          onImported={loadData}
        />
      )}
      {canBulkPriceUpdate && (
        <Modal
          open={bulkModalOpen}
          onClose={() => setBulkModalOpen(false)}
          title="Bulk Price Update"
          subtitle="Import Retail & Wholesale price lists from CSV / Excel (.xlsx) or adjust selected items by a fixed rupee (₹) amount."
          maxWidthClass="max-w-4xl"
          footer={
            <>
              <Button variant="secondary" onClick={() => setBulkModalOpen(false)}>
                Close
              </Button>
              {bulkTab === 'import' && bulkPreview && bulkPreview.matched.length > 0 && (
                <Button
                  loading={bulkApplying}
                  onClick={() => void handleApplyBulkImport()}
                >
                  Apply {bulkPreview.matched.length} Matched Updates
                </Button>
              )}
              {bulkTab === 'rupee' && (
                <Button
                  loading={bulkApplying}
                  disabled={
                    selectedProducts.length === 0 ||
                    rupeeAmountPaise === null ||
                    rupeePreview.hasErrors ||
                    rupeePreview.updatableCount === 0
                  }
                  onClick={() => void handleApplyRupeePriceChange()}
                >
                  {rupeeAmountPaise !== null
                    ? `Apply ${rupeeDirection === 'INCREASE' ? '+' : '-'}${formatINR(rupeeAmountPaise)} (${rupeePreview.updatableCount} Items)`
                    : `Apply Price Change (${selectedProducts.length} Items)`}
                </Button>
              )}
            </>
          }
        >
          <div className="space-y-4">
            <SegmentedControl
              ariaLabel="Bulk update mode"
              value={bulkTab}
              onChange={(val) => setBulkTab(val as 'import' | 'rupee')}
              options={[
                { value: 'import', label: 'Import CSV / Excel (.xlsx)' },
                {
                  value: 'rupee',
                  label: 'Rupee Price Change (₹)',
                  badge: selectedProducts.length > 0 ? selectedProducts.length : undefined,
                },
              ]}
            />

            {bulkTab === 'import' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-olive-border bg-olive-pale/60 p-4">
                  <div className="space-y-1 text-[13px] text-olive-ink">
                    <p className="font-semibold">
                      Match by Product Code (SKU) — Preview Before Saving
                    </p>
                    <p className="text-[12px] text-olive-muted">
                      Expected headers:{' '}
                      <span className="font-mono">
                        Product Code, Wholesale Price, Wholesale GST Mode, Retail Price, Retail GST Mode
                      </span>
                    </p>
                  </div>
                  <Button
                    icon={<FileSpreadsheet strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                    loading={bulkLoading}
                    onClick={() => void handleChooseImportFile()}
                  >
                    Choose CSV / Excel File
                  </Button>
                </div>

                {bulkPreview && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="font-medium text-olive-ink">
                        File: <strong className="font-mono">{bulkPreview.fileName}</strong> (
                        {bulkPreview.totalRows} data rows)
                      </span>
                      <span className="text-[12px] font-medium text-olive-muted">
                        Preview only — no prices updated until you confirm below
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <button
                        type="button"
                        onClick={() => setBulkPreviewTab('matched')}
                        className={`rounded-[10px] border p-3 text-left transition-colors ${
                          bulkPreviewTab === 'matched'
                            ? 'border-olive-primary bg-olive-light/60'
                            : 'border-olive-border bg-white'
                        }`}
                      >
                        <p className="text-[11px] font-semibold uppercase text-olive-muted">
                          Matched Rows
                        </p>
                        <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-success">
                          {bulkPreview.matched.length}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkPreviewTab('unmatched')}
                        className={`rounded-[10px] border p-3 text-left transition-colors ${
                          bulkPreviewTab === 'unmatched'
                            ? 'border-olive-primary bg-olive-light/60'
                            : 'border-olive-border bg-white'
                        }`}
                      >
                        <p className="text-[11px] font-semibold uppercase text-olive-muted">
                          Unmatched SKUs
                        </p>
                        <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-warning">
                          {bulkPreview.unmatched.length}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkPreviewTab('invalid')}
                        className={`rounded-[10px] border p-3 text-left transition-colors ${
                          bulkPreviewTab === 'invalid'
                            ? 'border-olive-primary bg-olive-light/60'
                            : 'border-olive-border bg-white'
                        }`}
                      >
                        <p className="text-[11px] font-semibold uppercase text-olive-muted">
                          Invalid Rows
                        </p>
                        <p className="mt-1 text-[20px] font-bold tabular-nums text-olive-danger">
                          {bulkPreview.invalid.length}
                        </p>
                      </button>
                    </div>

                    <div className="max-h-72 overflow-y-auto rounded-[12px] border border-olive-border">
                      {bulkPreviewTab === 'matched' ? (
                        bulkPreview.matched.length === 0 ? (
                          <div className="p-6 text-center text-[13px] text-olive-muted">
                            No matching product codes found in this file.
                          </div>
                        ) : (
                          <table className="ui-table text-[12px]">
                            <thead>
                              <tr>
                                <th>Row</th>
                                <th>Code</th>
                                <th>Product</th>
                                <th className="text-right">Old Wholesale</th>
                                <th className="text-right">New Wholesale</th>
                                <th className="text-right">Old Retail</th>
                                <th className="text-right">New Retail</th>
                              </tr>
                            </thead>
                            <tbody>
                              {bulkPreview.matched.map((r) => (
                                <tr key={r.productId}>
                                  <td className="tabular-nums text-olive-muted">{r.rowNumber}</td>
                                  <td className="font-mono">{r.sku}</td>
                                  <td className="max-w-[160px] truncate" title={r.productName}>
                                    {r.productName}
                                  </td>
                                  <td className="text-right tabular-nums text-olive-muted">
                                    {r.oldWholesalePaise !== null
                                      ? `${formatINR(r.oldWholesalePaise)} (${r.oldWholesaleGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'})`
                                      : 'Missing'}
                                  </td>
                                  <td className="text-right font-semibold tabular-nums text-olive-dark">
                                    {r.newWholesalePaise !== null
                                      ? `${formatINR(r.newWholesalePaise)} (${r.newWholesaleGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'})`
                                      : 'Missing'}
                                  </td>
                                  <td className="text-right tabular-nums text-olive-muted">
                                    {r.oldRetailPaise !== null
                                      ? `${formatINR(r.oldRetailPaise)} (${r.oldRetailGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'})`
                                      : 'Missing'}
                                  </td>
                                  <td className="text-right font-semibold tabular-nums text-olive-dark">
                                    {r.newRetailPaise !== null
                                      ? `${formatINR(r.newRetailPaise)} (${r.newRetailGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'})`
                                      : 'Missing'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )
                      ) : bulkPreviewTab === 'unmatched' ? (
                        bulkPreview.unmatched.length === 0 ? (
                          <div className="p-6 text-center text-[13px] text-olive-muted">
                            All product codes matched existing items.
                          </div>
                        ) : (
                          <table className="ui-table text-[12px]">
                            <thead>
                              <tr>
                                <th>Row</th>
                                <th>Product Code</th>
                                <th>Name in File</th>
                                <th>Wholesale Raw</th>
                                <th>Retail Raw</th>
                              </tr>
                            </thead>
                            <tbody>
                              {bulkPreview.unmatched.map((r) => (
                                <tr key={`${r.rowNumber}-${r.sku}`}>
                                  <td className="tabular-nums text-olive-muted">{r.rowNumber}</td>
                                  <td className="font-mono font-semibold text-olive-warning">{r.sku}</td>
                                  <td>{r.productName || '—'}</td>
                                  <td>{r.wholesaleRaw || '—'}</td>
                                  <td>{r.retailRaw || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )
                      ) : bulkPreview.invalid.length === 0 ? (
                        <div className="p-6 text-center text-[13px] text-olive-muted">
                          No invalid rows in this file.
                        </div>
                      ) : (
                        <table className="ui-table text-[12px]">
                          <thead>
                            <tr>
                              <th>Row</th>
                              <th>Product Code</th>
                              <th>Validation Error</th>
                            </tr>
                          </thead>
                          <tbody>
                            {bulkPreview.invalid.map((r, idx) => (
                              <tr key={`${r.rowNumber}-${idx}`}>
                                <td className="tabular-nums text-olive-muted">{r.rowNumber}</td>
                                <td className="font-mono">{r.sku}</td>
                                <td className="text-olive-danger">{r.reason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {selectedProducts.length === 0 ? (
                  <EmptyState
                    icon={<IndianRupee strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                    title="No products selected"
                    description="Tick the checkboxes next to products in the table first, then open Bulk Price Update."
                  />
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <Select
                        label="Apply To Price List"
                        value={rupeeTarget}
                        onChange={(e) => setRupeeTarget(e.target.value as BulkPriceTarget)}
                      >
                        <option value="BOTH">Both Retail &amp; Wholesale</option>
                        <option value="WHOLESALE">Wholesale Price Only</option>
                        <option value="RETAIL">Retail Price Only</option>
                      </Select>

                      <div className="space-y-1">
                        <label className="block text-[12px] font-semibold text-olive-ink">
                          Direction
                        </label>
                        <SegmentedControl
                          ariaLabel="Price adjustment direction"
                          value={rupeeDirection}
                          onChange={(val) => setRupeeDirection(val as PriceAdjustmentDirection)}
                          options={[
                            { value: 'INCREASE', label: 'Increase (+)' },
                            { value: 'DECREASE', label: 'Decrease (-)' },
                          ]}
                        />
                      </div>

                      <Input
                        label="Amount (₹)"
                        type="text"
                        inputMode="decimal"
                        value={rupeeAmountStr}
                        onChange={(e) => setRupeeAmountStr(e.target.value)}
                        error={rupeeAmountError}
                        placeholder="e.g. 5 or 2.50"
                        hint={
                          rupeeAmountPaise !== null
                            ? `${rupeeDirection === 'INCREASE' ? '+' : '-'}${formatINR(rupeeAmountPaise)} per item`
                            : undefined
                        }
                      />
                    </div>

                    {rupeePreview.hasErrors && (
                      <div className="flex items-start gap-2 rounded-[10px] border border-olive-danger/40 bg-red-50 px-3 py-2 text-[12px] font-medium text-olive-danger">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          One or more prices would drop below ₹0.00. Reduce the rupee amount or
                          deselect those products before applying.
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-olive-muted">
                      <span>
                        Previewing <strong>{selectedProducts.length}</strong> selected product(s)
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <Badge tone="green">Will Update: {rupeePreview.updatableCount}</Badge>
                        <Badge tone="slate">Skipped (no price): {rupeePreview.skippedCount}</Badge>
                        {rupeePreview.hasErrors && (
                          <Badge tone="red">
                            Errors: {rupeePreview.rows.filter((r) => r.hasError).length}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="max-h-64 overflow-y-auto rounded-[12px] border border-olive-border">
                      <table className="ui-table text-[12px]">
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th className="text-right">Wholesale (Old → New)</th>
                            <th className="text-right">Retail (Old → New)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rupeePreview.rows.map((row) => {
                            const renderCell = (cell: typeof row.wholesale) => {
                              if (!cell.applicable) {
                                return (
                                  <span className="text-olive-muted">
                                    {cell.oldPaise !== null ? `${formatINR(cell.oldPaise)} (unchanged)` : '—'}
                                  </span>
                                );
                              }
                              if (cell.status === 'SKIPPED_NO_PRICE') {
                                return <Badge tone="slate">Skipped (no price)</Badge>;
                              }
                              if (cell.status === 'ERROR_NEGATIVE') {
                                return (
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-olive-danger">
                                    {formatINR(cell.oldPaise ?? 0)} →{' '}
                                    <Badge tone="red">Error (&lt; ₹0.00)</Badge>
                                  </span>
                                );
                              }
                              if (cell.status === 'UPDATE' && cell.newPaise !== null && cell.oldPaise !== null) {
                                return (
                                  <span className="font-medium text-olive-dark">
                                    {formatINR(cell.oldPaise)} →{' '}
                                    <strong className="text-olive-primary">{formatINR(cell.newPaise)}</strong>
                                  </span>
                                );
                              }
                              return (
                                <span className="text-olive-muted">
                                  {cell.oldPaise !== null ? formatINR(cell.oldPaise) : '—'}
                                </span>
                              );
                            };

                            return (
                              <tr key={row.productId} className={row.hasError ? 'bg-red-50/40' : undefined}>
                                <td>
                                  <p className="font-medium text-olive-ink">{row.name}</p>
                                  <p className="font-mono text-[11px] text-olive-muted">{row.sku}</p>
                                </td>
                                <td className="text-right tabular-nums">{renderCell(row.wholesale)}</td>
                                <td className="text-right tabular-nums">{renderCell(row.retail)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};
