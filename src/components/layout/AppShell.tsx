import React from 'react';
import {
  BarChart3,
  Boxes,
  CreditCard,
  FilePlus2,
  HardDrive,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  TrendingUp,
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
  | 'profitLoss'
  | 'employees'
  | 'settings';

export type NavGroup = 'Operations' | 'Catalogue & Parties' | 'Accounts' | 'Administration';

export const NAV_ITEMS: Array<{
  key: NavKey;
  label: string;
  group: NavGroup;
  permission: Permission;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    group: 'Operations',
    permission: 'dashboard.view',
    icon: LayoutDashboard,
  },
  {
    key: 'billing',
    label: 'Sales & Billing',
    group: 'Operations',
    permission: 'billing.view',
    icon: Receipt,
  },
  {
    key: 'purchases',
    label: 'Purchases',
    group: 'Operations',
    permission: 'purchases.view',
    icon: ShoppingBag,
  },
  {
    key: 'products',
    label: 'Products',
    group: 'Catalogue & Parties',
    permission: 'products.view',
    icon: Package,
  },
  {
    key: 'customers',
    label: 'Customers',
    group: 'Catalogue & Parties',
    permission: 'customers.view',
    icon: Users,
  },
  {
    key: 'stock',
    label: 'Stock',
    group: 'Catalogue & Parties',
    permission: 'stock.view',
    icon: Boxes,
  },
  {
    key: 'payments',
    label: 'Payments',
    group: 'Accounts',
    permission: 'payments.view',
    icon: CreditCard,
  },
  {
    key: 'reports',
    label: 'Reports',
    group: 'Accounts',
    permission: 'reports.view',
    icon: BarChart3,
  },
  {
    key: 'profitLoss',
    label: 'Profit & Loss',
    group: 'Accounts',
    permission: 'profit.view',
    icon: TrendingUp,
  },
  {
    key: 'employees',
    label: 'Employees',
    group: 'Administration',
    permission: 'employees.manage',
    icon: UserCog,
  },
  {
    key: 'settings',
    label: 'Settings',
    group: 'Administration',
    permission: 'settings.manage',
    icon: Settings,
  },
];

const GROUP_ORDER: NavGroup[] = [
  'Operations',
  'Catalogue & Parties',
  'Accounts',
  'Administration',
];

interface AppShellProps {
  activeNav: NavKey;
  onNavigate: (key: NavKey) => void;
  onQuickNewInvoice: () => void;
  onOpenShortcuts?: () => void;
  onLogout: () => void;
  currentUser: AuthUserDTO;
  businessName: string;
  businessGstin?: string;
  logoDataUrl?: string;
  networkOffline?: boolean;
  networkMessage?: string | null;
  onRetryConnection?: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeNav,
  onNavigate,
  onQuickNewInvoice,
  onOpenShortcuts,
  onLogout,
  currentUser,
  businessName: _businessName,
  businessGstin,
  logoDataUrl,
  networkOffline = false,
  networkMessage,
  onRetryConnection,
  children,
}) => {
  const visibleItems = NAV_ITEMS.filter((item) => hasPermission(currentUser.role, item.permission));

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-olive-bg text-olive-ink">
      {/* 240px Dark Olive Sidebar */}
      <aside className="flex w-[240px] shrink-0 flex-col bg-olive-sidebar text-white">
        <div className="border-b border-white/10 px-4 py-3">
          <GarudaLogo logoDataUrl={logoDataUrl} subtitle="Wholesale Billing" theme="dark" />
        </div>

        <div className="px-3 pt-3 pb-1">
          <button
            type="button"
            onClick={onQuickNewInvoice}
            title="Start a New Sales Bill (Ctrl+N)"
            className="flex h-10 w-full items-center justify-center gap-2 rounded-[8px] bg-olive-primary px-4 text-[14px] font-semibold text-white transition-colors duration-150 hover:bg-olive-sidebarHover focus:outline-none focus-visible:ring-2 focus-visible:ring-olive-light focus-visible:ring-offset-2 focus-visible:ring-offset-olive-sidebar"
          >
            <FilePlus2 strokeWidth={1.75} className="h-[18px] w-[18px]" />
            <span>New Bill</span>
          </button>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 space-y-2.5 overflow-y-auto px-3 py-2">
          {GROUP_ORDER.map((group) => {
            const items = visibleItems.filter((item) => item.group === group);
            if (items.length === 0) return null;

            return (
              <div key={group} className="space-y-0.5">
                <p className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-olive-light/55">
                  {group}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onNavigate(item.key)}
                      className={`relative flex h-9 w-full items-center gap-3 rounded-[8px] px-3 text-[14px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-olive-light ${
                        active
                          ? 'bg-olive-light font-semibold text-olive-ink'
                          : 'font-medium text-olive-light/90 hover:bg-olive-sidebarHover hover:text-white'
                      }`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-olive-brass"
                        />
                      )}
                      <Icon
                        strokeWidth={1.75}
                        className={`h-[18px] w-[18px] shrink-0 ${
                          active ? 'text-olive-primary' : 'text-olive-light/80'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Bottom User Profile, Offline Storage & Logout */}
        <div className="border-t border-white/10 bg-[#2C3B23] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-white" title={currentUser.displayName}>
                {currentUser.displayName}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                    currentUser.role === 'ADMIN'
                      ? 'bg-olive-brass text-white'
                      : 'bg-white/15 text-olive-light'
                  }`}
                >
                  {currentUser.role}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              aria-label="Logout"
              className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-white/15 bg-white/10 px-3 text-[12px] font-semibold text-white transition-colors hover:bg-olive-sidebarHover focus:outline-none focus-visible:ring-2 focus-visible:ring-olive-light"
            >
              <LogOut strokeWidth={1.75} className="h-[18px] w-[18px]" />
              <span>Logout</span>
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[12px] text-olive-light/80">
            <div className="flex min-w-0 items-center gap-1.5" title={businessGstin ? `GSTIN: ${businessGstin}` : undefined}>
              <HardDrive strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0 text-olive-light" />
              <span className={`truncate font-medium ${networkOffline ? 'text-amber-300' : ''}`}>
                {networkOffline ? 'Server Offline' : 'Cloud Live'}
              </span>
            </div>
            {onOpenShortcuts && (
              <button
                type="button"
                onClick={onOpenShortcuts}
                title="Keyboard Shortcuts (? or F1)"
                aria-label="Keyboard shortcuts"
                className="inline-flex shrink-0 items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] font-medium text-olive-light/85 transition-colors duration-150 hover:bg-olive-sidebarHover hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-olive-light"
              >
                <HelpCircle strokeWidth={1.75} className="h-3.5 w-3.5" />
                <span>Shortcuts</span>
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="min-w-0 flex-1 overflow-y-auto px-4 py-4 xl:px-6 xl:py-6">
        {networkOffline && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#E6B84C] bg-[#FFF4D6] px-4 py-2.5 text-[13px] text-[#8A5A00]"
          >
            <span>
              <strong>No connection to server:</strong>{' '}
              {networkMessage || 'Internet or API server is unreachable. Any unsaved bill on screen is preserved.'}
            </span>
            {onRetryConnection && (
              <button
                type="button"
                onClick={onRetryConnection}
                className="rounded-[6px] bg-[#8A5A00] px-3 py-1 text-[12px] font-semibold text-white hover:opacity-90"
              >
                Retry Connection
              </button>
            )}
          </div>
        )}
        {children}
      </main>
    </div>
  );
};
