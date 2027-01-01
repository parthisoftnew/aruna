import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { useBillingData } from './hooks/useBillingData';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { RateCardsPage } from './pages/RateCardsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ShipmentsPage } from './pages/ShipmentsPage';
import { buildInitialSellerSettings } from './services/seedData';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function AuthenticatedApp() {
  const { authReady, firebaseUser, appUser, signOut } = useAuth();
  const billing = useBillingData();

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading Aruna Billing...
      </div>
    );
  }

  if (!firebaseUser || !appUser) {
    return <LoginScreen />;
  }

  if (!appUser.active) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 text-center">
          <h2 className="text-base font-semibold">Account Inactive</h2>
          <p className="text-xs text-slate-500">
            Your access for {appUser.email} has been deactivated by an administrator.
          </p>
          <button
            type="button"
            onClick={signOut}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const effectiveSettings = billing.settings ?? buildInitialSellerSettings();

  return (
    <AppShell
      settings={effectiveSettings}
      customers={billing.customers}
      shipments={billing.shipments}
      invoices={billing.invoices}
      payments={billing.payments}
    >
      {billing.isLoading ? (
        <div className="space-y-4 animate-pulse">
          <div className="h-8 w-48 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
            ))}
          </div>
          <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      ) : billing.error ? (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-6 text-sm text-red-700 dark:text-red-400">
          {billing.error instanceof Error ? billing.error.message : 'Unable to load billing data.'}
        </div>
      ) : (
        <Routes>
          <Route
            path="/"
            element={
              <DashboardPage
                customers={billing.customers}
                invoices={billing.invoices}
                payments={billing.payments}
                shipments={billing.shipments}
              />
            }
          />
          <Route
            path="/shipments"
            element={
              <ShipmentsPage
                shipments={billing.shipments}
                customers={billing.customers}
                routes={billing.routes}
                rateCards={billing.rateCards}
                settings={effectiveSettings}
              />
            }
          />
          <Route
            path="/invoices"
            element={
              <InvoicesPage
                invoices={billing.invoices}
                customers={billing.customers}
                shipments={billing.shipments}
                settings={effectiveSettings}
              />
            }
          />
          <Route
            path="/customers"
            element={
              <CustomersPage
                customers={billing.customers}
                rateCards={billing.rateCards}
                routes={billing.routes}
                settings={effectiveSettings}
              />
            }
          />
          <Route
            path="/rate-cards"
            element={
              <RateCardsPage
                customers={billing.customers}
                rateCards={billing.rateCards}
                routes={billing.routes}
                settings={effectiveSettings}
              />
            }
          />
          <Route
            path="/payments"
            element={
              <PaymentsPage
                payments={billing.payments}
                invoices={billing.invoices}
                customers={billing.customers}
                settings={effectiveSettings}
              />
            }
          />
          <Route
            path="/reports"
            element={
              <ReportsPage
                customers={billing.customers}
                invoices={billing.invoices}
                shipments={billing.shipments}
              />
            }
          />
          <Route
            path="/settings"
            element={
              <SettingsPage settings={effectiveSettings} routes={billing.routes} />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <AuthenticatedApp />
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
