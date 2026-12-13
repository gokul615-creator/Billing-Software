import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, FolderTree, Package, Plus, Power, Trash2 } from 'lucide-react';
import { GST_RATE_SLABS, PRODUCT_UNITS } from '@shared/constants/gst';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO, CategoryDTO, ProductDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { formatGstRate } from '@shared/utils/gst';
import { formatQty, milliToQty, qtyToMilli } from '@shared/utils/quantity';
import { SearchInput } from '../components/common/SearchInput';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { CurrencyInput } from '../components/ui/CurrencyInput';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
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
  sellingPricePaise: number;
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
  sellingPricePaise: 0,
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
  const toast = useToast();
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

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
    try {
      const [prods, cats] = await Promise.all([
        unwrapApi(
          window.api.products.list({
            search: search || undefined,
            categoryId: categoryFilter ? Number(categoryFilter) : undefined,
            lowStockOnly,
          }),
        ),
        unwrapApi(window.api.categories.list()),
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      toast.error('Failed to load products', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, lowStockOnly, toast]);

  useEffect(() => {
    const timer = setTimeout(loadData, 160);
    return () => clearTimeout(timer);
  }, [loadData]);

  const openCreate = useCallback(() => {
    setForm(EMPTY_FORM);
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
    setForm({
      id: p.id,
      name: p.name,
      sku: p.sku,
      hsnCode: p.hsnCode,
      categoryId: p.categoryId ? String(p.categoryId) : '',
      unitChoice: isStandard ? p.unit : 'CUSTOM',
      customUnit: isStandard ? '' : p.unit,
      purchasePricePaise: p.purchasePricePaise,
      sellingPricePaise: p.sellingPricePaise,
      gstBps: p.gstBps,
      stockQty: String(milliToQty(p.stockMilli)),
      minStockQty: String(milliToQty(p.minStockMilli)),
      isActive: p.isActive,
    });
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
        sellingPricePaise: form.sellingPricePaise,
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-olive-dark">Products &amp; Categories</h2>
          <p className="text-xs text-olive-muted">
            Manage disposable products, packaging items, baking supplies, prices, GST rates, and stock thresholds.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canManageCategories && (
            <Button
              variant="outline"
              icon={<FolderTree className="h-4 w-4 text-olive-primary" />}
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
          <Button icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
            Add Product
          </Button>
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by product name or product code..."
            className="w-72 flex-1 min-w-[240px]"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-[8px] border border-olive-border bg-white px-3 text-sm text-olive-ink focus:border-olive-primary focus:outline-none"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-olive-border bg-olive-pale px-3 py-1.5 text-xs font-medium text-olive-dark">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-olive-border accent-olive-primary"
            />
            Low Stock Only
          </label>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-olive-muted">Loading products...</div>
        ) : products.length === 0 ? (
          <EmptyState
            icon={<Package className="h-6 w-6" />}
            title="No products found"
            description="Add your disposable, packaging, or baking supply products to start billing."
            action={<Button onClick={openCreate}>Add First Product</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-olive-border bg-olive-pale/70 text-xs font-semibold uppercase tracking-wide text-olive-muted">
                <tr>
                  <th className="px-4 py-3">Product Name</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3 text-right">Purchase Price</th>
                  <th className="px-4 py-3 text-right">Selling Price</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Current Stock</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {products.map((p) => {
                  const isOut = p.stockMilli <= 0;
                  const isLow = p.stockMilli > 0 && p.stockMilli <= p.minStockMilli;
                  return (
                    <tr key={p.id} className="hover:bg-olive-pale/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-olive-ink">{p.name}</span>
                          {!p.isActive && <Badge tone="slate">Inactive</Badge>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-olive-muted">
                        {p.sku}
                      </td>
                      <td className="px-4 py-3 text-xs text-olive-muted">
                        {p.categoryName || 'Uncategorized'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-olive-dark">
                        {p.unit}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-olive-muted">
                        {formatINR(p.purchasePricePaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-olive-dark">
                        {formatINR(p.sellingPricePaise)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right text-xs tabular-nums text-olive-muted">
                        {formatGstRate(p.gstBps)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Badge tone={isOut ? 'red' : isLow ? 'amber' : 'green'}>
                          {formatQty(p.stockMilli, p.unit)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Edit2 className="h-3.5 w-3.5" />}
                            onClick={() => openEdit(p)}
                          >
                            Edit
                          </Button>
                          {canDeleteProduct && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Power className="h-3.5 w-3.5" />}
                                onClick={() => setToggleTarget(p)}
                                title={p.isActive ? 'Deactivate' : 'Activate'}
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={<Trash2 className="h-3.5 w-3.5 text-olive-error" />}
                                onClick={() => setDeleteTarget(p)}
                                title="Delete Product"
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
        title={form.id ? 'Edit Product' : 'Add New Product'}
        subtitle="Enter product details, pricing, GST rate, and stock threshold"
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="product-form" loading={saving}>
              {form.id ? 'Save Changes' : 'Save Product'}
            </Button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSave} className="space-y-4">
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
            <div className="grid grid-cols-2 gap-2">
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

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <CurrencyInput
              label="Purchase Price (₹)"
              required
              valuePaise={form.purchasePricePaise}
              onChangePaise={(v) => setForm({ ...form, purchasePricePaise: v })}
            />
            <CurrencyInput
              label="Selling Price (₹)"
              required
              valuePaise={form.sellingPricePaise}
              onChangePaise={(v) => setForm({ ...form, sellingPricePaise: v })}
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
        </form>
      </Modal>

      {/* Manage Categories Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Product Categories"
        subtitle="Create, edit, or remove product categories for GARUDA PACKS"
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-5">
          <form
            onSubmit={handleSaveCategory}
            className="grid grid-cols-1 gap-3 rounded-[10px] border border-olive-border bg-olive-pale/50 p-4 md:grid-cols-5"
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
            <div className="flex items-end gap-1.5">
              <Button type="submit" loading={catSaving} className="w-full">
                {catEditId ? 'Update' : 'Add'}
              </Button>
              {catEditId && (
                <Button
                  variant="outline"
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

          <div className="max-h-72 overflow-y-auto rounded-[10px] border border-olive-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-olive-border bg-olive-pale/70 font-semibold uppercase text-olive-muted">
                <tr>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Products</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {categories.map((cat) => (
                  <tr key={cat.id} className="hover:bg-olive-pale/30">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-olive-dark">{cat.name}</p>
                      {cat.description && <p className="text-olive-muted">{cat.description}</p>}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-olive-muted">
                      {cat.productCount ?? 0}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Edit2 className="h-3.5 w-3.5" />}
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
                          icon={<Trash2 className="h-3.5 w-3.5 text-olive-error" />}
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
    </div>
  );
};
