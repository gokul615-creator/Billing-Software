import React, { useCallback, useEffect, useState } from 'react';
import { Monitor } from 'lucide-react';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO } from '@shared/types/api';
import { Button } from './components/ui/Button';
import { Modal } from './components/ui/Modal';
import { AppShell, NAV_ITEMS, NavKey } from './components/layout/AppShell';
import { MOBILE_NAV_ITEMS, MobileAppShell, MobileNavKey } from './components/mobile/MobileAppShell';
import { MobileDashboardView } from './components/mobile/MobileDashboardView';
import { MobileProfitLossView } from './components/mobile/MobileProfitLossView';
import { MobileReceivablesView } from './components/mobile/MobileReceivablesView';
import { MobileReportsView } from './components/mobile/MobileReportsView';
import { MobileStockView } from './components/mobile/MobileStockView';
import { ToastProvider, useToast } from './hooks/useToast';
import {
  apiClient,
  isBrowserWebRuntime,
  subscribeNetworkStatus,
  unwrapApi,
} from './lib/api';
import { BillingPage } from './pages/BillingPage';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { LoginPage } from './pages/LoginPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ProductsPage } from './pages/ProductsPage';
import { ProfitLossPage } from './pages/ProfitLossPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { StockPage } from './pages/StockPage';

export function hasDesktopBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.api?.auth);
}

export const DesktopBridgeMissingScreen: React.FC = () => (
  <div className="flex min-h-screen items-center justify-center bg-olive-bg p-6 text-olive-ink">
    <div className="w-full max-w-md rounded-[12px] border border-olive-border bg-white p-6">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-olive-light text-olive-primary">
          <Monitor size={20} strokeWidth={2} />
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-olive-muted">
            GARUDA PACKS
          </p>
          <h1 className="text-base font-bold text-olive-ink">Desktop Application Required</h1>
        </div>
      </div>

      <p className="mb-5 text-sm leading-relaxed text-olive-ink">
        Please open GARUDA PACKS from the desktop app, not a web browser.
      </p>

      <Button variant="primary" className="w-full" onClick={() => window.location.reload()}>
        Retry
      </Button>
    </div>
  </div>
);

const AppContent: React.FC = () => {
  const toast = useToast();
  const bridgeAvailable = hasDesktopBridge() || isBrowserWebRuntime();
  const [authLoading, setAuthLoading] = useState(bridgeAvailable);
  const [needsInitialAdminSetup, setNeedsInitialAdminSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUserDTO | null>(null);
  const [startupConnectionError, setStartupConnectionError] = useState<string | null>(null);
  const [networkOffline, setNetworkOffline] = useState(false);
  const [networkMessage, setNetworkMessage] = useState<string | null>(null);
  const [serverUrlDraft, setServerUrlDraft] = useState('');
  const [savingServerUrl, setSavingServerUrl] = useState(false);

  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [mobileNav, setMobileNav] = useState<MobileNavKey>('dashboard');
  const isMobileWebMode = !hasDesktopBridge() && isBrowserWebRuntime();
  const [openNewInvoice, setOpenNewInvoice] = useState(false);
  const [openNewProduct, setOpenNewProduct] = useState(false);
  const [openNewCustomer, setOpenNewCustomer] = useState(false);
  const [openNewPurchase, setOpenNewPurchase] = useState(false);

  const [businessName, setBusinessName] = useState('GARUDA PACKS');
  const [businessGstin, setBusinessGstin] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const loadSettingsSummary = useCallback(async () => {
    try {
      const s = await unwrapApi(apiClient.settings.get());
      setBusinessName(s.businessName);
      setBusinessGstin(s.gstin);
      setLogoDataUrl(s.logoDataUrl);
    } catch {
      // Ignore settings read errors before login or if unauthorized
    }
  }, []);

  const checkServerStatus = useCallback(async () => {
    if (!bridgeAvailable) {
      setAuthLoading(false);
      return;
    }
    setAuthLoading(true);
    setStartupConnectionError(null);
    try {
      const cfg = await apiClient.app.getApiConfig();
      if (cfg.ok) {
        setServerUrlDraft(cfg.data.apiBaseUrl);
      }
      const res = await apiClient.auth.getStatus();
      if (!res.ok) {
        if (res.error.code === 'NETWORK_ERROR') {
          setStartupConnectionError(res.error.message);
        }
        setCurrentUser(null);
        return;
      }
      setNeedsInitialAdminSetup(res.data.needsInitialSetup);
      setCurrentUser(res.data.user);
      if (res.data.user) {
        await loadSettingsSummary();
      }
    } catch {
      setStartupConnectionError('Cannot reach GARUDA PACKS server. Check your internet connection.');
      setCurrentUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, [bridgeAvailable, loadSettingsSummary]);

  useEffect(() => {
    return subscribeNetworkStatus((offline, msg) => {
      setNetworkOffline(offline);
      setNetworkMessage(msg);
    });
  }, []);

  useEffect(() => {
    void checkServerStatus();
  }, [checkServerStatus]);

  const handleAuthenticated = async (user: AuthUserDTO) => {
    setCurrentUser(user);
    setNeedsInitialAdminSetup(false);
    setActiveNav('dashboard');
    setMobileNav('dashboard');
    await loadSettingsSummary();
  };

  const handleLogout = async () => {
    try {
      await apiClient.auth.logout();
    } finally {
      setCurrentUser(null);
      setActiveNav('dashboard');
      setOpenNewInvoice(false);
      setOpenNewProduct(false);
      setOpenNewCustomer(false);
      setOpenNewPurchase(false);
      toast.info('Signed out cleanly.');
    }
  };

  const handleNavigate = useCallback(
    (target: NavKey) => {
      if (!currentUser) return;
      const item = NAV_ITEMS.find((n) => n.key === target);
      if (!item || !hasPermission(currentUser.role, item.permission)) {
        toast.error('Access denied: your account does not have permission for this section.');
        return;
      }
      setActiveNav(target);
    },
    [currentUser, toast],
  );

  const handleMobileNavigate = useCallback(
    (target: MobileNavKey) => {
      if (!currentUser) return;
      const item = MOBILE_NAV_ITEMS.find((n) => n.key === target);
      if (!item || !hasPermission(currentUser.role, item.permission)) {
        toast.error('Access denied: your account does not have permission for this section.');
        return;
      }
      setMobileNav(target);
    },
    [currentUser, toast],
  );

  useEffect(() => {
    if (!currentUser) return;
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTypingTarget =
        tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable);

      if (e.key === 'F1' || (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === '?' && !isTypingTarget)) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'n' && hasPermission(currentUser.role, 'billing.view')) {
          e.preventDefault();
          handleNavigate('billing');
          setOpenNewInvoice(true);
        } else if (k === 'k') {
          e.preventDefault();
          const candidates = Array.from(
            document.querySelectorAll<HTMLInputElement>('input[data-global-search="true"]'),
          ).filter((el) => el.getClientRects().length > 0 && !el.disabled);
          const targetSearch = candidates[candidates.length - 1];
          targetSearch?.focus();
          targetSearch?.select();
        } else if (k === 's') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('garuda:save-shortcut'));
        }
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [currentUser, handleNavigate]);

  if (!bridgeAvailable) {
    return <DesktopBridgeMissingScreen />;
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-olive-bg text-sm font-medium text-olive-muted">
        Initializing GARUDA PACKS...
      </div>
    );
  }

  if (startupConnectionError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-olive-bg p-6 text-olive-ink">
        <div className="w-full max-w-md rounded-[12px] border border-olive-border bg-white p-6">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-olive-muted">
            GARUDA PACKS
          </p>
          <h1 className="mt-1 text-lg font-bold text-olive-ink">Server Connection Required</h1>
          <p className="mt-2 text-sm leading-relaxed text-olive-muted">
            {startupConnectionError}
          </p>
          <div className="mt-4 space-y-2">
            <label
              htmlFor="startup-server-url"
              className="block text-xs font-semibold text-olive-ink"
            >
              Server URL (API_BASE_URL)
            </label>
            <input
              id="startup-server-url"
              type="url"
              value={serverUrlDraft}
              onChange={(e) => setServerUrlDraft(e.target.value)}
              placeholder="https://garuda-packs-api.onrender.com"
              className="h-10 w-full rounded-[8px] border border-olive-border bg-white px-3 text-sm text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-primary/20"
            />
          </div>
          <div className="mt-4 flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              loading={savingServerUrl}
              onClick={async () => {
                setSavingServerUrl(true);
                try {
                  const updated = await apiClient.app.setApiConfig(serverUrlDraft);
                  if (!updated.ok) {
                    toast.error('Invalid Server URL', updated.error.message);
                    return;
                  }
                  toast.success('Server URL updated', updated.data.apiBaseUrl);
                  await checkServerStatus();
                } finally {
                  setSavingServerUrl(false);
                }
              }}
            >
              Save &amp; Retry
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={() => void checkServerStatus()}
            >
              Retry Now
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginPage
        needsInitialAdminSetup={needsInitialAdminSetup}
        logoDataUrl={logoDataUrl}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (isMobileWebMode) {
    const mobileNavDef = MOBILE_NAV_ITEMS.find((n) => n.key === mobileNav);
    const safeMobileNav: MobileNavKey =
      mobileNavDef && hasPermission(currentUser.role, mobileNavDef.permission)
        ? mobileNav
        : 'dashboard';

    const renderMobileView = () => {
      switch (safeMobileNav) {
        case 'dashboard':
          return <MobileDashboardView onNavigate={handleMobileNavigate} />;
        case 'stock':
          return <MobileStockView currentUser={currentUser} />;
        case 'receivables':
          return <MobileReceivablesView />;
        case 'reports':
          return <MobileReportsView currentUser={currentUser} />;
        case 'profitLoss':
          return hasPermission(currentUser.role, 'profit.view') ? (
            <MobileProfitLossView />
          ) : (
            <MobileDashboardView onNavigate={handleMobileNavigate} />
          );
      }
    };

    return (
      <MobileAppShell
        activeNav={safeMobileNav}
        onNavigate={handleMobileNavigate}
        onLogout={() => void handleLogout()}
        currentUser={currentUser}
        businessName={businessName}
        logoDataUrl={logoDataUrl}
        networkOffline={networkOffline}
        networkMessage={networkMessage}
        onRetryConnection={() => void loadSettingsSummary()}
      >
        {renderMobileView()}
      </MobileAppShell>
    );
  }

  const activeNavDef = NAV_ITEMS.find((n) => n.key === activeNav);
  const safeNav: NavKey =
    activeNavDef && hasPermission(currentUser.role, activeNavDef.permission)
      ? activeNav
      : 'dashboard';

  const renderPage = () => {
    switch (safeNav) {
      case 'dashboard':
        return (
          <DashboardPage
            onNavigate={handleNavigate}
            onQuickNewInvoice={() => {
              handleNavigate('billing');
              setOpenNewInvoice(true);
            }}
            onQuickNewProduct={() => {
              handleNavigate('products');
              setOpenNewProduct(true);
            }}
            onQuickNewCustomer={() => {
              handleNavigate('customers');
              setOpenNewCustomer(true);
            }}
            onQuickNewPurchase={() => {
              handleNavigate('purchases');
              setOpenNewPurchase(true);
            }}
          />
        );
      case 'products':
        return (
          <ProductsPage
            currentUser={currentUser}
            openNewOnMount={openNewProduct}
            onConsumedOpenNew={() => setOpenNewProduct(false)}
          />
        );
      case 'customers':
        return (
          <CustomersPage
            currentUser={currentUser}
            openNewOnMount={openNewCustomer}
            onConsumedOpenNew={() => setOpenNewCustomer(false)}
          />
        );
      case 'billing':
        return null;
      case 'purchases':
        return (
          <PurchasesPage
            openNewOnMount={openNewPurchase}
            onConsumedOpenNew={() => setOpenNewPurchase(false)}
          />
        );
      case 'stock':
        return <StockPage currentUser={currentUser} />;
      case 'payments':
        return <PaymentsPage currentUser={currentUser} />;
      case 'reports':
        return <ReportsPage />;
      case 'profitLoss':
        return hasPermission(currentUser.role, 'profit.view') ? <ProfitLossPage /> : null;
      case 'employees':
        return hasPermission(currentUser.role, 'employees.manage') ? (
          <EmployeesPage currentUser={currentUser} />
        ) : null;
      case 'settings':
        return hasPermission(currentUser.role, 'settings.manage') ? (
          <SettingsPage
            onSettingsSaved={(s) => {
              setBusinessName(s.businessName);
              setBusinessGstin(s.gstin);
              setLogoDataUrl(s.logoDataUrl);
            }}
          />
        ) : null;
      default:
        return null;
    }
  };

  return (
    <AppShell
      activeNav={safeNav}
      onNavigate={handleNavigate}
      onQuickNewInvoice={() => {
        handleNavigate('billing');
        setOpenNewInvoice(true);
      }}
      onOpenShortcuts={() => setShortcutsOpen(true)}
      onLogout={() => void handleLogout()}
      currentUser={currentUser}
      businessName={businessName}
      businessGstin={businessGstin}
      logoDataUrl={logoDataUrl}
      networkOffline={networkOffline}
      networkMessage={networkMessage}
      onRetryConnection={() => void loadSettingsSummary()}
    >
      {hasPermission(currentUser.role, 'billing.view') && (
        <div className={safeNav === 'billing' ? 'block' : 'hidden'}>
          <BillingPage
            currentUser={currentUser}
            isVisible={safeNav === 'billing'}
            openNewOnMount={openNewInvoice}
            onConsumedOpenNew={() => setOpenNewInvoice(false)}
          />
        </div>
      )}
      {safeNav !== 'billing' && renderPage()}

      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard Shortcuts"
        subtitle="Fast keyboard controls for daily GARUDA PACKS billing"
        maxWidthClass="max-w-md"
        footer={
          <Button variant="primary" onClick={() => setShortcutsOpen(false)}>
            Got It
          </Button>
        }
      >
        <div className="space-y-2.5 text-[13px]">
          {[
            { keys: 'Ctrl + N', action: 'Start a New Bill (safe prompt if items entered)' },
            { keys: 'Ctrl + K', action: 'Focus active Search / Quick Product bar' },
            { keys: 'Ctrl + S', action: 'Save Draft Bill / Purchase / Settings' },
            { keys: '↑ / ↓ / Enter', action: 'Pick highlighted product & jump to Quantity' },
            { keys: 'Tab / Shift + Tab', action: 'Move smoothly across fields' },
            { keys: 'Esc', action: 'Close open dialog (confirms if unsaved edits)' },
            { keys: 'F1 or ?', action: 'Open / close this Keyboard Shortcuts dialog' },
          ].map((row) => (
            <div
              key={row.keys}
              className="flex items-center justify-between gap-4 rounded-[8px] border border-olive-border bg-olive-pale/50 px-3 py-2"
            >
              <span className="text-olive-ink">{row.action}</span>
              <kbd className="shrink-0 rounded-[6px] border border-olive-border bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-olive-dark">
                {row.keys}
              </kbd>
            </div>
          ))}
        </div>
      </Modal>
    </AppShell>
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <AppContent />
  </ToastProvider>
);

export default App;
