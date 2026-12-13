import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  History,
} from 'lucide-react';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO, ProductDTO, StockMovementDTO } from '@shared/types/api';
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

export const StockPage: React.FC<{ currentUser: AuthUserDTO }> = ({ currentUser }) => {
  const canAdjust = hasPermission(currentUser.role, 'stock.adjust');
  const toast = useToast();
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [movements, setMovements] = useState<StockMovementDTO[]>([]);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const [adjustModal, setAdjustModal] = useState(false);
  const [adjProductId, setAdjProductId] = useState('');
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
            activeOnly: true,
          }),
        ),
        unwrapApi(window.api.inventory.listMovements({ limit: 250 })),
      ]);
      setProducts(prods);
      setMovements(movs);
    } catch (err) {
      toast.error('Failed to load stock', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [search, lowOnly, toast]);

  useEffect(() => {
    const t = setTimeout(loadData, 150);
    return () => clearTimeout(t);
  }, [loadData]);

  const lowStockCount = products.filter((p) => p.stockMilli <= p.minStockMilli).length;

  const openAdjustment = (direction: 'IN' | 'OUT', product?: ProductDTO) => {
    const target = product ?? products[0];
    if (!target) {
      toast.info('No products', 'Add a product first before adjusting stock.');
      return;
    }
    setAdjProductId(String(target.id));
    setAdjDirection(direction);
    setAdjQty('1');
    setAdjReason('');
    setAdjustModal(true);
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjProductId) return;
    if (adjReason.trim().length < 3) {
      toast.error('Reason required', 'Every manual stock adjustment requires a reason.');
      return;
    }

    setAdjSaving(true);
    try {
      await unwrapApi(
        window.api.inventory.adjustStock({
          productId: Number(adjProductId),
          direction: adjDirection,
          qtyMilli: qtyToMilli(adjQty),
          reason: adjReason.trim(),
        }),
      );
      toast.success('Stock updated', 'Stock quantity and movement history updated.');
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
          <h2 className="text-lg font-semibold text-olive-dark">Stock Management</h2>
          <p className="text-xs text-olive-muted">
            {canAdjust
              ? 'Monitor available quantities, low-stock warnings, Stock IN / OUT, and movement history.'
              : 'View available quantities, low-stock warnings, and stock movement history.'}
          </p>
        </div>
        {canAdjust && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              icon={<ArrowUpCircle className="h-4 w-4 text-olive-success" />}
              onClick={() => openAdjustment('IN')}
            >
              Stock IN
            </Button>
            <Button
              variant="outline"
              icon={<ArrowDownCircle className="h-4 w-4 text-olive-warning" />}
              onClick={() => openAdjustment('OUT')}
            >
              Stock OUT
            </Button>
          </div>
        )}
      </div>

      {lowStockCount > 0 && (
        <div className="flex items-center justify-between rounded-[10px] border border-[#F0D9AA] bg-[#FCF5E8] px-4 py-3 text-xs text-[#7D5512]">
          <div className="flex items-center gap-2.5 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-olive-warning" />
            <span>
              <strong>{lowStockCount}</strong> product{lowStockCount === 1 ? '' : 's'} are at or
              below minimum stock level.
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={() => setLowOnly((v) => !v)}>
            {lowOnly ? 'Show All Products' : 'View Low Stock'}
          </Button>
        </div>
      )}

      <div className="flex items-center gap-2 border-b border-olive-border">
        <button
          type="button"
          onClick={() => setTab('stock')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
            tab === 'stock'
              ? 'border-olive-primary text-olive-dark'
              : 'border-transparent text-olive-muted hover:text-olive-dark'
          }`}
        >
          <Boxes className="h-4 w-4" />
          Current Stock
        </button>
        <button
          type="button"
          onClick={() => setTab('movements')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
            tab === 'movements'
              ? 'border-olive-primary text-olive-dark'
              : 'border-transparent text-olive-muted hover:text-olive-dark'
          }`}
        >
          <History className="h-4 w-4" />
          Stock Movement History ({movements.length})
        </button>
      </div>

      {tab === 'stock' ? (
        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-olive-border p-4">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search by product name or product code..."
              className="max-w-md flex-1"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-olive-border bg-olive-pale px-3 py-1.5 text-xs font-medium text-olive-dark">
              <input
                type="checkbox"
                checked={lowOnly}
                onChange={(e) => setLowOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-olive-border accent-olive-primary"
              />
              Low / Out of Stock Only
            </label>
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-olive-muted">Loading stock...</div>
          ) : products.length === 0 ? (
            <EmptyState
              icon={<Boxes className="h-6 w-6" />}
              title="No stock items found"
              description="Add products or adjust your search filter."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-olive-border bg-olive-pale/70 text-xs font-semibold uppercase tracking-wide text-olive-muted">
                  <tr>
                    <th className="px-4 py-3">Product Name</th>
                    <th className="px-4 py-3">Product Code</th>
                    <th className="px-4 py-3 text-right">Available Qty</th>
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3 text-right">Minimum Stock</th>
                    <th className="px-4 py-3">Stock Status</th>
                    {canAdjust && <th className="px-4 py-3 text-right">Adjust</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-olive-border/60">
                  {products.map((p) => {
                    const isOut = p.stockMilli <= 0;
                    const isLow = p.stockMilli > 0 && p.stockMilli <= p.minStockMilli;
                    return (
                      <tr key={p.id} className="hover:bg-olive-pale/40">
                        <td className="px-4 py-3 font-medium text-olive-ink">{p.name}</td>
                        <td className="px-4 py-3 font-mono text-xs text-olive-muted">{p.sku}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-olive-dark">
                          {formatQty(p.stockMilli)}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-olive-muted">{p.unit}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-olive-muted">
                          {formatQty(p.minStockMilli)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={isOut ? 'red' : isLow ? 'amber' : 'green'}>
                            {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'In Stock'}
                          </Badge>
                        </td>
                        {canAdjust && (
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex gap-1">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openAdjustment('IN', p)}
                              >
                                + IN
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openAdjustment('OUT', p)}
                              >
                                - OUT
                              </Button>
                            </div>
                          </td>
                        )}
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
              <thead className="border-b border-olive-border bg-olive-pale/70 font-semibold uppercase tracking-wide text-olive-muted">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3 text-right">Before</th>
                  <th className="px-4 py-3 text-right">Change</th>
                  <th className="px-4 py-3 text-right">After</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border/60">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-olive-muted">
                      No stock movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => (
                    <tr key={m.id} className="hover:bg-olive-pale/40">
                      <td className="px-4 py-2.5 text-olive-muted">
                        {m.createdAt.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-olive-ink">{m.productName}</span>
                        <span className="ml-1.5 font-mono text-olive-muted">{m.sku}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={m.qtyChangeMilli >= 0 ? 'green' : 'amber'}>
                          {m.movementType}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-olive-muted">
                        {m.referenceNumber || 'MANUAL'}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-olive-muted">
                        {formatQty(m.beforeMilli, m.unit)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold tabular-nums ${
                          m.qtyChangeMilli >= 0 ? 'text-olive-success' : 'text-olive-error'
                        }`}
                      >
                        {m.qtyChangeMilli >= 0 ? '+' : ''}
                        {formatQty(m.qtyChangeMilli, m.unit)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-olive-dark">
                        {formatQty(m.afterMilli, m.unit)}
                      </td>
                      <td className="px-4 py-2.5 text-olive-muted">{m.reason || '—'}</td>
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
        subtitle="Every manual adjustment requires a reason and is recorded in stock history"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setAdjustModal(false)}>
              Cancel
            </Button>
            <Button type="submit" form="stock-adj-form" loading={adjSaving}>
              Save Adjustment
            </Button>
          </>
        }
      >
        <form id="stock-adj-form" onSubmit={handleAdjust} className="space-y-4">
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
              <option value="IN">Stock IN (+)</option>
              <option value="OUT">Stock OUT (-)</option>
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
            label="Reason"
            required
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="e.g. Damaged pack, physical stock count correction"
          />
        </form>
      </Modal>
    </div>
  );
};
