import React, { useCallback, useEffect, useState } from 'react';
import { Monitor } from 'lucide-react';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO } from '@shared/types/api';
import { Button } from './components/ui/Button';
import { Modal } from './components/ui/Modal';
import { AppShell, NAV_ITEMS, NavKey } from './components/layout/AppShell';
import { ToastProvider, useToast } from './hooks/useToast';
import { unwrapApi } from './lib/api';
import { BillingPage } from './pages/BillingPage';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { LoginPage } from './pages/LoginPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ProductsPage } from './pages/ProductsPage';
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
  const bridgeAvailable = hasDesktopBridge();
  const [authLoading, setAuthLoading] = useState(bridgeAvailable);
  const [needsInitialAdminSetup, setNeedsInitialAdminSetup] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUserDTO | null>(null);

  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [openNewInvoice, setOpenNewInvoice] = useState(false);
  const [openNewProduct, setOpenNewProduct] = useState(false);
  const [openNewCustomer, setOpenNewCustomer] = useState(false);
  const [openNewPurchase, setOpenNewPurchase] = useState(false);

  const [businessName, setBusinessName] = useState('GARUDA PACKS');
  const [businessGstin, setBusinessGstin] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const loadSettingsSummary = useCallback(async () => {
    if (!window.api?.settings) return;
    try {
      const s = await unwrapApi(window.api.settings.get());
      setBusinessName(s.businessName);
      setBusinessGstin(s.gstin);
      setLogoDataUrl(s.logoDataUrl);
    } catch {
      // Ignore settings read errors before login or if unauthorized
    }
  }, []);

  useEffect(() => {
    if (!bridgeAvailable) {
      setAuthLoading(false);
      return;
    }
    let active = true;
    unwrapApi(window.api.auth.getStatus())
      .then(async (status) => {
        if (!active) return;
        setNeedsInitialAdminSetup(status.needsInitialSetup);
        setCurrentUser(status.user);
        if (status.user) {
          await loadSettingsSummary();
        }
      })
      .catch(() => {
        if (!active) return;
        setCurrentUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bridgeAvailable, loadSettingsSummary]);

  const handleAuthenticated = async (user: AuthUserDTO) => {
    setCurrentUser(user);
    setNeedsInitialAdminSetup(false);
    setActiveNav('dashboard');
    await loadSettingsSummary();
  };

  const handleLogout = async () => {
    try {
      await window.api.auth.logout();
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

  if (!currentUser) {
    return (
      <LoginPage
        needsInitialAdminSetup={needsInitialAdminSetup}
        logoDataUrl={logoDataUrl}
        onAuthenticated={handleAuthenticated}
      />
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
