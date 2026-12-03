import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Package, Plus, Power } from 'lucide-react';
import { GST_RATE_SLABS, PRODUCT_UNITS } from '@shared/constants/gst';
import { CategoryDTO, ProductDTO } from '@shared/types/api';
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
  barcode: string;
  hsnCode: string;
  description: string;
  categoryId: string;
  unit: string;
  purchasePricePaise: number;
  sellingPricePaise: number;
  mrpPaise: number;
  gstBps: number;
  stockQty: string;
  minStockQty: string;
  isActive: boolean;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  sku: '',
  barcode: '',
  hsnCode: '',
  description: '',
  categoryId: '',
  unit: 'PCS',
  purchasePricePaise: 0,
  sellingPricePaise: 0,
  mrpPaise: 0,
  gstBps: 1800,
  stockQty: '0',
  minStockQty: '5',
  isActive: true,
};

export const ProductsPage: React.FC = () => {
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
    const timer = setTimeout(loadData, 180);
    return () => clearTimeout(timer);
  }, [loadData]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (p: ProductDTO) => {
    setForm({
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      hsnCode: p.hsnCode,
      description: p.description,
      categoryId: p.categoryId ? String(p.categoryId) : '',
      unit: p.unit,
      purchasePricePaise: p.purchasePricePaise,
      sellingPricePaise: p.sellingPricePaise,
      mrpPaise: p.mrpPaise ?? 0,
      gstBps: p.gstBps,
      stockQty: String(milliToQty(p.stockMilli)),
      minStockQty: String(milliToQty(p.minStockMilli)),
      isActive: p.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const basePayload = {
        name: form.name,
        sku: form.sku,
        barcode: form.barcode,
        hsnCode: form.hsnCode,
        description: form.description,
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        unit: form.unit,
        purchasePricePaise: form.purchasePricePaise,
        sellingPricePaise: form.sellingPricePaise,
        mrpPaise: form.mrpPaise > 0 ? form.mrpPaise : null,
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
        toast.success('Product added to catalogue');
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Product Catalogue</h2>
          <p className="text-xs text-slate-500">
            Manage SKUs, HSN codes, GST slabs, wholesale prices, and minimum stock thresholds.
          </p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
          Add Product
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by product name, SKU, HSN, or barcode..."
            className="w-72 flex-1 min-w-[240px]"
          />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 focus:border-brand-500 focus:outline-none"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
            />
            Low Stock Only
          </label>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading products...</div>
        ) : products.length === 0 ? (
          <EmptyState
            icon={<Package className="h-6 w-6" />}
            title="No products match your filters"
            description="Add wholesale products with SKU, HSN code, pricing, and GST rates to start billing."
            action={<Button onClick={openCreate}>Add Product</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Product / SKU</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">HSN</th>
                  <th className="px-4 py-3 text-right">Purchase</th>
                  <th className="px-4 py-3 text-right">Selling</th>
                  <th className="px-4 py-3 text-right">GST</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => {
                  const isOut = p.stockMilli <= 0;
                  const isLow = p.stockMilli > 0 && p.stockMilli <= p.minStockMilli;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{p.sku}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{p.categoryName || 'Uncategorized'}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{p.hsnCode || '—'}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {formatINR(p.purchasePricePaise)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">
                        {formatINR(p.sellingPricePaise)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {formatGstRate(p.gstBps)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <span
                          className={`font-semibold ${
                            isOut ? 'text-rose-600' : isLow ? 'text-amber-600' : 'text-slate-900'
                          }`}
                        >
                          {formatQty(p.stockMilli, p.unit)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={p.isActive ? 'green' : 'slate'}>
                          {p.isActive ? 'Active' : 'Inactive'}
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
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={<Power className="h-3.5 w-3.5" />}
                            onClick={() => setToggleTarget(p)}
                          >
                            {p.isActive ? 'Disable' : 'Enable'}
                          </Button>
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Edit Product' : 'Add New Product'}
        subtitle="Prices are saved in integer paise for exact GST billing"
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="product-form" loading={saving}>
              {form.id ? 'Update Product' : 'Save Product'}
            </Button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSave} className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <Input
              label="Product Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Toor Dal Premium 30kg Bag"
            />
          </div>
          <Input
            label="SKU / Product Code"
            required
            className="font-mono uppercase"
            value={form.sku}
            onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
            placeholder="SKU-1001"
          />
          <Select
            label="Category"
            value={form.categoryId}
            onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
          >
            <option value="">Uncategorized</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input
            label="HSN Code"
            className="font-mono"
            value={form.hsnCode}
            onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
            placeholder="e.g. 0713"
          />
          <Select
            label="Unit"
            required
            value={form.unit}
            onChange={(e) => setForm({ ...form, unit: e.target.value })}
          >
            {PRODUCT_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </Select>

          <CurrencyInput
            label="Purchase Price (Excl. GST)"
            required
            valuePaise={form.purchasePricePaise}
            onChangePaise={(p) => setForm({ ...form, purchasePricePaise: p })}
          />
          <CurrencyInput
            label="Wholesale Selling Price (Excl. GST)"
            required
            valuePaise={form.sellingPricePaise}
            onChangePaise={(p) => setForm({ ...form, sellingPricePaise: p })}
          />
          <CurrencyInput
            label="MRP (Optional)"
            valuePaise={form.mrpPaise}
            onChangePaise={(p) => setForm({ ...form, mrpPaise: p })}
          />

          <Select
            label="GST Rate"
            required
            value={form.gstBps}
            onChange={(e) => setForm({ ...form, gstBps: Number(e.target.value) })}
          >
            {GST_RATE_SLABS.map((s) => (
              <option key={s.bps} value={s.bps}>
                {s.label}
              </option>
            ))}
          </Select>

          {!form.id ? (
            <Input
              label={`Opening Stock (${form.unit})`}
              type="number"
              step="0.001"
              min="0"
              value={form.stockQty}
              onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
              hint="Tracked via Stock Movement ledger"
            />
          ) : (
            <Input
              label={`Current Stock (${form.unit})`}
              disabled
              value={form.stockQty}
              hint="Use Inventory -> Adjust Stock to change"
            />
          )}

          <Input
            label={`Minimum Stock Alert (${form.unit})`}
            type="number"
            step="0.001"
            min="0"
            value={form.minStockQty}
            onChange={(e) => setForm({ ...form, minStockQty: e.target.value })}
          />

          <Input
            label="Barcode (Optional)"
            value={form.barcode}
            onChange={(e) => setForm({ ...form, barcode: e.target.value })}
          />

          <div className="md:col-span-2">
            <Input
              label="Description / Pack Details"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggleActive}
        title={toggleTarget?.isActive ? 'Deactivate Product?' : 'Activate Product?'}
        message={
          toggleTarget?.isActive
            ? `Deactivating "${toggleTarget.name}" hides it from new billing/purchases while preserving all historical invoices and stock logs.`
            : `Reactivate "${toggleTarget?.name}" so it can be billed again?`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Activate'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
      />
    </div>
  );
};
