import React from 'react';
import {
  BarChart3,
  Boxes,
  Eye,
  LayoutDashboard,
  LogOut,
  TrendingUp,
  Users,
  WifiOff,
} from 'lucide-react';
import { hasPermission, Permission } from '@shared/constants/permissions';
import { AuthUserDTO } from '@shared/types/api';
import { GarudaLogo } from '../common/GarudaLogo';

export type MobileNavKey = 'dashboard' | 'stock' | 'receivables' | 'reports' | 'profitLoss';

export const MOBILE_NAV_ITEMS: Array<{
  key: MobileNavKey;
  label: string;
  permission: Permission;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { key: 'dashboard', label: 'Home', permission: 'dashboard.view', icon: LayoutDashboard },
  { key: 'stock', label: 'Stock', permission: 'products.view', icon: Boxes },
  { key: 'receivables', label: 'Dues', permission: 'customers.view', icon: Users },
  { key: 'reports', label: 'Reports', permission: 'reports.view', icon: BarChart3 },
  { key: 'profitLoss', label: 'P&L', permission: 'profit.view', icon: TrendingUp },
];

interface MobileAppShellProps {
  activeNav: MobileNavKey;
  onNavigate: (key: MobileNavKey) => void;
  onLogout: () => void;
  currentUser: AuthUserDTO;
  businessName: string;
  logoDataUrl?: string;
  networkOffline?: boolean;
  networkMessage?: string | null;
  onRetryConnection?: () => void;
  children: React.ReactNode;
}

export const MobileAppShell: React.FC<MobileAppShellProps> = ({
  activeNav,
  onNavigate,
  onLogout,
  currentUser,
  businessName,
  logoDataUrl,
  networkOffline = false,
  networkMessage,
  onRetryConnection,
  children,
}) => {
  const visibleItems = MOBILE_NAV_ITEMS.filter((item) =>
    hasPermission(currentUser.role, item.permission),
  );

  return (
    <div className="flex min-h-[100dvh] flex-col bg-olive-bg text-olive-ink">
      {/* Top Safe-Area Header */}
      <header
        className="sticky top-0 z-30 border-b border-white/10 bg-olive-sidebar text-white"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <GarudaLogo
              logoDataUrl={logoDataUrl}
              size="sm"
              theme="dark"
              subtitle={businessName || 'GARUDA PACKS'}
            />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-olive-light"
              title="Mobile access is view-only"
            >
              <Eye strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View-Only</span>
            </span>

            <button
              type="button"
              onClick={onLogout}
              aria-label={`Sign out ${currentUser.displayName}`}
              title={`Sign out (${currentUser.displayName})`}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[8px] border border-white/15 bg-white/10 px-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-olive-sidebarHover"
            >
              <LogOut strokeWidth={1.75} className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="hidden xs:inline sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main
        className="mx-auto w-full max-w-4xl flex-1 px-3 py-4"
        style={{ paddingBottom: 'calc(5.25rem + env(safe-area-inset-bottom, 0px))' }}
      >
        {networkOffline && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#E6B84C] bg-[#FFF4D6] px-3 py-2.5 text-[13px] text-[#8A5A00]"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <WifiOff strokeWidth={1.75} className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{networkMessage || 'No connection to server. Reconnect to load live data.'}</span>
            </div>
            {onRetryConnection && (
              <button
                type="button"
                onClick={onRetryConnection}
                className="min-h-[36px] rounded-[6px] bg-[#8A5A00] px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90"
              >
                Retry
              </button>
            )}
          </div>
        )}

        <div className="mb-3 flex items-center justify-between gap-2 text-[12px] text-olive-muted">
          <span className="truncate">
            Signed in as <strong className="text-olive-ink">{currentUser.displayName}</strong>
          </span>
          <span className="shrink-0 rounded-full border border-olive-border bg-white px-2 py-0.5 text-[11px] font-semibold uppercase text-olive-dark">
            {currentUser.role}
          </span>
        </div>

        {children}
      </main>

      {/* Fixed Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-olive-border bg-white/95 backdrop-blur"
        style={{ paddingBottom: 'max(0.4rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="mx-auto flex max-w-4xl items-stretch justify-around px-1 pt-1">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.key)}
                className={`relative flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[8px] px-1 py-1 text-[11px] transition-colors ${
                  active
                    ? 'bg-olive-pale font-bold text-olive-dark'
                    : 'font-medium text-olive-muted hover:bg-olive-bg hover:text-olive-ink'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-3 right-3 h-[3px] rounded-b-full bg-olive-primary"
                  />
                )}
                <Icon
                  strokeWidth={active ? 2 : 1.75}
                  className={`h-[18px] w-[18px] ${active ? 'text-olive-primary' : ''}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
