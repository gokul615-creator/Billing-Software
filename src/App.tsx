import React, { useEffect, useState } from 'react';
import { AppShell, NavKey } from './components/layout/AppShell';
import { ToastProvider } from './hooks/useToast';
import { unwrapApi } from './lib/api';
import { BackupPage } from './pages/BackupPage';
import { BillingPage } from './pages/BillingPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { InventoryPage } from './pages/InventoryPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ProductsPage } from './pages/ProductsPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SuppliersPage } from './pages/SuppliersPage';

const AppContent: React.FC = () => {
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [openNewInvoice, setOpenNewInvoice] = useState(false);
  const [businessName, setBusinessName] = useState('My Wholesale Enterprise');
  const [businessGstin, setBusinessGstin] = useState('');

  useEffect(() => {
    unwrapApi(window.api.settings.get())
      .then((s) => {
        setBusinessName(s.businessName);
        setBusinessGstin(s.gstin);
      })
      .catch(() => {});
  }, []);

  const renderPage = () => {
    switch (activeNav) {
      case 'dashboard':
        return (
          <DashboardPage
            onNavigate={setActiveNav}
            onQuickNewInvoice={() => {
              setActiveNav('billing');
              setOpenNewInvoice(true);
            }}
          />
        );
      case 'billing':
        return (
          <BillingPage
            openNewOnMount={openNewInvoice}
            onConsumedOpenNew={() => setOpenNewInvoice(false)}
          />
        );
      case 'purchases':
        return <PurchasesPage />;
      case 'inventory':
        return <InventoryPage />;
      case 'payments':
        return <PaymentsPage />;
      case 'expenses':
        return <ExpensesPage />;
      case 'reports':
        return <ReportsPage />;
      case 'settings':
        return (
          <SettingsPage
            onSettingsSaved={(s) => {
              setBusinessName(s.businessName);
              setBusinessGstin(s.gstin);
            }}
          />
        );
      case 'categories':
        return <CategoriesPage />;
      case 'products':
        return <ProductsPage />;
      case 'customers':
        return <CustomersPage />;
      case 'suppliers':
        return <SuppliersPage />;
      case 'backup':
        return <BackupPage />;
      default:
        return null;
    }
  };

  return (
    <AppShell
      activeNav={activeNav}
      onNavigate={setActiveNav}
      onQuickNewInvoice={() => {
        setActiveNav('billing');
        setOpenNewInvoice(true);
      }}
      businessName={businessName}
      businessGstin={businessGstin}
    >
      {renderPage()}
    </AppShell>
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <AppContent />
  </ToastProvider>
);

export default App;
