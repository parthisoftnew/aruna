import { AlertTriangle, Database, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useBillingMutations } from '../hooks/useBillingData';
import { getFinancialYearBounds, getIndianFinancialYear } from '../lib/dates';
import { formatINR, fromPaise } from '../lib/money';
import type { Customer, Invoice, Payment, Shipment } from '../types/domain';

interface DashboardPageProps {
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  shipments: Shipment[];
}

export function DashboardPage({
  customers,
  invoices,
  payments,
  shipments,
}: DashboardPageProps) {
  const { isAdmin, canEdit } = useAuth();
  const { notify } = useToast();
  const mutations = useBillingMutations();

  const [fyFilter, setFyFilter] = useState<string>('2026-27');
  const [monthFilter, setMonthFilter] = useState<string>('2026-11');

  const todayIso = new Date().toISOString().slice(0, 10);
  const fyBounds = useMemo(() => getFinancialYearBounds(fyFilter), [fyFilter]);

  const activeInvoices = useMemo(
    () =>
      invoices.filter(
        (i) =>
          i.status !== 'Cancelled' &&
          i.status !== 'Draft' &&
          i.invoiceDate >= fyBounds.start &&
          i.invoiceDate <= fyBounds.end
      ),
    [invoices, fyBounds]
  );

  const metrics = useMemo(() => {
    let monthBilled = 0;
    let totalOutstanding = 0;
    let overdueAmount = 0;
    let overdueCount = 0;

    for (const inv of activeInvoices) {
      if (inv.invoiceDate.startsWith(monthFilter)) {
        monthBilled += inv.docType === 'CREDIT_NOTE' ? -inv.grandTotalPaise : inv.grandTotalPaise;
      }
      totalOutstanding += inv.balanceDuePaise;
      if (inv.balanceDuePaise > 0 && inv.dueDate < todayIso) {
        overdueAmount += inv.balanceDuePaise;
        overdueCount += 1;
      }
    }

    const monthCollections = payments
      .filter((p) => p.date.startsWith(monthFilter))
      .reduce((acc, p) => acc + p.totalSettledPaise, 0);

    const unbilledCount = shipments.filter((s) => s.status === 'Unbilled').length;
    const discrepanciesCount = invoices.filter(
      (i) => i.reconciliationDiscrepancyPaise && i.reconciliationDiscrepancyPaise !== 0
    ).length;

    return {
      monthBilled,
      totalOutstanding,
      overdueAmount,
      overdueCount,
      monthCollections,
      unbilledCount,
      discrepanciesCount,
    };
  }, [activeInvoices, payments, shipments, invoices, monthFilter, todayIso]);

  const routeChartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of activeInvoices) {
      for (const r of inv.routeSummaries) {
        map.set(r.routeCode, (map.get(r.routeCode) || 0) + r.amountPaise);
      }
    }
    return Array.from(map.entries())
      .map(([route, paise]) => ({ route, revenue: Math.round(fromPaise(paise)) }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [activeInvoices]);

  const monthlyTrendData = useMemo(() => {
    // 12-month Apr..Mar series for selected FY
    const startYear = Number(fyFilter.split('-')[0]) || 2026;
    const months: Array<{ ym: string; label: string }> = [];
    const names = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
    for (let i = 0; i < 12; i++) {
      const mNum = ((3 + i) % 12) + 1;
      const y = mNum >= 4 ? startYear : startYear + 1;
      months.push({
        ym: `${y}-${String(mNum).padStart(2, '0')}`,
        label: `${names[i]} ${String(y).slice(-2)}`,
      });
    }
    return months.map(({ ym, label }) => {
      const billed = activeInvoices
        .filter((i) => i.invoiceDate.startsWith(ym))
        .reduce((acc, i) => acc + i.grandTotalPaise, 0);
      const collected = payments
        .filter((p) => p.date.startsWith(ym))
        .reduce((acc, p) => acc + p.totalSettledPaise, 0);
      return {
        month: label,
        billed: Math.round(fromPaise(billed)),
        collected: Math.round(fromPaise(collected)),
      };
    });
  }, [activeInvoices, payments, fyFilter]);

  const topCustomers = useMemo(() => {
    const map = new Map<string, { name: string; billed: number; due: number }>();
    for (const inv of activeInvoices) {
      const prev = map.get(inv.customerId) || {
        name: inv.customerSnapshot.name,
        billed: 0,
        due: 0,
      };
      prev.billed += inv.grandTotalPaise;
      prev.due += inv.balanceDuePaise;
      map.set(inv.customerId, prev);
    }
    return Array.from(map.values())
      .sort((a, b) => b.billed - a.billed)
      .slice(0, 6);
  }, [activeInvoices]);

  const handleSeed = async () => {
    try {
      const res = await mutations.seedInitialData.mutateAsync();
      notify({
        title: 'Sample ledger loaded',
        description: `Added ${res.counts.customers} customers, ${res.counts.shipments} shipments, and ${res.counts.invoices} invoices.`,
        tone: 'success',
      });
    } catch (err) {
      notify({
        title: 'Failed to seed data',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const isEmpty = customers.length === 0 && invoices.length === 0;

  return (
    <div className="space-y-6">
      {isEmpty && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Welcome to Aruna Billing
            </h2>
            <p className="text-xs text-slate-500 max-w-xl">
              Load the initial Aruna Enterprises dataset (all 6 monthly courier accounts, rate cards, shipments, and reconciliation checks) or import your Excel workbooks directly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/shipments"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Excel</span>
            </Link>
            {(isAdmin || canEdit) && (
              <button
                type="button"
                disabled={mutations.seedInitialData.isPending}
                onClick={handleSeed}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {mutations.seedInitialData.isPending
                    ? 'Loading Dataset...'
                    : 'Load Aruna Sample Dataset'}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Billing Overview
          </h2>
          <p className="text-xs text-slate-500">
            Financial Year {fyFilter} · Selected month {monthFilter} · {metrics.unbilledCount} unbilled AWBs ready
          </p>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <select
            value={fyFilter}
            onChange={(e) => setFyFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono"
          >
            <option value={getIndianFinancialYear(todayIso)}>FY {getIndianFinancialYear(todayIso)}</option>
            <option value="2026-27">FY 2026-27</option>
            <option value="2025-26">FY 2025-26</option>
          </select>
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono"
          />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Billing ({monthFilter})</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums">
            {formatINR(metrics.monthBilled)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Collections ({monthFilter})</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(metrics.monthCollections)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Outstanding Receivables</p>
          <p className="mt-2 text-2xl font-bold font-mono tabular-nums">
            {formatINR(metrics.totalOutstanding)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">
            Overdue Invoices ({metrics.overdueCount})
          </p>
          <p
            className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
              metrics.overdueAmount > 0 ? 'text-red-600' : ''
            }`}
          >
            {formatINR(metrics.overdueAmount)}
          </p>
        </div>
      </div>

      {metrics.discrepanciesCount > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {metrics.discrepanciesCount} imported invoice(s) had Excel summary totals that differed from Annexure lines and were auto-reconciled.
            </span>
          </div>
          <Link to="/invoices" className="font-medium underline shrink-0">
            Review Invoices
          </Link>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold mb-4">12-Month Billing vs Collections (₹)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyTrendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="billed"
                  name="Billed (₹)"
                  stroke="#0f172a"
                  fill="#cbd5e1"
                  fillOpacity={0.5}
                />
                <Area
                  type="monotone"
                  dataKey="collected"
                  name="Collected (₹)"
                  stroke="#16a34a"
                  fill="#bbf7d0"
                  fillOpacity={0.4}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold mb-4">Route-Wise Revenue (FY {fyFilter})</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={routeChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="route" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="revenue" name="Revenue (₹)" fill="#0f172a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Customers */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Top Customers (FY {fyFilter})</h3>
          <Link to="/customers" className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100">
            View all
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-4 text-left font-medium">Customer</th>
                <th className="py-2.5 px-4 text-right font-medium">Billed (FY)</th>
                <th className="py-2.5 px-4 text-right font-medium">Balance Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {topCustomers.map((c) => (
                <tr key={c.name}>
                  <td className="py-2.5 px-4 font-medium">{c.name}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                    {formatINR(c.billed)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {formatINR(c.due)}
                  </td>
                </tr>
              ))}
              {topCustomers.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-slate-500">
                    No finalised invoices in FY {fyFilter} yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
