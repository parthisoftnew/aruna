import {
  AlertTriangle,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExcelImportModal } from '../components/ExcelImportModal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useBillingMutations } from '../hooks/useBillingData';
import { resolveRateForShipment } from '../lib/billing';
import { formatDateIN, parseDateToISO } from '../lib/dates';
import { exportShipmentsXlsx } from '../lib/excelParser';
import { computeShipmentCharge, formatINR, fromPaise, toPaise } from '../lib/money';
import type {
  Customer,
  RateCard,
  RouteItem,
  SellerSettings,
  Shipment,
  ShipmentStatus,
} from '../types/domain';

interface ShipmentsPageProps {
  shipments: Shipment[];
  customers: Customer[];
  routes: RouteItem[];
  rateCards: RateCard[];
  settings: SellerSettings;
}

export function ShipmentsPage({
  shipments,
  customers,
  routes,
  rateCards,
  settings,
}: ShipmentsPageProps) {
  const { canEdit } = useAuth();
  const { notify, confirm } = useToast();
  const mutations = useBillingMutations();
  const [searchParams] = useSearchParams();

  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [customerFilter, setCustomerFilter] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<'date' | 'awbNo' | 'amount'>('date');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  // Quick Entry Row State (spreadsheet-like bar)
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [entryAwb, setEntryAwb] = useState('');
  const [entryCustomerId, setEntryCustomerId] = useState(customers[0]?.id || '');
  const [entryRoute, setEntryRoute] = useState(routes[0]?.code || 'MAA-COK');
  const [entryPieces, setEntryPieces] = useState('1');
  const [entryWeight, setEntryWeight] = useState('');
  const [entryRateOverride, setEntryRateOverride] = useState<string>('');
  const [entryOverrideReason, setEntryOverrideReason] = useState('');
  const [entryRemarks, setEntryRemarks] = useState('');

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  // Auto-resolved rate from Rate Card for entry bar
  const resolvedRate = useMemo(() => {
    const cid = entryCustomerId || customers[0]?.id;
    if (!cid) return null;
    return resolveRateForShipment({
      customerId: cid,
      routeCode: entryRoute,
      date: entryDate,
      rateCards,
    });
  }, [entryCustomerId, entryRoute, entryDate, rateCards, customers]);

  const activeEntryCust = custMap.get(entryCustomerId || customers[0]?.id || '');
  const activeEntryRatePaise =
    entryRateOverride !== ''
      ? toPaise(Number(entryRateOverride) || 0)
      : resolvedRate?.ratePerKgPaise ?? 0;

  const entryChargePreview = useMemo(() => {
    const w = Number(entryWeight) || 0;
    const minCharge =
      activeEntryCust?.minChargePaiseOverride ?? settings.defaultMinChargePaise;
    return computeShipmentCharge({
      weightKg: w,
      ratePerKgPaise: activeEntryRatePaise,
      minChargePaise: minCharge,
    });
  }, [entryWeight, activeEntryRatePaise, activeEntryCust, settings.defaultMinChargePaise]);

  // Duplicate AWB check
  const awbDuplicateStatus = useMemo(() => {
    const clean = entryAwb.trim().toUpperCase();
    if (!clean) return null;
    const sameCust = shipments.some(
      (s) => s.awbNo.trim().toUpperCase() === clean && s.customerId === (entryCustomerId || customers[0]?.id)
    );
    if (sameCust) return 'block' as const;
    const otherCust = shipments.some((s) => s.awbNo.trim().toUpperCase() === clean);
    if (otherCust) return 'warn' as const;
    return null;
  }, [entryAwb, entryCustomerId, customers, shipments]);

  const handleAddShipment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cid = entryCustomerId || customers[0]?.id;
    if (!cid) {
      notify({ title: 'Create a customer first', tone: 'error' });
      return;
    }
    const awb = entryAwb.trim();
    const weight = Number(entryWeight);
    if (!awb || !entryDate || !Number.isFinite(weight) || weight <= 0) {
      notify({ title: 'Enter Date, AWB No, and Weight (> 0)', tone: 'error' });
      return;
    }
    if (awbDuplicateStatus === 'block') {
      notify({
        title: `Duplicate AWB ${awb} blocked`,
        description: 'This AWB already exists for the selected customer.',
        tone: 'error',
      });
      return;
    }
    if (entryRateOverride !== '' && resolvedRate && activeEntryRatePaise !== resolvedRate.ratePerKgPaise && !entryOverrideReason.trim()) {
      notify({
        title: 'Override reason required',
        description: 'Provide a brief reason when overriding the Rate Card rate.',
        tone: 'warning',
      });
      return;
    }

    const now = new Date().toISOString();
    const newShip: Shipment = {
      id: `ship-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      date: entryDate,
      awbNo: awb,
      customerId: cid,
      routeCode: entryRoute,
      pieces: Math.max(1, Number(entryPieces) || 1),
      weightKg: weight,
      ratePerKgPaise: activeEntryRatePaise,
      computedAmountPaise: entryChargePreview.computedAmountPaise,
      chargeableAmountPaise: entryChargePreview.chargeableAmountPaise,
      minChargeApplied: entryChargePreview.minChargeApplied,
      ...(entryRateOverride !== '' && entryOverrideReason.trim()
        ? { rateOverrideReason: entryOverrideReason.trim() }
        : {}),
      remarks: entryRemarks.trim(),
      status: 'Unbilled',
      invoiceId: null,
      createdAt: now,
      updatedAt: now,
    };

    await mutations.saveShipment.mutateAsync(newShip);
    setEntryAwb('');
    setEntryWeight('');
    setEntryRateOverride('');
    setEntryOverrideReason('');
    setEntryRemarks('');
    notify({
      title: `Added AWB ${awb}`,
      description: awbDuplicateStatus === 'warn' ? 'Note: AWB also exists on another customer.' : undefined,
      tone: awbDuplicateStatus === 'warn' ? 'warning' : 'success',
    });
  };

  const handlePasteFromExcel = async () => {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const cid = entryCustomerId || customers[0]?.id;
    if (!cid || lines.length === 0) return;

    const cust = custMap.get(cid);
    const minCharge = cust?.minChargePaiseOverride ?? settings.defaultMinChargePaise;
    const now = new Date().toISOString();
    const batch: Shipment[] = [];

    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split('\t').map((c) => c.trim());
      if (cols.length < 4) continue;
      // Expected order: Date | AWB | Route | Pieces | Weight | Rate(opt)
      const dateIso = parseDateToISO(cols[0]) || entryDate;
      const awbNo = cols[1];
      const routeCode = (cols[2] || entryRoute).toUpperCase();
      const pieces = Number(cols[3]) || 1;
      const weightKg = Number(cols[4]) || 0;
      if (!awbNo || weightKg <= 0) continue;

      const card = resolveRateForShipment({
        customerId: cid,
        routeCode,
        date: dateIso,
        rateCards,
      });
      const ratePerKgPaise = cols[5] ? toPaise(Number(cols[5])) : card?.ratePerKgPaise ?? 0;
      const charge = computeShipmentCharge({
        weightKg,
        ratePerKgPaise,
        minChargePaise: minCharge,
      });

      batch.push({
        id: `ship-tsv-${Date.now().toString(36)}-${i}`,
        date: dateIso,
        awbNo,
        customerId: cid,
        routeCode,
        pieces,
        weightKg,
        ratePerKgPaise,
        computedAmountPaise: charge.computedAmountPaise,
        chargeableAmountPaise: charge.chargeableAmountPaise,
        minChargeApplied: charge.minChargeApplied,
        status: 'Unbilled',
        invoiceId: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (batch.length === 0) {
      notify({
        title: 'No valid tab-separated rows found',
        description: 'Expected columns: Date [Tab] AWB [Tab] Route [Tab] Pieces [Tab] Weight [Tab] Rate(optional)',
        tone: 'error',
      });
      return;
    }
    await mutations.saveShipmentsBatch.mutateAsync(batch);
    setPasteText('');
    setPasteOpen(false);
    notify({ title: `Pasted ${batch.length} shipments`, tone: 'success' });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = shipments.filter((s) => {
      if (customerFilter && s.customerId !== customerFilter) return false;
      if (routeFilter && s.routeCode !== routeFilter) return false;
      if (statusFilter && s.status !== statusFilter) return false;
      if (q) {
        const custName = custMap.get(s.customerId)?.name.toLowerCase() || '';
        return (
          s.awbNo.toLowerCase().includes(q) ||
          s.routeCode.toLowerCase().includes(q) ||
          custName.includes(q)
        );
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'date') cmp = a.date.localeCompare(b.date);
      else if (sortBy === 'awbNo') cmp = a.awbNo.localeCompare(b.awbNo);
      else cmp = a.chargeableAmountPaise - b.chargeableAmountPaise;
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [shipments, search, customerFilter, routeFilter, statusFilter, sortBy, sortAsc, custMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    const deletable = Array.from(selectedIds).filter((id) => {
      const s = shipments.find((x) => x.id === id);
      return s && s.status !== 'Billed';
    });
    if (deletable.length === 0) {
      notify({
        title: 'Only Unbilled or Disputed shipments can be deleted',
        tone: 'warning',
      });
      return;
    }
    const ok = await confirm({
      title: `Delete ${deletable.length} shipment(s)?`,
      description: 'Billed shipments locked on invoices will be skipped.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    await mutations.deleteShipments.mutateAsync(deletable);
    setSelectedIds(new Set());
    notify({ title: `Deleted ${deletable.length} shipment(s)`, tone: 'info' });
  };

  const toggleStatusDisputed = async (s: Shipment) => {
    if (!canEdit || s.status === 'Billed') return;
    const nextStatus: ShipmentStatus = s.status === 'Disputed' ? 'Unbilled' : 'Disputed';
    await mutations.saveShipment.mutateAsync({ ...s, status: nextStatus });
  };

  return (
    <div className="space-y-5">
      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            AWB Shipments Register
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {filtered.length} shipments · Tab through quick-entry cells and press Enter to add
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportShipmentsXlsx(filtered, customers)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => setPasteOpen((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Paste from Excel</span>
              </button>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-slate-200 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Import Workbook</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Paste from Excel panel */}
      {pasteOpen && canEdit && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Paste tab-separated rows from Excel for{' '}
              <span className="font-semibold">{activeEntryCust?.name || 'selected customer'}</span>:
              Date | AWB | Route | Pieces | Weight | Rate (optional)
            </p>
            <button
              type="button"
              onClick={() => setPasteOpen(false)}
              className="text-xs text-slate-500"
            >
              Close
            </button>
          </div>
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="02-12-2026	AWB9910	MAA-COK	2	15	7"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-mono"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handlePasteFromExcel}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
            >
              Add Pasted Rows
            </button>
          </div>
        </div>
      )}

      {/* Spreadsheet-like Quick Entry Grid */}
      {canEdit && (
        <form
          onSubmit={handleAddShipment}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2.5 items-end text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Date</label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">AWB No</label>
              <input
                type="text"
                value={entryAwb}
                onChange={(e) => setEntryAwb(e.target.value)}
                placeholder="AWB1001"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Customer</label>
              <select
                value={entryCustomerId || customers[0]?.id || ''}
                onChange={(e) => setEntryCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Route</label>
              <select
                value={entryRoute}
                onChange={(e) => setEntryRoute(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
              >
                {routes.map((r) => (
                  <option key={r.id} value={r.code}>
                    {r.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Pieces</label>
              <input
                type="number"
                min={1}
                value={entryPieces}
                onChange={(e) => setEntryPieces(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-right font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Weight (kg)</label>
              <input
                type="number"
                step="0.01"
                value={entryWeight}
                onChange={(e) => setEntryWeight(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-right font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Rate (₹/kg)
              </label>
              <input
                type="number"
                step="0.25"
                value={entryRateOverride}
                onChange={(e) => setEntryRateOverride(e.target.value)}
                placeholder={
                  resolvedRate ? String(fromPaise(resolvedRate.ratePerKgPaise)) : '0'
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-right font-mono"
              />
            </div>
            <div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium hover:bg-slate-800 dark:hover:bg-slate-200"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Amount:{' '}
                <strong className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatINR(entryChargePreview.chargeableAmountPaise)}
                </strong>
              </span>
              {entryChargePreview.minChargeApplied && (
                <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-medium">
                  Min charge applied (₹{fromPaise(activeEntryCust?.minChargePaiseOverride ?? settings.defaultMinChargePaise)})
                </span>
              )}
              {awbDuplicateStatus === 'block' && (
                <span className="text-red-600 font-medium inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Duplicate AWB for this customer (blocked)
                </span>
              )}
              {awbDuplicateStatus === 'warn' && (
                <span className="text-amber-600 font-medium inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  AWB exists on another customer
                </span>
              )}
            </div>

            {entryRateOverride !== '' && (
              <input
                type="text"
                value={entryOverrideReason}
                onChange={(e) => setEntryOverrideReason(e.target.value)}
                placeholder="Reason for rate override..."
                className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-1 text-xs w-64"
              />
            )}
          </div>
        </form>
      )}

      {/* Filters & Bulk Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search AWB, route, customer..."
            className="w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
          />
          <select
            value={customerFilter}
            onChange={(e) => {
              setCustomerFilter(e.target.value);
              setPage(1);
            }}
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
            value={routeFilter}
            onChange={(e) => {
              setRouteFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
          >
            <option value="">All Routes</option>
            {routes.map((r) => (
              <option key={r.id} value={r.code}>
                {r.code}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
          >
            <option value="">All Statuses</option>
            <option value="Unbilled">Unbilled</option>
            <option value="Billed">Billed</option>
            <option value="Disputed">Disputed</option>
          </select>
        </div>

        {canEdit && selectedIds.size > 0 && (
          <button
            type="button"
            onClick={handleBulkDelete}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Selected ({selectedIds.size})</span>
          </button>
        )}
      </div>

      {/* Data Grid */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-3 w-8">
                  <input
                    type="checkbox"
                    checked={paged.length > 0 && paged.every((s) => selectedIds.has(s.id))}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIds(new Set(paged.map((s) => s.id)));
                      else setSelectedIds(new Set());
                    }}
                  />
                </th>
                <th className="py-2.5 px-3 text-left">
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('date');
                      setSortAsc((a) => !a);
                    }}
                    className="font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Date
                  </button>
                </th>
                <th className="py-2.5 px-3 text-left">
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('awbNo');
                      setSortAsc((a) => !a);
                    }}
                    className="font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    AWB No
                  </button>
                </th>
                <th className="py-2.5 px-3 text-left font-medium">Customer</th>
                <th className="py-2.5 px-3 text-left font-medium">Route</th>
                <th className="py-2.5 px-3 text-right font-medium">Pieces</th>
                <th className="py-2.5 px-3 text-right font-medium">Weight (kg)</th>
                <th className="py-2.5 px-3 text-right font-medium">Rate (₹/kg)</th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('amount');
                      setSortAsc((a) => !a);
                    }}
                    className="font-medium hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Amount
                  </button>
                </th>
                <th className="py-2.5 px-3 text-left font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paged.map((s) => {
                const cust = custMap.get(s.customerId);
                return (
                  <tr
                    key={s.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2 px-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(s.id)}
                        onChange={() => toggleSelect(s.id)}
                      />
                    </td>
                    <td className="py-2 px-3 font-mono whitespace-nowrap">
                      {formatDateIN(s.date)}
                    </td>
                    <td className="py-2 px-3 font-mono font-medium whitespace-nowrap">
                      {s.awbNo}
                    </td>
                    <td className="py-2 px-3 max-w-[200px] truncate">{cust?.name || s.customerId}</td>
                    <td className="py-2 px-3 font-mono whitespace-nowrap">{s.routeCode}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{s.pieces}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {s.weightKg.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {fromPaise(s.ratePerKgPaise).toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      {formatINR(s.chargeableAmountPaise)}
                      {s.minChargeApplied && (
                        <span className="ml-1.5 text-[10px] font-sans font-medium bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 rounded">
                          Min charge applied
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!canEdit || s.status === 'Billed'}
                        onClick={() => toggleStatusDisputed(s)}
                        title={s.status !== 'Billed' ? 'Click to toggle Disputed' : 'Locked on invoice'}
                        className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                          s.status === 'Billed'
                            ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : s.status === 'Disputed'
                              ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {s.status}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500">
                    No shipments match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>
            Page {page} of {totalPages} ({filtered.length} rows)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        customers={customers}
        routes={routes}
        shipments={shipments}
        settings={settings}
      />
    </div>
  );
}
