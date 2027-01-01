import {
  ArrowLeftRight,
  ArrowRight,
  Calculator,
  FileDown,
  FileSpreadsheet,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useBillingMutations } from '../hooks/useBillingData';
import { resolveRateForShipment } from '../lib/billing';
import { formatDateIN } from '../lib/dates';
import { computeShipmentCharge, formatINR, fromPaise, toPaise } from '../lib/money';
import { exportReportTablePdf, exportReportTableXlsx } from '../lib/pdfGenerator';
import type { Customer, RateCard, RouteItem, SellerSettings } from '../types/domain';

interface RateCardsPageProps {
  customers: Customer[];
  rateCards: RateCard[];
  routes: RouteItem[];
  settings: SellerSettings;
}

const KNOWN_HUBS: Record<string, string> = {
  MAA: 'Chennai (MAA)',
  COK: 'Kochi (COK)',
  BLR: 'Bengaluru (BLR)',
  HSR: 'Hosur (HSR)',
  HYD: 'Hyderabad (HYD)',
  BOM: 'Mumbai (BOM)',
  DEL: 'Delhi (DEL)',
  CJB: 'Coimbatore (CJB)',
  IXM: 'Madurai (IXM)',
  TRV: 'Thiruvananthapuram (TRV)',
  CCU: 'Kolkata (CCU)',
  PNQ: 'Pune (PNQ)',
};

const WEIGHT_SLABS_KG = [5, 10, 15, 20, 25, 50, 100, 250, 500];

function splitRouteCode(code: string): { from: string; to: string } {
  const parts = code.trim().toUpperCase().split('-');
  return {
    from: parts[0] || '',
    to: parts[1] || '',
  };
}

function normalizeHubCode(input: string): string {
  const cleaned = input.trim().toUpperCase();
  const parenMatch = cleaned.match(/\(([A-Z]{2,5})\)/);
  if (parenMatch) return parenMatch[1];
  return cleaned.replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function hubLabel(code: string, routes: RouteItem[]): string {
  const upper = code.trim().toUpperCase();
  for (const r of routes) {
    const parts = splitRouteCode(r.code);
    if (parts.from === upper && r.origin) return r.origin;
    if (parts.to === upper && r.destination) return r.destination;
  }
  return KNOWN_HUBS[upper] || upper;
}

function cityShort(label: string): string {
  return label.replace(/\s*\([A-Z0-9]+\)\s*$/, '').trim();
}

export function RateCardsPage({
  customers,
  rateCards,
  routes,
  settings,
}: RateCardsPageProps) {
  const { canEdit } = useAuth();
  const { notify, confirm } = useToast();
  const mutations = useBillingMutations();

  const todayIso = new Date().toISOString().slice(0, 10);
  const [tab, setTab] = useState<'matrix' | 'schedule' | 'calculator'>('matrix');
  const [asOfDate, setAsOfDate] = useState(todayIso);
  const [customerFilter, setCustomerFilter] = useState('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);

  // Add / Update form state
  const [formOpen, setFormOpen] = useState(false);
  const [formCustomerId, setFormCustomerId] = useState(customers[0]?.id || '');
  const [formFrom, setFormFrom] = useState('MAA');
  const [formTo, setFormTo] = useState('COK');
  const [formRateRupees, setFormRateRupees] = useState('7');
  const [formEffectiveFrom, setFormEffectiveFrom] = useState(todayIso);
  const [formNotes, setFormNotes] = useState('');

  // Inline Matrix Edit modal state
  const [editCell, setEditCell] = useState<{
    customer: Customer;
    routeCode: string;
    from: string;
    to: string;
    currentRatePaise: number | null;
  } | null>(null);
  const [editRateRupees, setEditRateRupees] = useState('');
  const [editEffectiveFrom, setEditEffectiveFrom] = useState(todayIso);
  const [editNotes, setEditNotes] = useState('');

  // Calculator state
  const [calcCustomerId, setCalcCustomerId] = useState(customers[0]?.id || '');
  const [calcFrom, setCalcFrom] = useState('MAA');
  const [calcTo, setCalcTo] = useState('COK');
  const [calcWeightKg, setCalcWeightKg] = useState('25');
  const [calcDate, setCalcDate] = useState(todayIso);

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  // Unified list of all routes from route master + any route codes referenced in rateCards
  const allRouteCodes = useMemo(() => {
    const set = new Set<string>();
    for (const r of routes) {
      if (r.active) set.add(r.code.trim().toUpperCase());
    }
    for (const rc of rateCards) {
      if (rc.routeCode) set.add(rc.routeCode.trim().toUpperCase());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [routes, rateCards]);

  const allHubCodes = useMemo(() => {
    const set = new Set<string>(Object.keys(KNOWN_HUBS));
    for (const code of allRouteCodes) {
      const { from, to } = splitRouteCode(code);
      if (from) set.add(from);
      if (to) set.add(to);
    }
    return Array.from(set).sort();
  }, [allRouteCodes]);

  const filteredRouteCodes = useMemo(() => {
    const f = fromFilter.trim().toUpperCase();
    const t = toFilter.trim().toUpperCase();
    return allRouteCodes.filter((code) => {
      const parts = splitRouteCode(code);
      if (f && parts.from !== f) return false;
      if (t && parts.to !== t) return false;
      return true;
    });
  }, [allRouteCodes, fromFilter, toFilter]);

  const filteredCustomers = useMemo(() => {
    if (!customerFilter) return customers.filter((c) => c.active);
    return customers.filter((c) => c.id === customerFilter);
  }, [customers, customerFilter]);

  // Helper to get active rate as of `date` strictly (no future fallback)
  const getActiveCardAsOf = (customerId: string, routeCode: string, date: string): RateCard | null => {
    const target = routeCode.trim().toUpperCase();
    const matches = rateCards
      .filter(
        (rc) =>
          rc.customerId === customerId &&
          rc.routeCode.trim().toUpperCase() === target &&
          rc.effectiveFrom <= date
      )
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    return matches[0] ?? null;
  };

  const getFutureCardAfter = (customerId: string, routeCode: string, date: string): RateCard | null => {
    const target = routeCode.trim().toUpperCase();
    const matches = rateCards
      .filter(
        (rc) =>
          rc.customerId === customerId &&
          rc.routeCode.trim().toUpperCase() === target &&
          rc.effectiveFrom > date
      )
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    return matches[0] ?? null;
  };

  // Enriched schedule rows with Active / Superseded / Scheduled status
  const scheduleRows = useMemo(() => {
    const f = fromFilter.trim().toUpperCase();
    const t = toFilter.trim().toUpperCase();

    return rateCards
      .map((rc) => {
        const cust = custMap.get(rc.customerId);
        const { from, to } = splitRouteCode(rc.routeCode);
        const active = getActiveCardAsOf(rc.customerId, rc.routeCode, asOfDate);
        let status: 'Active' | 'Superseded' | 'Scheduled' = 'Superseded';
        if (rc.effectiveFrom > asOfDate) {
          status = 'Scheduled';
        } else if (active && active.id === rc.id) {
          status = 'Active';
        }
        const minChargePaise = cust?.minChargePaiseOverride ?? settings.defaultMinChargePaise;
        return {
          ...rc,
          customerName: cust?.name || rc.customerId,
          customerCode: cust?.shortCode || '',
          from,
          to,
          minChargePaise,
          status,
        };
      })
      .filter((row) => {
        if (customerFilter && row.customerId !== customerFilter) return false;
        if (f && row.from !== f) return false;
        if (t && row.to !== t) return false;
        if (activeOnly && row.status !== 'Active') return false;
        return true;
      })
      .sort((a, b) => {
        const cCmp = a.customerName.localeCompare(b.customerName);
        if (cCmp !== 0) return cCmp;
        const rCmp = a.routeCode.localeCompare(b.routeCode);
        if (rCmp !== 0) return rCmp;
        return b.effectiveFrom.localeCompare(a.effectiveFrom);
      });
  }, [rateCards, custMap, asOfDate, customerFilter, fromFilter, toFilter, activeOnly, settings.defaultMinChargePaise]);

  // Summary metrics
  const stats = useMemo(() => {
    let activePairs = 0;
    const activeCustomers = customers.filter((c) => c.active);
    for (const c of activeCustomers) {
      for (const code of allRouteCodes) {
        if (getActiveCardAsOf(c.id, code, asOfDate)) activePairs += 1;
      }
    }
    const scheduledCount = rateCards.filter((rc) => rc.effectiveFrom > asOfDate).length;
    return {
      customerCount: activeCustomers.length,
      routeCount: allRouteCodes.length,
      activePairs,
      scheduledCount,
    };
  }, [customers, allRouteCodes, rateCards, asOfDate]);

  // Ensure route master entry exists when creating a From → To pair
  const ensureRouteExists = async (fromCode: string, toCode: string) => {
    const code = `${fromCode}-${toCode}`;
    const exists = routes.some((r) => r.code.trim().toUpperCase() === code);
    if (!exists) {
      await mutations.saveRoute.mutateAsync({
        id: `route-${code.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
        code,
        origin: hubLabel(fromCode, routes),
        destination: hubLabel(toCode, routes),
        active: true,
      });
    }
    return code;
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cid = formCustomerId || customers[0]?.id;
    const fromCode = normalizeHubCode(formFrom);
    const toCode = normalizeHubCode(formTo);
    const rateNum = Number(formRateRupees);

    if (!cid) {
      notify({ title: 'Select a customer', tone: 'error' });
      return;
    }
    if (!fromCode || !toCode || fromCode === toCode) {
      notify({ title: 'Enter distinct From and To codes (e.g. MAA and COK)', tone: 'error' });
      return;
    }
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      notify({ title: 'Enter a valid rate per kg (> 0)', tone: 'error' });
      return;
    }

    try {
      const routeCode = await ensureRouteExists(fromCode, toCode);
      await mutations.saveRateCard.mutateAsync({
        id: `rc-${Date.now().toString(36)}`,
        customerId: cid,
        routeCode,
        ratePerKgPaise: toPaise(rateNum),
        effectiveFrom: formEffectiveFrom,
        notes: formNotes.trim(),
        createdAt: new Date().toISOString(),
      });
      setFormNotes('');
      setFormOpen(false);
      notify({
        title: `Rate saved: ${fromCode} → ${toCode} at ₹${rateNum}/kg`,
        description: `Effective from ${formatDateIN(formEffectiveFrom)}`,
        tone: 'success',
      });
    } catch (err) {
      notify({
        title: 'Failed to save rate card',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const openCellEditor = (customer: Customer, routeCode: string) => {
    if (!canEdit) return;
    const { from, to } = splitRouteCode(routeCode);
    const current = getActiveCardAsOf(customer.id, routeCode, asOfDate);
    setEditCell({
      customer,
      routeCode,
      from,
      to,
      currentRatePaise: current ? current.ratePerKgPaise : null,
    });
    setEditRateRupees(current ? String(fromPaise(current.ratePerKgPaise)) : '');
    setEditEffectiveFrom(asOfDate);
    setEditNotes('');
  };

  const handleSaveCellEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCell) return;
    const rateNum = Number(editRateRupees);
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      notify({ title: 'Enter a valid rate per kg (> 0)', tone: 'error' });
      return;
    }
    try {
      await mutations.saveRateCard.mutateAsync({
        id: `rc-${Date.now().toString(36)}`,
        customerId: editCell.customer.id,
        routeCode: editCell.routeCode,
        ratePerKgPaise: toPaise(rateNum),
        effectiveFrom: editEffectiveFrom,
        notes: editNotes.trim(),
        createdAt: new Date().toISOString(),
      });
      notify({
        title: `${editCell.customer.shortCode || editCell.customer.name} · ${editCell.from} → ${editCell.to}`,
        description: `Set to ₹${rateNum}/kg effective ${formatDateIN(editEffectiveFrom)}`,
        tone: 'success',
      });
      setEditCell(null);
    } catch (err) {
      notify({
        title: 'Failed to update rate',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const handleDeleteRate = async (rc: { id: string; customerName: string; routeCode: string }) => {
    const ok = await confirm({
      title: 'Delete rate entry?',
      description: `Remove ${rc.routeCode} rate for ${rc.customerName}. Existing invoices are not affected.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    await mutations.deleteRateCard.mutateAsync(rc.id);
    notify({ title: 'Rate card entry deleted', tone: 'info' });
  };

  // Exports
  const handleExportMatrixXlsx = () => {
    const headers = [
      'Customer',
      'Code',
      'Min Charge (₹/AWB)',
      ...filteredRouteCodes.map((c) => {
        const { from, to } = splitRouteCode(c);
        return `${from} → ${to} (₹/kg)`;
      }),
    ];
    const rows = filteredCustomers.map((cust) => [
      cust.name,
      cust.shortCode || '-',
      fromPaise(cust.minChargePaiseOverride ?? settings.defaultMinChargePaise),
      ...filteredRouteCodes.map((code) => {
        const card = getActiveCardAsOf(cust.id, code, asOfDate);
        return card ? fromPaise(card.ratePerKgPaise) : '-';
      }),
    ]);
    exportReportTableXlsx(
      `Aruna Enterprises — Customer Rate Card (From / To per kg, as of ${formatDateIN(asOfDate)})`,
      headers,
      rows,
      `Aruna_Rate_Card_${asOfDate}.xlsx`
    );
  };

  const handleExportMatrixPdf = () => {
    if (tab === 'schedule') {
      const headers = [
        'Customer',
        'From',
        'To',
        'Route',
        'Rate (Rs./kg)',
        'Min Charge (Rs.)',
        'Effective From',
        'Status',
        'Notes',
      ];
      const rows = scheduleRows.map((r) => [
        r.customerName,
        r.from,
        r.to,
        r.routeCode,
        fromPaise(r.ratePerKgPaise).toFixed(2),
        fromPaise(r.minChargePaise).toFixed(0),
        formatDateIN(r.effectiveFrom),
        r.status,
        r.notes || '-',
      ]);
      exportReportTablePdf(
        `Aruna Enterprises — From / To Rate Schedule (as of ${formatDateIN(asOfDate)})`,
        headers,
        rows,
        `Aruna_Rate_Schedule_${asOfDate}.pdf`
      );
      return;
    }

    const headers = [
      'Customer',
      'Min (Rs.)',
      ...filteredRouteCodes.map((c) => {
        const { from, to } = splitRouteCode(c);
        return `${from} -> ${to}`;
      }),
    ];
    const rows = filteredCustomers.map((cust) => [
      cust.name,
      String(fromPaise(cust.minChargePaiseOverride ?? settings.defaultMinChargePaise)),
      ...filteredRouteCodes.map((code) => {
        const card = getActiveCardAsOf(cust.id, code, asOfDate);
        return card ? `Rs. ${fromPaise(card.ratePerKgPaise).toFixed(2)}/kg` : '-';
      }),
    ]);
    exportReportTablePdf(
      `Aruna Enterprises — Customer Rate Card Matrix (Rs./kg, as of ${formatDateIN(asOfDate)})`,
      headers,
      rows,
      `Aruna_Rate_Card_Matrix_${asOfDate}.pdf`
    );
  };

  // Calculator resolution
  const calcCustomer = custMap.get(calcCustomerId || customers[0]?.id || '');
  const calcRouteCode = `${normalizeHubCode(calcFrom)}-${normalizeHubCode(calcTo)}`;
  const calcResolvedCard = useMemo(() => {
    if (!calcCustomer) return null;
    return resolveRateForShipment({
      customerId: calcCustomer.id,
      routeCode: calcRouteCode,
      date: calcDate,
      rateCards,
    });
  }, [calcCustomer, calcRouteCode, calcDate, rateCards]);

  const calcMinChargePaise =
    calcCustomer?.minChargePaiseOverride ?? settings.defaultMinChargePaise;

  const calcResult = useMemo(() => {
    const w = Number(calcWeightKg) || 0;
    const ratePaise = calcResolvedCard?.ratePerKgPaise ?? 0;
    return computeShipmentCharge({
      weightKg: w,
      ratePerKgPaise: ratePaise,
      minChargePaise: calcMinChargePaise,
    });
  }, [calcWeightKg, calcResolvedCard, calcMinChargePaise]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Rate Card (From / To by kg)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {stats.customerCount} active customers · {stats.routeCount} routes · {stats.activePairs} active rates
            {stats.scheduledCount > 0 ? ` · ${stats.scheduledCount} upcoming revision(s)` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportMatrixXlsx}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportMatrixPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setFormCustomerId(customerFilter || customers[0]?.id || '');
                setFormEffectiveFrom(asOfDate);
                setFormOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-slate-200 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add / Revise Rate</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Add / Revise Rate Form */}
      {formOpen && canEdit && (
        <form
          onSubmit={handleSaveForm}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add or Revise Customer Route Rate
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-600"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Customer
              </label>
              <select
                value={formCustomerId}
                onChange={(e) => setFormCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                From (Origin)
              </label>
              <input
                type="text"
                list="aruna-hub-list"
                value={formFrom}
                onChange={(e) => setFormFrom(e.target.value.toUpperCase())}
                placeholder="MAA"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono uppercase"
              />
            </div>

            <div className="lg:col-span-1 flex justify-center">
              <button
                type="button"
                onClick={() => {
                  const prevFrom = formFrom;
                  setFormFrom(formTo);
                  setFormTo(prevFrom);
                }}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                title="Swap From and To"
                aria-label="Swap From and To"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                To (Destination)
              </label>
              <input
                type="text"
                list="aruna-hub-list"
                value={formTo}
                onChange={(e) => setFormTo(e.target.value.toUpperCase())}
                placeholder="COK"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono uppercase"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Rate (₹ / kg)
              </label>
              <input
                type="number"
                step="0.25"
                min="0.01"
                value={formRateRupees}
                onChange={(e) => setFormRateRupees(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Effective From
              </label>
              <input
                type="date"
                value={formEffectiveFrom}
                onChange={(e) => setFormEffectiveFrom(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input
              type="text"
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="Optional note (e.g. Fuel surcharge revision, annual contract rate)..."
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={mutations.saveRateCard.isPending}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
              >
                {mutations.saveRateCard.isPending ? 'Saving...' : 'Save Rate Card'}
              </button>
            </div>
          </div>

          <datalist id="aruna-hub-list">
            {allHubCodes.map((code) => (
              <option key={code} value={code}>
                {hubLabel(code, routes)}
              </option>
            ))}
          </datalist>
        </form>
      )}

      {/* Tabs & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('matrix')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'matrix'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Customer × Route Matrix
          </button>
          <button
            type="button"
            onClick={() => setTab('schedule')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'schedule'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            From / To Schedule ({scheduleRows.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('calculator')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'calculator'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Rate Calculator</span>
          </button>
        </div>

        {tab !== 'calculator' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
            >
              <option value="">All Customers</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={fromFilter}
              onChange={(e) => setFromFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
            >
              <option value="">From: All</option>
              {Array.from(new Set(allRouteCodes.map((c) => splitRouteCode(c).from)))
                .filter(Boolean)
                .sort()
                .map((code) => (
                  <option key={code} value={code}>
                    From: {code}
                  </option>
                ))}
            </select>

            <select
              value={toFilter}
              onChange={(e) => setToFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
            >
              <option value="">To: All</option>
              {Array.from(new Set(allRouteCodes.map((c) => splitRouteCode(c).to)))
                .filter(Boolean)
                .sort()
                .map((code) => (
                  <option key={code} value={code}>
                    To: {code}
                  </option>
                ))}
            </select>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">As of</span>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
              />
            </div>

            {tab === 'schedule' && (
              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 pl-1">
                <input
                  type="checkbox"
                  checked={activeOnly}
                  onChange={(e) => setActiveOnly(e.target.checked)}
                />
                <span>Active only</span>
              </label>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: Customer × From/To Matrix */}
      {tab === 'matrix' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4 text-left font-semibold sticky left-0 bg-slate-50 dark:bg-slate-800/90 z-10 min-w-[220px]">
                    Customer
                  </th>
                  <th className="py-3 px-3 text-right font-medium whitespace-nowrap">
                    Min / AWB
                  </th>
                  {filteredRouteCodes.map((code) => {
                    const { from, to } = splitRouteCode(code);
                    return (
                      <th
                        key={code}
                        className="py-3 px-3 text-right font-semibold whitespace-nowrap min-w-[128px]"
                      >
                        <div className="inline-flex items-center justify-end gap-1 font-mono text-slate-900 dark:text-slate-100">
                          <span>{from}</span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                          <span>{to}</span>
                        </div>
                        <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                          {cityShort(hubLabel(from, routes))} to {cityShort(hubLabel(to, routes))}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCustomers.map((cust) => {
                  const minCharge =
                    cust.minChargePaiseOverride ?? settings.defaultMinChargePaise;
                  return (
                    <tr
                      key={cust.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="py-3 px-4 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-100 dark:border-slate-800">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {cust.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {cust.shortCode || '—'} · {cust.rcmDefault ? 'RCM' : `${cust.gstRatePct}% GST`}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatINR(minCharge)}
                        {cust.minChargePaiseOverride !== null && (
                          <div className="text-[10px] text-amber-600">Override</div>
                        )}
                      </td>
                      {filteredRouteCodes.map((code) => {
                        const activeCard = getActiveCardAsOf(cust.id, code, asOfDate);
                        const futureCard = getFutureCardAfter(cust.id, code, asOfDate);
                        return (
                          <td key={code} className="py-2 px-3 text-right align-middle">
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => openCellEditor(cust, code)}
                              className={`group w-full text-right rounded-lg px-2 py-1.5 transition-colors ${
                                canEdit
                                  ? 'hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
                                  : 'cursor-default'
                              }`}
                            >
                              {activeCard ? (
                                <div>
                                  <div className="inline-flex items-center justify-end gap-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                    <span>
                                      {formatINR(activeCard.ratePerKgPaise, {
                                        showDecimals: activeCard.ratePerKgPaise % 100 !== 0,
                                      })}
                                      /kg
                                    </span>
                                    {canEdit && (
                                      <Pencil className="w-2.5 h-2.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-mono">
                                    w.e.f. {formatDateIN(activeCard.effectiveFrom)}
                                  </div>
                                  {futureCard && (
                                    <div className="text-[10px] text-amber-600 dark:text-amber-400 font-mono">
                                      Next: {formatINR(futureCard.ratePerKgPaise)} ({formatDateIN(futureCard.effectiveFrom)})
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300">
                                  {canEdit ? '+ Set' : '—'}
                                </span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}

                {filteredCustomers.length === 0 && (
                  <tr>
                    <td
                      colSpan={2 + filteredRouteCodes.length}
                      className="py-12 text-center text-slate-500"
                    >
                      No customers found. Add customers or load the sample dataset on the Dashboard.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              Global default minimum charge: {formatINR(settings.defaultMinChargePaise)} per AWB (when weight × rate is lower).
            </span>
            {canEdit && <span>Click any cell to set or revise its ₹/kg rate.</span>}
          </div>
        </div>
      )}

      {/* TAB 2: Full From / To Schedule Table */}
      {tab === 'schedule' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-4 text-left font-medium">Customer</th>
                  <th className="py-2.5 px-3 text-left font-medium">From</th>
                  <th className="py-2.5 px-3 text-left font-medium">To</th>
                  <th className="py-2.5 px-3 text-right font-medium">Rate (₹/kg)</th>
                  <th className="py-2.5 px-3 text-right font-medium">Min Charge</th>
                  <th className="py-2.5 px-3 text-left font-medium">Effective From</th>
                  <th className="py-2.5 px-3 text-left font-medium">Status</th>
                  <th className="py-2.5 px-3 text-left font-medium">Notes</th>
                  {canEdit && <th className="py-2.5 px-4 text-right font-medium">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scheduleRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {row.customerName}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono font-semibold">{row.from}</span>
                      <span className="text-slate-400 ml-1.5 hidden sm:inline">
                        {cityShort(hubLabel(row.from, routes))}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono font-semibold">{row.to}</span>
                      <span className="text-slate-400 ml-1.5 hidden sm:inline">
                        {cityShort(hubLabel(row.to, routes))}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      {formatINR(row.ratePerKgPaise, {
                        showDecimals: row.ratePerKgPaise % 100 !== 0,
                      })}
                      /kg
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatINR(row.minChargePaise)}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {formatDateIN(row.effectiveFrom)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`text-xs font-medium ${
                          row.status === 'Active'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.status === 'Scheduled'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 max-w-[200px] truncate">
                      {row.notes || '—'}
                    </td>
                    {canEdit && (
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteRate(row)}
                          className="text-slate-400 hover:text-red-600"
                          aria-label="Delete rate entry"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {scheduleRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      No rate cards match your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Freight Rate Calculator & Slab Reference */}
      {tab === 'calculator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Calculate Freight Charge by Weight
            </h3>

            <div>
              <label className="block font-medium text-slate-500 mb-1">Customer</label>
              <select
                value={calcCustomerId || customers[0]?.id || ''}
                onChange={(e) => setCalcCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-5 gap-2 items-end">
              <div className="col-span-2">
                <label className="block font-medium text-slate-500 mb-1">From</label>
                <select
                  value={calcFrom}
                  onChange={(e) => setCalcFrom(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                >
                  {allHubCodes.map((code) => (
                    <option key={code} value={code}>
                      {code} — {cityShort(hubLabel(code, routes))}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    const f = calcFrom;
                    setCalcFrom(calcTo);
                    setCalcTo(f);
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  aria-label="Swap route"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-500 mb-1">To</label>
                <select
                  value={calcTo}
                  onChange={(e) => setCalcTo(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                >
                  {allHubCodes.map((code) => (
                    <option key={code} value={code}>
                      {code} — {cityShort(hubLabel(code, routes))}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-500 mb-1">Weight (kg)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={calcWeightKg}
                  onChange={(e) => setCalcWeightKg(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Shipment Date</label>
                <input
                  type="date"
                  value={calcDate}
                  onChange={(e) => setCalcDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                />
              </div>
            </div>

            {calcResolvedCard ? (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Matched Route</span>
                  <span className="font-mono font-medium">
                    {calcFrom} → {calcTo}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Applied Rate (w.e.f. {formatDateIN(calcResolvedCard.effectiveFrom)})</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatINR(calcResolvedCard.ratePerKgPaise, {
                      showDecimals: calcResolvedCard.ratePerKgPaise % 100 !== 0,
                    })}
                    /kg
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Base Amount ({calcWeightKg || 0} kg × Rate)</span>
                  <span className="font-mono tabular-nums">
                    {formatINR(calcResult.computedAmountPaise, { showDecimals: true })}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Minimum Charge Rule</span>
                  <span className="font-mono tabular-nums">
                    {formatINR(calcMinChargePaise)}
                    {calcResult.minChargeApplied ? ' (Applied)' : ''}
                  </span>
                </div>
                <div className="flex items-baseline justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Chargeable Amount
                  </span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatINR(calcResult.chargeableAmountPaise)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3 text-amber-800 dark:text-amber-300">
                No rate card configured yet for {calcCustomer?.name || 'customer'} on{' '}
                <span className="font-mono font-semibold">{calcRouteCode}</span>.
              </div>
            )}
          </div>

          {/* Quick Weight Reference Table */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Weight Reference Schedule ({calcFrom} → {calcTo})
              </h3>
              <span className="text-xs text-slate-500">
                {calcCustomer?.shortCode || calcCustomer?.name}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 px-4 text-right font-medium">Weight (kg)</th>
                    <th className="py-2.5 px-4 text-right font-medium">Rate (₹/kg)</th>
                    <th className="py-2.5 px-4 text-right font-medium">Base Amount</th>
                    <th className="py-2.5 px-4 text-right font-medium">Chargeable Amount</th>
                    <th className="py-2.5 px-4 text-left font-medium">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {WEIGHT_SLABS_KG.map((kg) => {
                    const ratePaise = calcResolvedCard?.ratePerKgPaise ?? 0;
                    const res = computeShipmentCharge({
                      weightKg: kg,
                      ratePerKgPaise: ratePaise,
                      minChargePaise: calcMinChargePaise,
                    });
                    return (
                      <tr key={kg}>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                          {kg} kg
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {calcResolvedCard
                            ? formatINR(ratePaise, { showDecimals: ratePaise % 100 !== 0 })
                            : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {calcResolvedCard ? formatINR(res.computedAmountPaise) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {calcResolvedCard ? formatINR(res.chargeableAmountPaise) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-amber-700 dark:text-amber-400">
                          {calcResolvedCard && res.minChargeApplied ? 'Min charge applied' : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Matrix Cell Edit Modal */}
      {editCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveCellEdit}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {editCell.from} → {editCell.to} Rate
                </h3>
                <p className="text-slate-500 mt-0.5">
                  {editCell.customer.name}
                  {editCell.currentRatePaise !== null
                    ? ` · Current: ${formatINR(editCell.currentRatePaise, { showDecimals: editCell.currentRatePaise % 100 !== 0 })}/kg`
                    : ' · No active rate'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditCell(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-500 mb-1">New Rate (₹/kg)</label>
                <input
                  type="number"
                  step="0.25"
                  min="0.01"
                  required
                  autoFocus
                  value={editRateRupees}
                  onChange={(e) => setEditRateRupees(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Effective From</label>
                <input
                  type="date"
                  required
                  value={editEffectiveFrom}
                  onChange={(e) => setEditEffectiveFrom(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-500 mb-1">Notes (optional)</label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="e.g. Mid-month revision"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditCell(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={mutations.saveRateCard.isPending}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
              >
                Save Rate
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
