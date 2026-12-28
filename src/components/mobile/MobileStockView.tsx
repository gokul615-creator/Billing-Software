import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, RefreshCw } from 'lucide-react';
import { AuthUserDTO, CategoryDTO, ProductDTO } from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { formatGstRate } from '@shared/utils/gst';
import { formatQty } from '@shared/utils/quantity';
import { apiClient, unwrapApi } from '../../lib/api';
import { SearchInput } from '../common/SearchInput';
import { Badge, StatusBadge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';
import { Select } from '../ui/Select';

interface MobileStockViewProps {
  currentUser: AuthUserDTO;
}

export const MobileStockView: React.FC<MobileStockViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'ADMIN';
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prods, cats] = await Promise.all([
        unwrapApi(apiClient.products.list({ includeInactive: false })),
        unwrapApi(apiClient.categories.list()),
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load products');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryId && String(p.categoryId ?? '') !== categoryId) return false;
      if (lowStockOnly && p.stockMilli > p.minStockMilli) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.categoryName ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, categoryId, lowStockOnly, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-bold leading-tight text-olive-ink">Stock &amp; Prices</h1>
          <p className="text-[12px] text-olive-muted">
            {filtered.length} of {products.length} active products
          </p>
        </div>
        <Button
          variant="secondary"
          className="min-h-[44px]"
          icon={<RefreshCw strokeWidth={1.75} className="h-[18px] w-[18px]" />}
          loading={loading}
          onClick={() => void loadData()}
        >
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <div className="space-y-2.5 rounded-[12px] border border-olive-border bg-white p-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search product name, code, category..."
          aria-label="Search products"
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[160px] flex-1">
            <Select
              aria-label="Filter by category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">All Categories ({categories.length})</option>
              {categories.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <button
            type="button"
            aria-pressed={lowStockOnly}
            onClick={() => setLowStockOnly((v) => !v)}
            className={`min-h-[44px] rounded-[8px] border px-3 text-[13px] font-semibold transition-colors ${
              lowStockOnly
                ? 'border-olive-warning bg-olive-warningBg text-olive-warning'
                : 'border-olive-border bg-olive-bg text-olive-ink hover:bg-olive-pale'
            }`}
          >
            Low Stock Only
          </button>
        </div>
      </div>

      {loading && products.length === 0 ? (
        <LoadingState label="Loading stock catalogue..." />
      ) : error && products.length === 0 ? (
        <ErrorState message={error} onRetry={() => void loadData()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Package strokeWidth={1.75} className="h-[18px] w-[18px]" />}
          title="No matching products"
          description="Try clearing the search text or category filter."
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((p) => {
            const stockStatus =
              p.stockMilli <= 0
                ? 'OUT_OF_STOCK'
                : p.stockMilli <= p.minStockMilli
                  ? 'LOW_STOCK'
                  : 'IN_STOCK';

            return (
              <article
                key={p.id}
                className="rounded-[12px] border border-olive-border bg-white p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[14px] font-bold leading-snug text-olive-ink">{p.name}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-olive-muted">
                      <span className="font-mono font-semibold text-olive-dark">{p.sku}</span>
                      {p.categoryName && <span>• {p.categoryName}</span>}
                      <span>• GST {formatGstRate(p.gstBps)}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusBadge status={stockStatus} />
                    <p className="mt-1 text-[13px] font-bold tabular-nums text-olive-dark">
                      {formatQty(p.stockMilli, p.unit)}
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-olive-border/70 pt-2.5 text-[12px]">
                  <div className="rounded-[8px] bg-olive-pale/60 px-2.5 py-2">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-olive-muted">Wholesale</span>
                      <span className="text-[10px] font-medium text-olive-muted">
                        {p.wholesaleGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[14px] font-bold tabular-nums text-olive-dark">
                      {p.wholesalePricePaise !== null ? formatINR(p.wholesalePricePaise) : 'Missing'}
                    </p>
                  </div>

                  <div className="rounded-[8px] bg-olive-bg px-2.5 py-2">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-olive-muted">Retail</span>
                      {p.retailPricePaise !== null ? (
                        <span className="text-[10px] font-medium text-olive-muted">
                          {p.retailGstMode === 'INCLUSIVE' ? 'Incl' : 'Excl'}
                        </span>
                      ) : (
                        <Badge tone="amber">Missing</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-[14px] font-bold tabular-nums text-olive-dark">
                      {p.retailPricePaise !== null ? formatINR(p.retailPricePaise) : '—'}
                    </p>
                  </div>
                </div>

                {isAdmin && (
                  <p className="mt-2 text-[11px] tabular-nums text-olive-muted">
                    Purchase Cost: <strong className="text-olive-ink">{formatINR(p.purchasePricePaise)}</strong>
                    {p.hsnCode ? ` • HSN ${p.hsnCode}` : ''}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
