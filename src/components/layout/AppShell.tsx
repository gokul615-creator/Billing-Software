import React from 'react';
import {
  BarChart3,
  Boxes,
  CreditCard,
  FilePlus2,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  UserCog,
  Users,
} from 'lucide-react';
import { hasPermission, Permission } from '@shared/constants/permissions';
import { AuthUserDTO } from '@shared/types/api';
import { GarudaLogo } from '../common/GarudaLogo';

export type NavKey =
  | 'dashboard'
  | 'products'
  | 'customers'
  | 'billing'
  | 'purchases'
  | 'stock'
  | 'payments'
  | 'reports'
  | 'employees'
  | 'settings';

export const NAV_ITEMS: Array<{
  key: NavKey;
  label: string;
  permission: Permission;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Dashboard', permission: 'dashboard.view', icon: LayoutDashboard },
  { key: 'products', label: 'Products', permission: 'products.view', icon: Package },
  { key: 'customers', label: 'Customers', permission: 'customers.view', icon: Users },
  { key: 'billing', label: 'Sales & Billing', permission: 'billing.view', icon: Receipt },
  { key: 'purchases', label: 'Purchases', permission: 'purchases.view', icon: ShoppingBag },
  { key: 'stock', label: 'Stock', permission: 'stock.view', icon: Boxes },
  { key: 'payments', label: 'Payments', permission: 'payments.view', icon: CreditCard },
  { key: 'reports', label: 'Reports', permission: 'reports.view', icon: BarChart3 },
  { key: 'employees', label: 'Employees', permission: 'employees.manage', icon: UserCog },
  { key: 'settings', label: 'Settings', permission: 'settings.manage', icon: Settings },
];

interface AppShellProps {
  activeNav: NavKey;
  onNavigate: (key: NavKey) => void;
  onQuickNewInvoice: () => void;
  onLogout: () => void;
  currentUser: AuthUserDTO;
  businessName: string;
  businessGstin?: string;
  logoDataUrl?: string;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeNav,
  onNavigate,
  onQuickNewInvoice,
  onLogout,
  currentUser,
  businessName,
  businessGstin,
  logoDataUrl,
  children,
}) => {
  const visibleItems = NAV_ITEMS.filter((item) => hasPermission(currentUser.role, item.permission));
  const activeItem = visibleItems.find((i) => i.key === activeNav);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-olive-bg text-olive-ink">
      {/* Compact Olive Sidebar */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-olive-border bg-white">
        <div className="border-b border-olive-border px-4 py-3.5">
          <GarudaLogo logoDataUrl={logoDataUrl} subtitle="Wholesale Billing" />
        </div>

        <div className="px-3 pt-3 pb-1">
          <button
            type="button"
            onClick={onQuickNewInvoice}
            className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-olive-primary px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-olive-deep"
          >
            <FilePlus2 className="h-4 w-4" />
            New Bill
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2.5">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.key)}
                className={`flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-[13px] font-medium transition ${
                  active
                    ? 'bg-olive-light font-semibold text-olive-dark'
                    : 'text-olive-ink/80 hover:bg-olive-pale hover:text-olive-dark'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-olive-primary' : 'text-olive-muted'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-olive-border bg-olive-pale/50 px-4 py-3 text-[11px] text-olive-muted">
          <div className="flex items-center gap-1.5 font-medium text-olive-success">
            <HardDrive className="h-3.5 w-3.5 shrink-0" />
            <span>Offline Local Storage</span>
          </div>
          <p className="mt-1 truncate font-medium text-olive-dark" title={businessName}>
            {businessName || 'GARUDA PACKS'}
          </p>
          {businessGstin && (
            <p className="truncate font-mono text-[10px] text-olive-muted">
              GSTIN: {businessGstin}
            </p>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-olive-border bg-white px-6">
          <div className="flex items-center gap-2.5">
            {activeItem && <activeItem.icon className="h-4 w-4 text-olive-primary" />}
            <h1 className="text-base font-semibold text-olive-dark">
              {activeItem?.label ?? 'GARUDA PACKS'}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <div className="flex items-center gap-2 rounded-full border border-olive-border bg-olive-pale px-3 py-1">
              <ShieldCheck className="h-3.5 w-3.5 text-olive-primary" />
              <span className="font-semibold text-olive-dark">{currentUser.displayName}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  currentUser.role === 'ADMIN'
                    ? 'bg-olive-primary text-white'
                    : 'bg-white text-olive-deep border border-olive-border'
                }`}
              >
                {currentUser.role}
              </span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-olive-border bg-white px-2.5 py-1.5 text-xs font-medium text-olive-dark transition hover:bg-olive-pale"
            >
              <LogOut className="h-3.5 w-3.5 text-olive-muted" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
};
