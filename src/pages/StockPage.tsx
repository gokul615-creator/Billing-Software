import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  PackageCheck,
  PackageX,
} from 'lucide-react';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO, ProductDTO, StockMovementDTO } from '@shared/types/api';
import { formatQty, qtyToMilli } from '@shared/utils/quantity';
import { SearchInput } from '../components/common/SearchInput';
import { Badge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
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
import { formatDateDDMMYYYY, unwrapApi } from '../lib/api';

export const StockPage: React.FC<{ currentUser: AuthUserDTO }> = ({ currentUser }) => {
  const canAdjust = hasPermission(currentUser.role, 'stock.adjust');
  const toast = useToast();
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [movements, setMovements] = useState<StockMovementDTO[]>([]);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'stockMilli'>('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [adjustModal, setAdjustModal] = useState(false);
  const [adjProductId, setAdjProductId] = useState('');
  const [adjDirection, setAdjDirection] = useState<'IN' | 'OUT'>('IN');
  const [adjQty, setAdjQty] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjSaving, setAdjSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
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
      const msg = err instanceof Error ? err.message : 'Unable to load stock';
      setLoadError(msg);
      toast.error('Failed to load stock', msg);
    } finally {
      setLoading(false);
    }
  }, [search, lowOnly, toast]);

  useEffect(() => {
    const t = setTimeout(loadData, 150);
    return () => clearTimeout(t);
  }, [loadData]);

  const outOfStockCount = products.filter((p) => p.stockMilli <= 0).length;
  const lowStockOnlyCount = products.filter(
    (p) => p.stockMilli > 0 && p.stockMilli <= p.minStockMilli,
  ).length;
  const healthyStockCount = products.filter((p) => p.stockMilli > p.minStockMilli).length;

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
    <div className="space-y-6">
      <PageHeader
        title="Stock Management"
        subtitle={
          canAdjust
            ? 'Monitor low/out-of-stock items, adjust Stock IN / OUT, and audit stock movements.'
            : 'View available quantities, low-stock warnings, and stock movement history.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel="Stock views"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'stock', label: 'Current Stock' },
                {
                  value: 'movements',
                  label: 'Movement History',
                  badge: movements.length > 0 ? movements.length : undefined,
                },
              ]}
            />
            {canAdjust && (
              <>
                <Button
                  variant="secondary"
                  icon={
                    <ArrowUpCircle
                      strokeWidth={1.75}
                      className="h-[18px] w-[18px] text-olive-success"
                    />
                  }
                  onClick={() => openAdjustment('IN')}
                >
                  Stock IN
                </Button>
                <Button
                  variant="secondary"
                  icon={
                    <ArrowDownCircle
                      strokeWidth={1.75}
                      className="h-[18px] w-[18px] text-olive-warning"
                    />
                  }
                  onClick={() => openAdjustment('OUT')}
                >
                  Stock OUT
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Low & Out-of-Stock Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[12px] border border-olive-border bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Healthy Stock
            </span>
            <PackageCheck strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-success" />
          </div>
          <p className="mt-2 text-[24px] font-bold leading-none tabular-nums text-olive-success">
            {healthyStockCount}
          </p>
        </div>

        <div className="rounded-[12px] border border-olive-border bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Low Stock
            </span>
            <AlertTriangle strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-warning" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <p className="text-[24px] font-bold leading-none tabular-nums text-olive-warning">
              {lowStockOnlyCount}
            </p>
            {lowStockOnlyCount > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setLowOnly((v) => !v)}>
                {lowOnly ? 'Show All' : 'Filter Low'}
              </Button>
            )}
          </div>
        </div>

        <div className="rounded-[12px] border border-olive-border bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Out of Stock
            </span>
            <PackageX strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-danger" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <p className="text-[24px] font-bold leading-none tabular-nums text-olive-danger">
              {outOfStockCount}
            </p>
            {outOfStockCount > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setLowOnly(true)}>
                Inspect
              </Button>
            )}
          </div>
        </div>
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
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-olive-border bg-olive-pale px-3 text-[13px] font-semibold text-olive-dark">
              <input
                type="checkbox"
                checked={lowOnly}
                onChange={(e) => setLowOnly(e.target.checked)}
                className="h-4 w-4 rounded border-olive-border accent-olive-primary"
              />
              Low / Out of Stock Only
            </label>
          </div>

          {loading ? (
            <LoadingState label="Loading stock..." />
          ) : loadError ? (
            <div className="p-4">
              <ErrorState message={loadError} onRetry={() => void loadData()} />
            </div>
          ) : products.length === 0 ? (
            (() => {
              const hasFilters = Boolean(search || lowOnly);
              return (
                <EmptyState
                  icon={<Boxes strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                  title={hasFilters ? 'No matching stock items' : 'No stock items found'}
                  description={
                    hasFilters
                      ? 'Clear your search or low-stock filter to view all items.'
                      : 'Add products in the Products section to begin tracking stock.'
                  }
                  action={
                    hasFilters ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setSearch('');
                          setLowOnly(false);
                        }}
                      >
                        Clear Filters
                      </Button>
                    ) : undefined
                  }
                />
              );
            })()
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table text-[13px]">
                <thead>
                  <tr>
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
                    />
                    <th>Product Code</th>
                    <SortableHeader
                      label="Available Qty"
                      align="right"
                      active={sortBy === 'stockMilli'}
                      direction={sortDir}
                      onClick={() => {
                        if (sortBy === 'stockMilli')
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        else {
                          setSortBy('stockMilli');
                          setSortDir('asc');
                        }
                      }}
                      className="text-right"
                    />
                    <th>Unit</th>
                    <th className="text-right">Minimum Stock</th>
                    <th>Stock Status</th>
                    {canAdjust && <th className="text-right">Adjust</th>}
                  </tr>
                </thead>
                <tbody>
                  {[...products]
                    .sort((a, b) => {
                      const cmp =
                        sortBy === 'name'
                          ? a.name.localeCompare(b.name)
                          : a.stockMilli - b.stockMilli;
                      return sortDir === 'asc' ? cmp : -cmp;
                    })
                    .map((p) => {
                    const isOut = p.stockMilli <= 0;
                    const isLow = p.stockMilli > 0 && p.stockMilli <= p.minStockMilli;
                    return (
                      <tr key={p.id}>
                        <td>
                          <span
                            className="block max-w-[260px] truncate font-medium text-olive-ink"
                            title={p.name}
                          >
                            {p.name}
                          </span>
                        </td>
                        <td className="whitespace-nowrap font-mono text-[12px] text-olive-muted">
                          {p.sku}
                        </td>
                        <td className="whitespace-nowrap text-right font-semibold tabular-nums text-olive-dark">
                          {formatQty(p.stockMilli)}
                        </td>
                        <td className="whitespace-nowrap text-[12px] font-semibold text-olive-muted">
                          {p.unit}
                        </td>
                        <td className="whitespace-nowrap text-right tabular-nums text-olive-muted">
                          {formatQty(p.minStockMilli)}
                        </td>
                        <td>
                          <StatusBadge
                            status={isOut ? 'OUT_OF_STOCK' : isLow ? 'LOW_STOCK' : 'IN_STOCK'}
                          />
                        </td>
                        {canAdjust && (
                          <td className="whitespace-nowrap text-right">
                            <div className="inline-flex gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={
                                  <ArrowUpCircle
                                    strokeWidth={1.75}
                                    className="h-[18px] w-[18px] text-olive-success"
                                  />
                                }
                                onClick={() => openAdjustment('IN', p)}
                              >
                                IN
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={
                                  <ArrowDownCircle
                                    strokeWidth={1.75}
                                    className="h-[18px] w-[18px] text-olive-danger"
                                  />
                                }
                                onClick={() => openAdjustment('OUT', p)}
                              >
                                OUT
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
          {loading ? (
            <LoadingState label="Loading movement history..." />
          ) : movements.length === 0 ? (
            <EmptyState
              icon={<Boxes strokeWidth={1.75} className="h-[18px] w-[18px]" />}
              title="No stock movements recorded yet"
              description="Purchases, finalized bills, cancellations, and manual adjustments appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table text-[13px]">
                <thead>
                  <tr>
                    <th className="!px-2.5">Date &amp; Time</th>
                    <th className="!px-2">Product</th>
                    <th className="!px-2">Direction &amp; Type</th>
                    <th className="!px-2">Reference</th>
                    <th className="!px-2 text-right">Before</th>
                    <th className="!px-2 text-right">Change</th>
                    <th className="!px-2 text-right">After</th>
                    <th className="!px-2.5">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((m) => {
                    const isIn = m.qtyChangeMilli >= 0;
                    return (
                      <tr key={m.id}>
                        <td className="whitespace-nowrap !px-2.5 text-[12px] tabular-nums text-olive-muted">
                          {formatDateDDMMYYYY(m.createdAt)} {m.createdAt.slice(11, 16)}
                        </td>
                        <td className="!px-2">
                          <span
                            className="block max-w-[165px] truncate font-medium text-olive-ink"
                            title={m.productName}
                          >
                            {m.productName}
                          </span>
                          <span className="font-mono text-[11px] text-olive-muted">{m.sku}</span>
                        </td>
                        <td className="whitespace-nowrap !px-2">
                          <div className="inline-flex items-center gap-1.5">
                            <Badge tone={isIn ? 'green' : 'red'}>
                              {isIn ? (
                                <ArrowUpCircle strokeWidth={1.75} className="mr-1 h-3.5 w-3.5" />
                              ) : (
                                <ArrowDownCircle strokeWidth={1.75} className="mr-1 h-3.5 w-3.5" />
                              )}
                              {isIn ? 'IN' : 'OUT'}
                            </Badge>
                            <span className="text-[12px] font-medium text-olive-muted">
                              {m.movementType}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap !px-2 font-mono text-[12px] text-olive-muted">
                          {m.referenceNumber || 'MANUAL'}
                        </td>
                        <td className="whitespace-nowrap !px-2 text-right tabular-nums text-olive-muted">
                          {formatQty(m.beforeMilli, m.unit)}
                        </td>
                        <td
                          className={`whitespace-nowrap !px-2 text-right font-bold tabular-nums ${
                            isIn ? 'text-olive-success' : 'text-olive-danger'
                          }`}
                        >
                          {isIn ? '+' : ''}
                          {formatQty(m.qtyChangeMilli, m.unit)}
                        </td>
                        <td className="whitespace-nowrap !px-2 text-right font-semibold tabular-nums text-olive-dark">
                          {formatQty(m.afterMilli, m.unit)}
                        </td>
                        <td
                          className="max-w-[130px] truncate !px-2.5 text-[12px] text-olive-muted"
                          title={m.reason || undefined}
                        >
                          {m.reason || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Modal
        open={adjustModal}
        onClose={() => setAdjustModal(false)}
        hasUnsavedChanges={Boolean(adjReason.trim())}
        title="Manual Stock Adjustment"
        subtitle="Every manual adjustment requires a reason and is recorded permanently."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjustModal(false)}>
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
