import React, { useCallback, useEffect, useState } from 'react';
import { hasPermission } from '@shared/constants/permissions';
import { AuthUserDTO } from '@shared/types/api';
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

const AppContent: React.FC = () => {
  const toast = useToast();
  const [authLoading, setAuthLoading] = useState(true);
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

  const loadSettingsSummary = useCallback(async () => {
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
  }, [loadSettingsSummary]);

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

  const handleNavigate = (target: NavKey) => {
    if (!currentUser) return;
    const item = NAV_ITEMS.find((n) => n.key === target);
    if (!item || !hasPermission(currentUser.role, item.permission)) {
      toast.error('Access denied: your account does not have permission for this section.');
      return;
    }
    setActiveNav(target);
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-olive-canvas text-sm font-medium text-olive-muted">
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
    </AppShell>
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <AppContent />
  </ToastProvider>
);

export default App;
