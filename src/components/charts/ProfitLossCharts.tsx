import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ProfitLossCategorySliceDTO,
  ProfitLossMonthlyPointDTO,
  ProfitLossProductRowDTO,
  ProfitLossSummaryDTO,
} from '@shared/types/api';
import { formatINR } from '@shared/utils/currency';
import { Card } from '../ui/Card';

interface ProfitLossChartsProps {
  scope: 'month' | 'lifetime';
  summary: ProfitLossSummaryDTO;
  monthlySeries: ProfitLossMonthlyPointDTO[];
  productBreakdown: ProfitLossProductRowDTO[];
  categoryBreakdown: ProfitLossCategorySliceDTO[];
  compact?: boolean;
}

const PIE_COLORS = [
  '#556B2F',
  '#A98B4F',
  '#3D6B2F',
  '#7A9448',
  '#8A5A00',
  '#34452A',
  '#9CA88B',
];

function formatCompactRupees(paise: number): string {
  const rupees = paise / 100;
  if (Math.abs(rupees) >= 100000) {
    return `₹${(rupees / 100000).toFixed(1)}L`;
  }
  if (Math.abs(rupees) >= 1000) {
    return `₹${(rupees / 1000).toFixed(0)}k`;
  }
  return `₹${Math.round(rupees)}`;
}

function truncateLabel(text: string, maxLen = 14): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export const ProfitLossCharts: React.FC<ProfitLossChartsProps> = ({
  scope,
  summary,
  monthlySeries,
  productBreakdown,
  categoryBreakdown,
  compact = false,
}) => {
  const [barMode, setBarMode] = useState<'monthly' | 'products'>('monthly');
  const [pieMode, setPieMode] = useState<'split' | 'categories'>('categories');

  const monthlyBarData = useMemo(
    () =>
      monthlySeries.slice(-12).map((m) => ({
        name: m.label,
        revenueRupees: Number((m.revenueExclGstPaise / 100).toFixed(2)),
        costRupees: Number((m.purchaseCostPaise / 100).toFixed(2)),
        profitRupees: Number((m.netProfitPaise / 100).toFixed(2)),
        revenuePaise: m.revenueExclGstPaise,
        costPaise: m.purchaseCostPaise,
        profitPaise: m.netProfitPaise,
      })),
    [monthlySeries],
  );

  const productBarData = useMemo(() => {
    const active = productBreakdown
      .filter((p) => (scope === 'month' ? p.monthQtyMilli > 0 : p.lifetimeQtyMilli > 0))
      .sort((a, b) => {
        const aVal = scope === 'month' ? Math.abs(a.monthNetProfitPaise) : Math.abs(a.lifetimeNetProfitPaise);
        const bVal = scope === 'month' ? Math.abs(b.monthNetProfitPaise) : Math.abs(b.lifetimeNetProfitPaise);
        return bVal - aVal;
      })
      .slice(0, compact ? 5 : 8);

    return active.map((p) => {
      const rev = scope === 'month' ? p.monthRevenueExclGstPaise : p.lifetimeRevenueExclGstPaise;
      const cost = scope === 'month' ? p.monthPurchaseCostPaise : p.lifetimePurchaseCostPaise;
      const prof = scope === 'month' ? p.monthNetProfitPaise : p.lifetimeNetProfitPaise;
      return {
        name: truncateLabel(p.productName, compact ? 10 : 14),
        fullName: p.productName,
        revenueRupees: Number((rev / 100).toFixed(2)),
        costRupees: Number((cost / 100).toFixed(2)),
        profitRupees: Number((prof / 100).toFixed(2)),
        revenuePaise: rev,
        costPaise: cost,
        profitPaise: prof,
      };
    });
  }, [productBreakdown, scope, compact]);

  const categoryPieData = useMemo(() => {
    const positiveSlices = categoryBreakdown
      .map((c) => ({
        name: c.categoryName,
        valuePaise:
          scope === 'month'
            ? Math.max(0, c.monthNetProfitPaise)
            : Math.max(0, c.lifetimeNetProfitPaise),
      }))
      .filter((s) => s.valuePaise > 0)
      .sort((a, b) => b.valuePaise - a.valuePaise);

    if (positiveSlices.length <= 6) {
      return positiveSlices.map((s) => ({
        name: s.name,
        value: Number((s.valuePaise / 100).toFixed(2)),
        valuePaise: s.valuePaise,
      }));
    }

    const top = positiveSlices.slice(0, 5);
    const otherPaise = positiveSlices.slice(5).reduce((sum, x) => sum + x.valuePaise, 0);
    return [
      ...top.map((s) => ({
        name: s.name,
        value: Number((s.valuePaise / 100).toFixed(2)),
        valuePaise: s.valuePaise,
      })),
      {
        name: 'Other Categories',
        value: Number((otherPaise / 100).toFixed(2)),
        valuePaise: otherPaise,
      },
    ];
  }, [categoryBreakdown, scope]);

  const costVsProfitPieData = useMemo(() => {
    const slices: Array<{ name: string; value: number; valuePaise: number; color: string }> = [];
    if (summary.purchaseCostPaise > 0) {
      slices.push({
        name: 'Purchase Cost',
        value: Number((summary.purchaseCostPaise / 100).toFixed(2)),
        valuePaise: summary.purchaseCostPaise,
        color: '#8A5A00',
      });
    }
    if (summary.netProfitPaise > 0) {
      slices.push({
        name: 'Net Profit',
        value: Number((summary.netProfitPaise / 100).toFixed(2)),
        valuePaise: summary.netProfitPaise,
        color: '#3D6B2F',
      });
    } else if (summary.netProfitPaise < 0) {
      slices.push({
        name: 'Net Loss',
        value: Number((Math.abs(summary.netProfitPaise) / 100).toFixed(2)),
        valuePaise: Math.abs(summary.netProfitPaise),
        color: '#A63D32',
      });
    }
    return slices;
  }, [summary]);

  const activeBarData = barMode === 'monthly' ? monthlyBarData : productBarData;
  const activePieData = pieMode === 'categories' && categoryPieData.length > 0 ? categoryPieData : costVsProfitPieData;
  const chartHeight = compact ? 250 : 300;

  return (
    <div className={`grid grid-cols-1 gap-4 ${compact ? '' : 'lg:grid-cols-12'}`}>
      <Card
        className={compact ? '' : 'lg:col-span-7'}
        title={barMode === 'monthly' ? 'Monthly Sales, Cost & Profit' : 'Top Products Profit & Loss'}
        subtitle={
          barMode === 'monthly'
            ? 'Excludes GST pass-through; purchase cost deducted'
            : `${scope === 'month' ? 'Selected month' : 'Lifetime'} top products`
        }
        actions={
          <div className="inline-flex rounded-[8px] border border-olive-border bg-olive-bg p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => setBarMode('monthly')}
              className={`rounded-[6px] px-2.5 py-1 font-semibold transition-colors ${
                barMode === 'monthly' ? 'bg-olive-primary text-white' : 'text-olive-muted hover:text-olive-ink'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBarMode('products')}
              className={`rounded-[6px] px-2.5 py-1 font-semibold transition-colors ${
                barMode === 'products' ? 'bg-olive-primary text-white' : 'text-olive-muted hover:text-olive-ink'
              }`}
            >
              Products
            </button>
          </div>
        }
      >
        <div className="p-4">
          {activeBarData.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center text-[13px] text-olive-muted">
              Finalize sales invoices to render the Bar Chart.
            </div>
          ) : (
            <div style={{ width: '100%', height: chartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeBarData} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
                  <CartesianGrid stroke="#E4E8DC" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#5F665A', fontSize: 11 }}
                    axisLine={{ stroke: '#E4E8DC' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatCompactRupees(Math.round(v * 100))}
                    tick={{ fill: '#5F665A', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={54}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatINR(Math.round(Number(value ?? 0) * 100)),
                      String(name),
                    ]}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E4E8DC',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="revenueRupees" name="Net Sales" fill="#556B2F" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="costRupees" name="Purchase Cost" fill="#A98B4F" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profitRupees" name="Net Profit" fill="#3D6B2F" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Card>

      <Card
        className={compact ? '' : 'lg:col-span-5'}
        title={pieMode === 'categories' ? 'Profit Share by Category' : 'Cost vs Profit Split'}
        subtitle={scope === 'month' ? 'Selected month share' : 'Lifetime share'}
        actions={
          <div className="inline-flex rounded-[8px] border border-olive-border bg-olive-bg p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => setPieMode('categories')}
              className={`rounded-[6px] px-2.5 py-1 font-semibold transition-colors ${
                pieMode === 'categories' ? 'bg-olive-primary text-white' : 'text-olive-muted hover:text-olive-ink'
              }`}
            >
              Categories
            </button>
            <button
              type="button"
              onClick={() => setPieMode('split')}
              className={`rounded-[6px] px-2.5 py-1 font-semibold transition-colors ${
                pieMode === 'split' ? 'bg-olive-primary text-white' : 'text-olive-muted hover:text-olive-ink'
              }`}
            >
              Cost Split
            </button>
          </div>
        }
      >
        <div className="p-4">
          {activePieData.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center text-[13px] text-olive-muted">
              No profit data available for the Pie Chart yet.
            </div>
          ) : (
            <div style={{ width: '100%', height: chartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activePieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="48%"
                    innerRadius={compact ? 45 : 55}
                    outerRadius={compact ? 78 : 92}
                    paddingAngle={2}
                  >
                    {activePieData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={
                          'color' in entry && typeof entry.color === 'string'
                            ? entry.color
                            : PIE_COLORS[idx % PIE_COLORS.length]
                        }
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatINR(Math.round(Number(value ?? 0) * 100)),
                      String(name),
                    ]}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E4E8DC',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};
