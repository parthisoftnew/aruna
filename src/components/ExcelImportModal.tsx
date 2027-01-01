import { AlertTriangle, Download, Sparkles, Upload, X } from 'lucide-react';
import React, { useState } from 'react';
import { useToast } from '../context/ToastContext';
import { useBillingMutations } from '../hooks/useBillingData';
import { computeGstBreakdown, groupShipmentsByRoute } from '../lib/billing';
import { computeDueDate, formatDateIN, getIndianFinancialYear, parseDateToISO } from '../lib/dates';
import {
  downloadShipmentTemplateXlsx,
  extractRawSheetGrid,
  parseArunaWorkbook,
  type ParsedArunaWorkbook,
  type ParsedWorkbookRow,
} from '../lib/excelParser';
import { auth } from '../lib/firebase';
import { computeShipmentCharge, fromPaise, toPaise } from '../lib/money';
import type { Customer, Invoice, RouteItem, SellerSettings, Shipment } from '../types/domain';

interface ExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  customers: Customer[];
  routes: RouteItem[];
  shipments: Shipment[];
  settings: SellerSettings;
}

export function ExcelImportModal({
  open,
  onClose,
  customers,
  routes,
  shipments,
  settings,
}: ExcelImportModalProps) {
  const { notify } = useToast();
  const mutations = useBillingMutations();

  const [mode, setMode] = useState<'aruna' | 'generic'>('aruna');
  const [parsed, setParsed] = useState<ParsedArunaWorkbook | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [createInvoiceOnImport, setCreateInvoiceOnImport] = useState(true);
  const [cleaningAi, setCleaningAi] = useState(false);

  // Generic column mapping state
  const [rawGrid, setRawGrid] = useState<unknown[][]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [colMap, setColMap] = useState({
    date: 0,
    awbNo: 1,
    routeCode: 2,
    pieces: 3,
    weightKg: 4,
    rateRupees: 5,
    remarks: 6,
  });

  if (!open) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();

    if (mode === 'aruna') {
      const result = parseArunaWorkbook({
        buffer,
        fileName: file.name,
        existingShipments: shipments,
        customers,
        minChargePaise: settings.defaultMinChargePaise,
      });
      setParsed(result);
      const matched = customers.find(
        (c) =>
          c.name.toLowerCase() === result.customerName.toLowerCase() ||
          (result.customerName &&
            c.name.toLowerCase().includes(result.customerName.toLowerCase().split(' ')[0]))
      );
      setSelectedCustomerId(matched?.id || '__CREATE_NEW__');
    } else {
      const { grid } = extractRawSheetGrid(buffer);
      if (grid.length < 2) {
        notify({ title: 'Spreadsheet appears empty', tone: 'error' });
        return;
      }
      setRawGrid(grid);
      setHeaders((grid[0] || []).map((h, i) => String(h || `Column ${i + 1}`)));
      setSelectedCustomerId(customers[0]?.id || '');
    }
  };

  const updateRowField = (idx: number, patch: Partial<ParsedWorkbookRow>) => {
    if (!parsed) return;
    const nextRows = parsed.rows.map((r, i) => {
      if (i !== idx) return r;
      const merged = { ...r, ...patch };
      const charge = computeShipmentCharge({
        weightKg: merged.weightKg,
        ratePerKgPaise: toPaise(merged.rateRupees),
        minChargePaise: settings.defaultMinChargePaise,
      });
      return {
        ...merged,
        computedAmountRupees: fromPaise(charge.chargeableAmountPaise),
        minChargeApplied: charge.minChargeApplied,
        errors: merged.dateIso && merged.weightKg > 0 && merged.awbNo && merged.routeCode ? [] : merged.errors,
      };
    });
    const annexureTotalRupees = nextRows.reduce((acc, r) => acc + r.computedAmountRupees, 0);
    setParsed({
      ...parsed,
      rows: nextRows,
      annexureTotalRupees,
      discrepancyRupees:
        parsed.summaryTotalRupees > 0
          ? Math.round((annexureTotalRupees - parsed.summaryTotalRupees) * 100) / 100
          : 0,
    });
  };

  const handleCleanWithAi = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    setCleaningAi(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/ai/clean-rows', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || ''}`,
        },
        body: JSON.stringify({
          knownRoutes: routes.map((r) => r.code),
          rows: parsed.rows.slice(0, 50).map((r) => ({
            rowIndex: r.rowIndex,
            dateIso: r.dateIso,
            routeCode: r.routeCode,
            awbNo: r.awbNo,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        notify({ title: 'AI cleaning failed', description: data.error, tone: 'error' });
        return;
      }
      const suggestions: Array<{ rowIndex: number; routeCode: string; dateIso: string }> =
        data.suggestions || [];
      const sugMap = new Map(suggestions.map((s) => [s.rowIndex, s]));
      setParsed((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          rows: prev.rows.map((r) => {
            const s = sugMap.get(r.rowIndex);
            if (!s) return r;
            return {
              ...r,
              routeCode: s.routeCode || r.routeCode,
              dateIso: parseDateToISO(s.dateIso) || r.dateIso,
            };
          }),
        };
      });
      notify({ title: `Applied ${suggestions.length} AI cleanup suggestions`, tone: 'success' });
    } catch (err) {
      notify({
        title: 'AI cleaning error',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setCleaningAi(false);
    }
  };

  const handleConfirmArunaImport = async () => {
    if (!parsed) return;
    const blockingErrors = parsed.rows.filter((r) => r.errors.length > 0);
    if (blockingErrors.length > 0) {
      notify({
        title: `Resolve ${blockingErrors.length} row error(s) before importing`,
        tone: 'error',
      });
      return;
    }

    const now = new Date().toISOString();
    let targetCustomer = customers.find((c) => c.id === selectedCustomerId);

    if (!targetCustomer) {
      const newCust: Customer = {
        id: `cust-${Date.now().toString(36)}`,
        name: parsed.customerName || parsed.fileName.replace(/\.xlsx?$/i, ''),
        shortCode: (parsed.customerName || 'CUST').slice(0, 4).toUpperCase(),
        billingAddress: parsed.billingAddress || 'Chennai',
        city: 'Chennai',
        state: 'Tamil Nadu',
        stateCode: parsed.stateCode || '33',
        pan: parsed.pan,
        gstin: parsed.gstin,
        rcmDefault: parsed.rcm,
        gstRatePct: settings.defaultGstRatePct,
        paymentTermsDays: settings.defaultPaymentTermsDays,
        minChargePaiseOverride: null,
        contactName: '',
        contactEmail: '',
        contactPhone: '',
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      await mutations.saveCustomer.mutateAsync(newCust);
      targetCustomer = newCust;
    }

    const invoiceId = createInvoiceOnImport ? `inv-imp-${Date.now().toString(36)}` : null;

    const newShipments: Shipment[] = parsed.rows.map((r, i) => {
      const ratePerKgPaise = toPaise(r.rateRupees);
      const charge = computeShipmentCharge({
        weightKg: r.weightKg,
        ratePerKgPaise,
        minChargePaise: targetCustomer?.minChargePaiseOverride ?? settings.defaultMinChargePaise,
      });
      return {
        id: `ship-imp-${Date.now().toString(36)}-${i}`,
        date: r.dateIso,
        awbNo: r.awbNo,
        customerId: targetCustomer!.id,
        routeCode: r.routeCode,
        pieces: r.pieces,
        weightKg: r.weightKg,
        ratePerKgPaise,
        computedAmountPaise: charge.computedAmountPaise,
        chargeableAmountPaise: charge.chargeableAmountPaise,
        minChargeApplied: charge.minChargeApplied,
        status: createInvoiceOnImport ? 'Billed' : 'Unbilled',
        invoiceId,
        createdAt: now,
        updatedAt: now,
      };
    });

    await mutations.saveShipmentsBatch.mutateAsync(newShipments);

    if (createInvoiceOnImport && invoiceId) {
      const routeSummaries = groupShipmentsByRoute(newShipments);
      const subtotalPaise = routeSummaries.reduce((acc, s) => acc + s.amountPaise, 0);
      const tax = computeGstBreakdown({
        subtotalPaise,
        rcm: parsed.rcm,
        gstRatePct: targetCustomer.gstRatePct,
        sellerStateCode: settings.stateCode,
        customerStateCode: targetCustomer.stateCode,
        roundingMode: settings.roundingMode,
      });

      const inv: Invoice = {
        id: invoiceId,
        docType: 'INVOICE',
        invoiceNo: parsed.invoiceNo || 'DRAFT',
        financialYear: getIndianFinancialYear(parsed.invoiceDateIso),
        invoiceDate: parsed.invoiceDateIso,
        dueDate: computeDueDate(parsed.invoiceDateIso, targetCustomer.paymentTermsDays),
        periodStart:
          parsed.periodStartIso ||
          newShipments.map((s) => s.date).sort()[0] ||
          parsed.invoiceDateIso,
        periodEnd:
          parsed.periodEndIso ||
          newShipments.map((s) => s.date).sort().slice(-1)[0] ||
          parsed.invoiceDateIso,
        customerId: targetCustomer.id,
        customerSnapshot: {
          name: targetCustomer.name,
          billingAddress: targetCustomer.billingAddress,
          pan: targetCustomer.pan,
          gstin: targetCustomer.gstin,
          stateCode: targetCustomer.stateCode,
        },
        rcm: parsed.rcm,
        gstRatePct: targetCustomer.gstRatePct,
        routeSummaries,
        lines: newShipments.map((s) => ({
          shipmentId: s.id,
          date: s.date,
          awbNo: s.awbNo,
          routeCode: s.routeCode,
          pieces: s.pieces,
          weightKg: s.weightKg,
          ratePerKgPaise: s.ratePerKgPaise,
          chargeableAmountPaise: s.chargeableAmountPaise,
          minChargeApplied: s.minChargeApplied,
        })),
        subtotalPaise,
        cgstPaise: tax.cgstPaise,
        sgstPaise: tax.sgstPaise,
        igstPaise: tax.igstPaise,
        roundOffPaise: tax.roundOffPaise,
        grandTotalPaise: tax.grandTotalPaise,
        paidAmountPaise: 0,
        balanceDuePaise: tax.grandTotalPaise,
        amountInWords: tax.amountInWords,
        status: 'Draft',
        ...(parsed.summaryTotalRupees > 0
          ? {
              importedOriginalSummaryPaise: toPaise(parsed.summaryTotalRupees),
              reconciliationDiscrepancyPaise:
                subtotalPaise - toPaise(parsed.summaryTotalRupees),
            }
          : {}),
        createdBy: 'excel-import',
        createdAt: now,
        updatedAt: now,
      };
      await mutations.saveDraftInvoice.mutateAsync(inv);
    }

    notify({
      title: `Imported ${newShipments.length} shipments`,
      description: createInvoiceOnImport ? 'Created Draft invoice for reconciliation review.' : undefined,
      tone: 'success',
    });
    setParsed(null);
    onClose();
  };

  const handleConfirmGenericImport = async () => {
    if (rawGrid.length < 2 || !selectedCustomerId) return;
    const cust = customers.find((c) => c.id === selectedCustomerId);
    const minCharge = cust?.minChargePaiseOverride ?? settings.defaultMinChargePaise;
    const now = new Date().toISOString();

    const toImport: Shipment[] = [];
    for (let r = 1; r < rawGrid.length; r++) {
      const row = rawGrid[r] || [];
      const dateIso = parseDateToISO(row[colMap.date] as string | number);
      const awbNo = String(row[colMap.awbNo] ?? '').trim();
      const routeCode = String(row[colMap.routeCode] ?? '').trim().toUpperCase();
      const pieces = Number(row[colMap.pieces]) || 1;
      const weightKg = Number(row[colMap.weightKg]) || 0;
      const rateRupees = Number(row[colMap.rateRupees]) || 0;
      const remarks = String(row[colMap.remarks] ?? '').trim();
      if (!dateIso || !awbNo || !routeCode || weightKg <= 0) continue;

      const ratePerKgPaise = toPaise(rateRupees);
      const charge = computeShipmentCharge({ weightKg, ratePerKgPaise, minChargePaise: minCharge });
      toImport.push({
        id: `ship-csv-${Date.now().toString(36)}-${r}`,
        date: dateIso,
        awbNo,
        customerId: selectedCustomerId,
        routeCode,
        pieces,
        weightKg,
        ratePerKgPaise,
        computedAmountPaise: charge.computedAmountPaise,
        chargeableAmountPaise: charge.chargeableAmountPaise,
        minChargeApplied: charge.minChargeApplied,
        remarks,
        status: 'Unbilled',
        invoiceId: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (toImport.length === 0) {
      notify({ title: 'No valid rows found with mapped columns', tone: 'error' });
      return;
    }
    await mutations.saveShipmentsBatch.mutateAsync(toImport);
    notify({ title: `Imported ${toImport.length} shipments`, tone: 'success' });
    setRawGrid([]);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Excel &amp; CSV Shipment Importer
            </h3>
            <p className="text-xs text-slate-500">
              Import Aruna Enterprises monthly invoice workbooks or map generic CSV/XLSX files
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={downloadShipmentTemplateXlsx}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Template</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setMode('aruna');
                  setRawGrid([]);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                  mode === 'aruna'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Aruna Workbook (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('generic');
                  setParsed(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                  mode === 'generic'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Generic CSV / XLSX Mapping
              </button>
            </div>

            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer hover:bg-slate-800 dark:hover:bg-slate-200">
              <Upload className="w-3.5 h-3.5" />
              <span>Choose Workbook File</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>

          {mode === 'aruna' && parsed && (
            <div className="space-y-4">
              {/* Parsed Header & Discrepancy Alert */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs">
                <div>
                  <p className="text-slate-500">Workbook Customer</p>
                  <p className="font-semibold text-sm mt-0.5">{parsed.customerName || 'Unknown'}</p>
                  <p className="font-mono text-slate-500 mt-1">
                    GSTIN: {parsed.gstin || 'Blank'} · PAN: {parsed.pan || 'Blank'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Invoice Meta</p>
                  <p className="font-mono font-semibold mt-0.5">
                    {parsed.invoiceNo || 'Unnumbered'} · {formatDateIN(parsed.invoiceDateIso)}
                  </p>
                  <p className="text-slate-500 mt-1">
                    RCM: {parsed.rcm ? 'YES' : 'NO'} · {parsed.rows.length} Annexure rows
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Summary vs Annexure Check</p>
                  <p className="font-mono font-semibold mt-0.5 tabular-nums">
                    Workbook: ₹{parsed.summaryTotalRupees.toLocaleString('en-IN')} · Lines: ₹
                    {parsed.annexureTotalRupees.toLocaleString('en-IN')}
                  </p>
                  {parsed.discrepancyRupees !== 0 && (
                    <p className="text-amber-600 font-medium mt-1">
                      Discrepancy: ₹{parsed.discrepancyRupees.toLocaleString('en-IN')}
                    </p>
                  )}
                </div>
              </div>

              {(parsed.customerErrors.length > 0 || parsed.customerWarnings.length > 0) && (
                <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs space-y-1">
                  {parsed.customerErrors.map((err, i) => (
                    <p key={i} className="text-red-700 dark:text-red-400 font-medium">
                      Error: {err}
                    </p>
                  ))}
                  {parsed.customerWarnings.map((w, i) => (
                    <p key={i} className="text-amber-800 dark:text-amber-300">
                      Warning: {w}
                    </p>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Target Customer:
                  </label>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                  >
                    <option value="__CREATE_NEW__">
                      + Create New Customer ({parsed.customerName || 'From Workbook'})
                    </option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-3">
                  {settings.aiAssistantEnabled && (
                    <button
                      type="button"
                      disabled={cleaningAi}
                      onClick={handleCleanWithAi}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{cleaningAi ? 'Cleaning...' : 'Clean Rows with AI'}</span>
                    </button>
                  )}

                  <label className="inline-flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={createInvoiceOnImport}
                      onChange={(e) => setCreateInvoiceOnImport(e.target.checked)}
                    />
                    <span>Also create Draft Invoice with reconciliation check</span>
                  </label>
                </div>
              </div>

              {/* Inline Editable Preview Table */}
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg max-h-80">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="py-2 px-2.5 text-left">Row</th>
                      <th className="py-2 px-2.5 text-left">Date</th>
                      <th className="py-2 px-2.5 text-left">AWB No</th>
                      <th className="py-2 px-2.5 text-left">Route</th>
                      <th className="py-2 px-2.5 text-right">Pcs</th>
                      <th className="py-2 px-2.5 text-right">Weight</th>
                      <th className="py-2 px-2.5 text-right">Rate</th>
                      <th className="py-2 px-2.5 text-right">Computed</th>
                      <th className="py-2 px-2.5 text-left">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {parsed.rows.map((r, idx) => (
                      <tr key={idx} className={r.errors.length > 0 ? 'bg-red-50/60 dark:bg-red-950/20' : ''}>
                        <td className="py-1.5 px-2.5 font-mono text-slate-400">{r.rowIndex}</td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="date"
                            value={r.dateIso}
                            onChange={(e) => updateRowField(idx, { dateIso: e.target.value })}
                            className="border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 bg-transparent font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            value={r.awbNo}
                            onChange={(e) => updateRowField(idx, { awbNo: e.target.value })}
                            className="w-28 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 bg-transparent font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            value={r.routeCode}
                            onChange={(e) => updateRowField(idx, { routeCode: e.target.value.toUpperCase() })}
                            className="w-24 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 bg-transparent font-mono uppercase"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            value={r.pieces}
                            onChange={(e) => updateRowField(idx, { pieces: Number(e.target.value) })}
                            className="w-14 text-right border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 bg-transparent font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={r.weightKg}
                            onChange={(e) => updateRowField(idx, { weightKg: Number(e.target.value) })}
                            className="w-20 text-right border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 bg-transparent font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right">
                          <input
                            type="number"
                            step="0.25"
                            value={r.rateRupees}
                            onChange={(e) => updateRowField(idx, { rateRupees: Number(e.target.value) })}
                            className="w-16 text-right border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 bg-transparent font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono font-semibold tabular-nums">
                          ₹{r.computedAmountRupees.toLocaleString('en-IN')}
                        </td>
                        <td className="py-1.5 px-2.5">
                          {r.errors.length > 0 && (
                            <span className="text-red-600 font-medium">{r.errors.join('; ')}</span>
                          )}
                          {r.errors.length === 0 && r.warnings.length > 0 && (
                            <span className="text-amber-600 inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              {r.warnings[0]}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {mode === 'generic' && rawGrid.length > 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-slate-500 mb-1">Customer</label>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                {(
                  [
                    ['date', 'Date Column'],
                    ['awbNo', 'AWB No Column'],
                    ['routeCode', 'Route Column'],
                    ['pieces', 'Pieces Column'],
                    ['weightKg', 'Weight (kg) Column'],
                    ['rateRupees', 'Rate (₹/kg) Column'],
                    ['remarks', 'Remarks Column'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-slate-500 mb-1">{label}</label>
                    <select
                      value={colMap[key]}
                      onChange={(e) =>
                        setColMap((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                      }
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                    >
                      {headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                Previewing {Math.min(5, rawGrid.length - 1)} of {rawGrid.length - 1} data rows.
              </p>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
          >
            Cancel
          </button>
          {mode === 'aruna' && parsed && (
            <button
              type="button"
              disabled={mutations.saveShipmentsBatch.isPending}
              onClick={handleConfirmArunaImport}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
            >
              {mutations.saveShipmentsBatch.isPending
                ? 'Importing...'
                : `Import ${parsed.rows.length} Shipments`}
            </button>
          )}
          {mode === 'generic' && rawGrid.length > 1 && (
            <button
              type="button"
              disabled={mutations.saveShipmentsBatch.isPending}
              onClick={handleConfirmGenericImport}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
            >
              Import Mapped Rows
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
