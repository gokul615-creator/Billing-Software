import React from 'react';
import {
  BarChart3,
  Boxes,
  Building2,
  CreditCard,
  DatabaseBackup,
  FilePlus2,
  FileSpreadsheet,
  FolderTree,
  HardDrive,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';

export type NavKey =
  | 'dashboard'
  | 'billing'
  | 'purchases'
  | 'products'
  | 'categories'
  | 'inventory'
  | 'customers'
  | 'suppliers'
  | 'payments'
  | 'expenses'
  | 'reports'
  | 'settings'
  | 'backup';

interface NavGroup {
  label: string;
  items: Array<{
    key: NavKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Transactions',
    items: [
      { key: 'billing', label: 'Sales & Billing', icon: Receipt },
      { key: 'purchases', label: 'Purchases', icon: ShoppingBag },
      { key: 'payments', label: 'Payments', icon: CreditCard },
      { key: 'expenses', label: 'Expenses', icon: Wallet },
    ],
  },
  {
    label: 'Catalogue & Stock',
    items: [
      { key: 'products', label: 'Products', icon: Package },
      { key: 'categories', label: 'Categories', icon: FolderTree },
      { key: 'inventory', label: 'Inventory', icon: Boxes },
    ],
  },
  {
    label: 'Parties',
    items: [
      { key: 'customers', label: 'Customers', icon: Users },
      { key: 'suppliers', label: 'Suppliers', icon: Truck },
    ],
  },
  {
    label: 'Analytics & System',
    items: [
      { key: 'reports', label: 'Reports & GST', icon: BarChart3 },
      { key: 'settings', label: 'Business Settings', icon: Settings },
      { key: 'backup', label: 'Backup & Restore', icon: DatabaseBackup },
    ],
  },
];

interface AppShellProps {
  activeNav: NavKey;
  onNavigate: (key: NavKey) => void;
  onQuickNewInvoice: () => void;
  businessName: string;
  businessGstin?: string;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeNav,
  onNavigate,
  onQuickNewInvoice,
  businessName,
  businessGstin,
  children,
}) => {
  const activeItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === activeNav);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-200">
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white shadow-sm">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">VyaparDesk</p>
            <p className="truncate text-[11px] text-slate-400">Wholesale Billing ERP</p>
          </div>
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={onQuickNewInvoice}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-500"
          >
            <FilePlus2 className="h-4 w-4" />
            New GST Invoice
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onNavigate(item.key)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                        active
                          ? 'bg-slate-800 text-white shadow-sm'
                          : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-brand-400' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800 px-4 py-3 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5 font-medium text-emerald-400">
            <HardDrive className="h-3.5 w-3.5" />
            <span>Offline Local SQLite</span>
          </div>
          <p className="mt-1 truncate text-slate-400" title={businessName}>
            {businessName}
          </p>
          {businessGstin && (
            <p className="truncate font-mono text-[10px] text-slate-500">GSTIN: {businessGstin}</p>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6">
          <div className="flex items-center gap-2.5">
            {activeItem && <activeItem.icon className="h-4 w-4 text-brand-600" />}
            <h1 className="text-base font-semibold text-slate-900">{activeItem?.label ?? 'VyaparDesk'}</h1>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              GST Ready
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
};
