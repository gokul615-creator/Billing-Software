import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownUp, Boxes, History } from 'lucide-react';
import { ProductDTO, StockMovementDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { formatQty, qtyToMilli } from '@shared/utils/quantity';
import { SearchInput } from '../components/common/SearchInput';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

export const InventoryPage: React.FC = () => {
  const toast = useToast();
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [movements, setMovements] = useState<StockMovementDTO[]>([]);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const [adjustModal, setAdjustModal] = useState(false);
  const [adjProductId, setAdjProductId] = useState<string>('');
  const [adjDirection, setAdjDirection] = useState<'IN' | 'OUT'>('IN');
  const [adjQty, setAdjQty] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjSaving, setAdjSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, movs] = await Promise.all([
        unwrapApi(
          window.api.products.list({
            search: search || undefined,
            lowStockOnly: lowOnly,
          }),
        ),
        unwrapApi(window.api.inventory.listMovements({ limit: 250 })),
      ]);
      setProducts(prods);
      setMovements(movs);
    } catch (err) {
      toast.error('Failed to load inventory', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, lowOnly, toast]);

  useEffect(() => {
    const t = setTimeout(loadData, 150);
    return () => clearTimeout(t);
  }, [loadData]);

  const totalCostValuation = products.reduce(
    (sum, p) => sum + Math.round((p.stockMilli * p.purchasePricePaise) / 1000),
    0,
  );
  const lowStockCount = products.filter((p) => p.stockMilli <= p.minStockMilli).length;

  const openAdjustment = (product?: ProductDTO) => {
    setAdjProductId(product ? String(product.id) : products[0] ? String(products[0].id) : '');
    setAdjDirection('IN');
    setAdjQty('1');
    setAdjReason('');
    setAdjustModal(true);
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjProductId) return;
    setAdjSaving(true);
    try {
      await unwrapApi(
        window.api.inventory.adjustStock({
          productId: Number(adjProductId),
          direction: adjDirection,
          qtyMilli: qtyToMilli(adjQty),
          reason: adjReason,
        }),
      );
      toast.success('Stock adjusted', 'Inventory quantity and movement ledger updated.');
      setAdjustModal(false);
      await loadData();
    } catch (err) {
      toast.error('Stock adjustment failed', err instanceof Error ? err.message : undefined);
    } finally {
      setAdjSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Inventory & Stock Control</h2>
          <p className="text-xs text-slate-500">
            Real-time stock levels, low-stock alerts, inventory valuation, and audit movement ledger.
          </p>
        </div>
        <Button icon={<ArrowDownUp className="h-4 w-4" />} onClick={() => openAdjustment()}>
          Manual Stock Adjustment
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Displayed SKUs</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{products.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Low / Out-of-Stock SKUs</p>
          <p className={`mt-1 text-xl font-bold tabular-nums ${lowStockCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
            {lowStockCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Inventory Cost Valuation</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{formatINR(totalCostValuation)}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setTab('stock')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
            tab === 'stock'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Boxes className="h-4 w-4" />
          Current Stock Levels
        </button>
        <button
          type="button"
          onClick={() => setTab('movements')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
            tab === 'movements'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <History className="h-4 w-4" />
          Stock Movement Ledger ({movements.length})
        </button>
      </div>

      {tab === 'stock' ? (
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search SKU or product name..."
              className="max-w-md flex-1"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={lowOnly}
                onChange={(e) => setLowOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
              />
              Show Low / Out of Stock Only
            </label>
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading inventory...</div>
          ) : products.length === 0 ? (
            <EmptyState
              icon={<Boxes className="h-6 w-6" />}
              title="No inventory items found"
              description="Add products first or adjust your filters."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Available</th>
                    <th className="px-4 py-3 text-right">Min Alert</th>
                    <th className="px-4 py-3 text-right">Cost Value</th>
                    <th className="px-4 py-3">Stock Health</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.map((p) => {
                    const isOut = p.stockMilli <= 0;
                    const isLow = p.stockMilli > 0 && p.stockMilli <= p.minStockMilli;
                    const val = Math.round((p.stockMilli * p.purchasePricePaise) / 1000);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{p.name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{p.sku}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{p.categoryName || '—'}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatQty(p.stockMilli, p.unit)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-500">
                          {formatQty(p.minStockMilli, p.unit)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-800">{formatINR(val)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={isOut ? 'red' : isLow ? 'amber' : 'green'}>
                            {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'Healthy'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button variant="outline" size="sm" onClick={() => openAdjustment(p)}>
                            Adjust
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date & Time</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3 text-right">Before</th>
                  <th className="px-4 py-3 text-right">Change</th>
                  <th className="px-4 py-3 text-right">After</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      No stock movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-slate-500">{m.createdAt.slice(0, 16).replace('T', ' ')}</td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-slate-900">{m.productName}</span>
                        <span className="ml-1.5 font-mono text-slate-400">{m.sku}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={m.qtyChangeMilli >= 0 ? 'green' : 'amber'}>{m.movementType}</Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{m.referenceNumber || '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                        {formatQty(m.beforeMilli, m.unit)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                          m.qtyChangeMilli >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {m.qtyChangeMilli >= 0 ? `+${formatQty(m.qtyChangeMilli)}` : formatQty(m.qtyChangeMilli)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatQty(m.afterMilli, m.unit)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{m.reason || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={adjustModal}
        onClose={() => setAdjustModal(false)}
        title="Manual Stock Adjustment"
        subtitle="Creates an audited entry in the Stock Movement ledger"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setAdjustModal(false)}>
              Cancel
            </Button>
            <Button type="submit" form="adjust-form" loading={adjSaving}>
              Apply Adjustment
            </Button>
          </>
        }
      >
        <form id="adjust-form" onSubmit={handleAdjust} className="space-y-4">
          <Select
            label="Product"
            required
            value={adjProductId}
            onChange={(e) => setAdjProductId(e.target.value)}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.sku}) — Avail: {formatQty(p.stockMilli, p.unit)}
              </option>
            ))}
          </Select>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Adjustment Type"
              value={adjDirection}
              onChange={(e) => setAdjDirection(e.target.value as 'IN' | 'OUT')}
            >
              <option value="IN">Stock IN (+ Add)</option>
              <option value="OUT">Stock OUT (- Deduct)</option>
            </Select>
            <Input
              label="Quantity"
              type="number"
              step="0.001"
              min="0.001"
              required
              value={adjQty}
              onChange={(e) => setAdjQty(e.target.value)}
            />
          </div>

          <Input
            label="Reason (Mandatory)"
            required
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="e.g. Physical count correction / Damaged stock write-off"
          />
        </form>
      </Modal>
    </div>
  );
};
