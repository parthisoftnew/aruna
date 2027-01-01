import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CreditCard,
  Eye,
  FileDown,
  FileSpreadsheet,
  Layers,
  Lock,
  Plus,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { InvoicePreview } from '../components/InvoicePreview';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useBillingMutations } from '../hooks/useBillingData';
import { computeGstBreakdown, groupShipmentsByRoute } from '../lib/billing';
import { computeDueDate, formatDateIN, getIndianFinancialYear } from '../lib/dates';
import { exportInvoiceWorkbookXlsx } from '../lib/excelParser';
import { formatINR, toPaise } from '../lib/money';
import { downloadInvoicePdf, downloadMonthlyInvoicesZip } from '../lib/pdfGenerator';
import { validateGSTIN } from '../lib/validation';
import type { Customer, Invoice, SellerSettings, Shipment } from '../types/domain';

interface InvoicesPageProps {
  invoices: Invoice[];
  customers: Customer[];
  shipments: Shipment[];
  settings: SellerSettings;
}

const STATUS_STYLE: Record<Invoice['status'], string> = {
  Draft: 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
  Finalised: 'border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300',
  Sent: 'border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300',
  'Partially Paid': 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300',
  Paid: 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300',
  Cancelled: 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300',
};

export function InvoicesPage({
  invoices,
  customers,
  shipments,
  settings,
}: InvoicesPageProps) {
  const { canEdit } = useAuth();
  const { notify, confirm } = useToast();
  const mutations = useBillingMutations();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>('2026-11');
  const [previewId, setPreviewId] = useState<string>(() => searchParams.get('preview') || '');
  const [wizardOpen, setWizardOpen] = useState(false);

  // Adjustment (CN/DN) modal state
  const [adjTarget, setAdjTarget] = useState<{
    invoice: Invoice;
    docType: 'CREDIT_NOTE' | 'DEBIT_NOTE';
  } | null>(null);
  const [adjAmountRupees, setAdjAmountRupees] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Wizard state
  const [wizCustomerId, setWizCustomerId] = useState(customers[0]?.id || '');
  const [wizPeriodStart, setWizPeriodStart] = useState('2026-12-01');
  const [wizPeriodEnd, setWizPeriodEnd] = useState('2026-12-31');
  const [wizInvoiceDate, setWizInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [wizRcm, setWizRcm] = useState(true);
  const [wizGstPct, setWizGstPct] = useState(String(settings.defaultGstRatePct));

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (statusFilter && inv.status !== statusFilter) return false;
      return true;
    });
  }, [invoices, statusFilter]);

  const previewInvoice = invoices.find((i) => i.id === previewId) || null;

  // Live preview invoice built inside Wizard
  const wizardCustomer = custMap.get(wizCustomerId || customers[0]?.id || '');
  const wizardShipments = useMemo(() => {
    if (!wizardCustomer) return [];
    return shipments.filter(
      (s) =>
        s.customerId === wizardCustomer.id &&
        s.status === 'Unbilled' &&
        s.date >= wizPeriodStart &&
        s.date <= wizPeriodEnd
    );
  }, [shipments, wizardCustomer, wizPeriodStart, wizPeriodEnd]);

  const wizardPreviewInvoice: Invoice | null = useMemo(() => {
    if (!wizardCustomer) return null;
    const routeSummaries = groupShipmentsByRoute(wizardShipments);
    const subtotalPaise = routeSummaries.reduce((acc, r) => acc + r.amountPaise, 0);
    const gstPct = Number(wizGstPct) || 0;
    const tax = computeGstBreakdown({
      subtotalPaise,
      rcm: wizRcm,
      gstRatePct: gstPct,
      sellerStateCode: settings.stateCode,
      customerStateCode: wizardCustomer.stateCode,
      roundingMode: settings.roundingMode,
    });
    const now = new Date().toISOString();
    return {
      id: 'preview',
      docType: 'INVOICE',
      invoiceNo: 'DRAFT (Preview)',
      financialYear: getIndianFinancialYear(wizInvoiceDate),
      invoiceDate: wizInvoiceDate,
      dueDate: computeDueDate(wizInvoiceDate, wizardCustomer.paymentTermsDays),
      periodStart: wizPeriodStart,
      periodEnd: wizPeriodEnd,
      customerId: wizardCustomer.id,
      customerSnapshot: {
        name: wizardCustomer.name,
        billingAddress: wizardCustomer.billingAddress,
        pan: wizardCustomer.pan,
        gstin: wizardCustomer.gstin,
        stateCode: wizardCustomer.stateCode,
      },
      rcm: wizRcm,
      gstRatePct: gstPct,
      routeSummaries,
      lines: wizardShipments.map((s) => ({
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
      createdBy: '',
      createdAt: now,
      updatedAt: now,
    };
  }, [wizardCustomer, wizardShipments, wizRcm, wizGstPct, wizInvoiceDate, wizPeriodStart, wizPeriodEnd, settings]);

  const handleSaveWizardDraft = async (andFinalise: boolean) => {
    if (!wizardPreviewInvoice || !wizardCustomer) return;
    if (wizardShipments.length === 0) {
      notify({ title: 'No unbilled shipments found in this date range', tone: 'error' });
      return;
    }

    if (andFinalise && !wizardPreviewInvoice.rcm) {
      const gstCheck = validateGSTIN(wizardCustomer.gstin, {
        expectedStateCode: wizardCustomer.stateCode,
        expectedPan: wizardCustomer.pan,
      });
      if (!gstCheck.valid) {
        notify({
          title: 'Cannot finalise forward-charge (RCM = No) invoice',
          description: gstCheck.errors.join('; '),
          tone: 'error',
        });
        return;
      }
    }

    const id = `inv-${Date.now().toString(36)}`;
    const draft: Invoice = {
      ...wizardPreviewInvoice,
      id,
      invoiceNo: 'DRAFT',
    };
    await mutations.saveDraftInvoice.mutateAsync(draft);

    if (andFinalise) {
      const finalised = await mutations.finaliseInvoice.mutateAsync(id);
      setPreviewId(finalised.id);
      notify({ title: `Finalised ${finalised.invoiceNo}`, tone: 'success' });
    } else {
      setPreviewId(id);
      notify({ title: 'Draft invoice saved', tone: 'success' });
    }
    setWizardOpen(false);
  };

  const handleFinaliseExisting = async (inv: Invoice) => {
    if (!inv.rcm) {
      const gstCheck = validateGSTIN(inv.customerSnapshot.gstin, {
        expectedStateCode: inv.customerSnapshot.stateCode,
        expectedPan: inv.customerSnapshot.pan,
      });
      if (!gstCheck.valid) {
        notify({
          title: 'Finalise blocked: invalid customer GSTIN for RCM = No',
          description: gstCheck.errors.join('; '),
          tone: 'error',
        });
        return;
      }
    }
    const ok = await confirm({
      title: 'Finalise & Lock Invoice?',
      description: `Assigns the next sequential invoice number and locks ${inv.lines.length} AWB shipments. Finalised invoices cannot be edited.`,
      confirmLabel: 'Finalise Invoice',
    });
    if (!ok) return;
    const finalised = await mutations.finaliseInvoice.mutateAsync(inv.id);
    notify({ title: `Assigned ${finalised.invoiceNo}`, tone: 'success' });
  };

  const handleBulkGenerateMonth = async () => {
    const [year, month] = monthFilter.split('-').map(Number);
    if (!year || !month) return;
    const start = `${monthFilter}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const end = `${monthFilter}-${String(lastDay).padStart(2, '0')}`;

    const byCustomer = new Map<string, Shipment[]>();
    for (const s of shipments) {
      if (s.status === 'Unbilled' && s.date >= start && s.date <= end) {
        const arr = byCustomer.get(s.customerId) || [];
        arr.push(s);
        byCustomer.set(s.customerId, arr);
      }
    }

    if (byCustomer.size === 0) {
      notify({
        title: `No unbilled shipments in ${monthFilter}`,
        description: 'Select another month or add unbilled shipments first.',
        tone: 'info',
      });
      return;
    }

    const ok = await confirm({
      title: `Bulk-generate ${byCustomer.size} Draft Invoice(s)?`,
      description: `Creates Draft invoices for ${byCustomer.size} customer(s) covering ${formatDateIN(start)} to ${formatDateIN(end)}.`,
      confirmLabel: 'Generate Drafts',
    });
    if (!ok) return;

    const now = new Date().toISOString();
    for (const [cid, list] of byCustomer.entries()) {
      const cust = custMap.get(cid);
      if (!cust) continue;
      const routeSummaries = groupShipmentsByRoute(list);
      const subtotalPaise = routeSummaries.reduce((acc, r) => acc + r.amountPaise, 0);
      const tax = computeGstBreakdown({
        subtotalPaise,
        rcm: cust.rcmDefault,
        gstRatePct: cust.gstRatePct,
        sellerStateCode: settings.stateCode,
        customerStateCode: cust.stateCode,
        roundingMode: settings.roundingMode,
      });

      const draft: Invoice = {
        id: `inv-${Date.now().toString(36)}-${cust.shortCode.toLowerCase()}`,
        docType: 'INVOICE',
        invoiceNo: 'DRAFT',
        financialYear: getIndianFinancialYear(end),
        invoiceDate: end,
        dueDate: computeDueDate(end, cust.paymentTermsDays),
        periodStart: start,
        periodEnd: end,
        customerId: cid,
        customerSnapshot: {
          name: cust.name,
          billingAddress: cust.billingAddress,
          pan: cust.pan,
          gstin: cust.gstin,
          stateCode: cust.stateCode,
        },
        rcm: cust.rcmDefault,
        gstRatePct: cust.gstRatePct,
        routeSummaries,
        lines: list.map((s) => ({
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
        createdBy: 'bulk-wizard',
        createdAt: now,
        updatedAt: now,
      };
      await mutations.saveDraftInvoice.mutateAsync(draft);
    }

    notify({ title: `Created ${byCustomer.size} Draft invoice(s)`, tone: 'success' });
  };

  const handleDownloadMonthlyZip = async () => {
    const monthInvs = invoices.filter(
      (i) => i.invoiceDate.startsWith(monthFilter) && i.status !== 'Cancelled'
    );
    if (monthInvs.length === 0) {
      notify({ title: `No invoices dated in ${monthFilter}`, tone: 'info' });
      return;
    }
    await downloadMonthlyInvoicesZip(
      monthInvs,
      settings,
      `Aruna_Invoices_${monthFilter}.zip`
    );
    notify({ title: `Downloaded ZIP with ${monthInvs.length} invoice PDFs`, tone: 'success' });
  };

  const handleCancelAndReissue = async (inv: Invoice) => {
    const ok = await confirm({
      title: `Cancel ${inv.invoiceNo} & Reissue?`,
      description: 'Marks this invoice Cancelled, releases its shipments back to Unbilled, and opens a fresh Draft.',
      confirmLabel: 'Cancel & Reissue',
      destructive: true,
    });
    if (!ok) return;
    await mutations.cancelInvoice.mutateAsync({
      id: inv.id,
      reason: 'Cancelled and reissued',
    });
    setWizCustomerId(inv.customerId);
    setWizPeriodStart(inv.periodStart);
    setWizPeriodEnd(inv.periodEnd);
    setWizRcm(inv.rcm);
    setWizardOpen(true);
    notify({ title: `Cancelled ${inv.invoiceNo} and released shipments`, tone: 'info' });
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjTarget) return;
    const amt = Number(adjAmountRupees);
    if (!Number.isFinite(amt) || amt <= 0) {
      notify({ title: 'Enter a valid amount (> 0)', tone: 'error' });
      return;
    }
    const created = await mutations.createAdjustmentNote.mutateAsync({
      parentInvoice: adjTarget.invoice,
      docType: adjTarget.docType,
      amountPaise: toPaise(amt),
      reason: adjReason.trim() || 'Rate/weight adjustment',
    });
    setAdjTarget(null);
    setAdjAmountRupees('');
    setAdjReason('');
    setPreviewId(created.id);
    notify({ title: `Issued ${created.invoiceNo}`, tone: 'success' });
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Invoices, Credit Notes &amp; Reconciliation
          </h2>
          <p className="text-xs text-slate-500">
            Route summaries auto-computed from AWB lines · Atomic sequential numbering on finalise
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
          />
          <button
            type="button"
            onClick={handleDownloadMonthlyZip}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Month ZIP</span>
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={handleBulkGenerateMonth}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Bulk Month</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const firstCust = customers[0];
                  if (firstCust) {
                    setWizCustomerId(firstCust.id);
                    setWizRcm(firstCust.rcmDefault);
                    setWizGstPct(String(firstCust.gstRatePct));
                  }
                  setWizardOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-slate-200 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Generate Invoice</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Status Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        {['', 'Draft', 'Finalised', 'Sent', 'Partially Paid', 'Paid', 'Cancelled'].map((st) => (
          <button
            key={st || 'all'}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              statusFilter === st
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {st || 'All'}
          </button>
        ))}
      </div>

      {/* Invoice Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-3 text-left font-medium">Invoice No</th>
                <th className="py-2.5 px-3 text-left font-medium">Date</th>
                <th className="py-2.5 px-3 text-left font-medium">Customer</th>
                <th className="py-2.5 px-3 text-left font-medium">Period</th>
                <th className="py-2.5 px-3 text-left font-medium">RCM</th>
                <th className="py-2.5 px-3 text-right font-medium">Grand Total</th>
                <th className="py-2.5 px-3 text-right font-medium">Balance Due</th>
                <th className="py-2.5 px-3 text-left font-medium">Status</th>
                <th className="py-2.5 px-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredInvoices.map((inv) => {
                const hasMismatch =
                  inv.reconciliationDiscrepancyPaise !== undefined &&
                  inv.reconciliationDiscrepancyPaise !== 0;

                return (
                  <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono font-semibold whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{inv.invoiceNo}</span>
                        {inv.docType !== 'INVOICE' && (
                          <span className="text-[10px] px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700">
                            {inv.docType === 'CREDIT_NOTE' ? 'CN' : 'DN'}
                          </span>
                        )}
                        {hasMismatch && (
                          <span title="Excel summary differed from annexure lines">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {formatDateIN(inv.invoiceDate)}
                    </td>
                    <td className="py-2.5 px-3 max-w-[220px] truncate font-medium">
                      {inv.customerSnapshot.name}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                      {formatDateIN(inv.periodStart)} – {formatDateIN(inv.periodEnd)}
                    </td>
                    <td className="py-2.5 px-3 font-mono">{inv.rcm ? 'YES' : 'NO'}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      {formatINR(inv.grandTotalPaise)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatINR(inv.balanceDuePaise)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${STATUS_STYLE[inv.status]}`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewId(inv.id)}
                          title="Preview"
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadInvoicePdf(inv, settings)}
                          title="Download PDF"
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => exportInvoiceWorkbookXlsx(inv, settings)}
                          title="Download Excel"
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                        </button>

                        {canEdit && inv.status === 'Draft' && (
                          <button
                            type="button"
                            onClick={() => handleFinaliseExisting(inv)}
                            title="Finalise & Assign Number"
                            className="p-1.5 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400"
                          >
                            <Lock className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {canEdit && inv.status === 'Finalised' && (
                          <button
                            type="button"
                            onClick={() => mutations.markInvoiceSent.mutate(inv.id)}
                            title="Mark Sent"
                            className="p-1.5 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-700 dark:text-blue-400"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {canEdit &&
                          inv.balanceDuePaise > 0 &&
                          inv.status !== 'Draft' &&
                          inv.status !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => navigate(`/payments?customerId=${inv.customerId}`)}
                              title="Record Payment"
                              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                            </button>
                          )}

                        {canEdit &&
                          inv.status !== 'Draft' &&
                          inv.status !== 'Cancelled' &&
                          inv.docType === 'INVOICE' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setAdjTarget({ invoice: inv, docType: 'CREDIT_NOTE' })
                                }
                                title="Issue Credit Note"
                                className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                CN
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelAndReissue(inv)}
                                title="Cancel & Reissue"
                                className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredInvoices.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No invoices found. Click &ldquo;Generate Invoice&rdquo; to create one.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Preview Drawer/Modal */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="font-mono font-semibold text-sm">{previewInvoice.invoiceNo}</span>
                <span className={`text-xs px-2 py-0.5 rounded border ${STATUS_STYLE[previewInvoice.status]}`}>
                  {previewInvoice.status}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadInvoicePdf(previewInvoice, settings)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportInvoiceWorkbookXlsx(previewInvoice, settings)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewId('')}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto flex-1">
              <InvoicePreview invoice={previewInvoice} settings={settings} />
            </div>
          </div>
        </div>
      )}

      {/* Generate Invoice Wizard Modal with Live Side-by-Side Preview */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Generate Monthly Invoice</h3>
                <p className="text-xs text-slate-500">
                  Pulls all Unbilled shipments in period · Live preview matches final PDF
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="p-1.5 rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-4 p-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 space-y-4 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Customer
                  </label>
                  <select
                    value={wizCustomerId}
                    onChange={(e) => {
                      const c = custMap.get(e.target.value);
                      setWizCustomerId(e.target.value);
                      if (c) {
                        setWizRcm(c.rcmDefault);
                        setWizGstPct(String(c.gstRatePct));
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Period Start
                    </label>
                    <input
                      type="date"
                      value={wizPeriodStart}
                      onChange={(e) => setWizPeriodStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Period End
                    </label>
                    <input
                      type="date"
                      value={wizPeriodEnd}
                      onChange={(e) => setWizPeriodEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Invoice Date
                    </label>
                    <input
                      type="date"
                      value={wizInvoiceDate}
                      onChange={(e) => setWizInvoiceDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                      GST Rate (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      disabled={wizRcm}
                      value={wizGstPct}
                      onChange={(e) => setWizGstPct(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono disabled:opacity-50"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    checked={wizRcm}
                    onChange={(e) => setWizRcm(e.target.checked)}
                  />
                  <span>Reverse Charge Mechanism (RCM - YES)</span>
                </label>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1">
                  <p className="font-semibold">
                    Unbilled Shipments Matched: {wizardShipments.length}
                  </p>
                  <p className="text-slate-500">
                    Computed Subtotal:{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {formatINR(wizardPreviewInvoice?.subtotalPaise ?? 0)}
                    </span>
                  </p>
                </div>

                <div className="pt-2 space-y-2">
                  <button
                    type="button"
                    disabled={wizardShipments.length === 0 || mutations.saveDraftInvoice.isPending}
                    onClick={() => handleSaveWizardDraft(false)}
                    className="w-full py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium disabled:opacity-40"
                  >
                    Save as Draft
                  </button>
                  <button
                    type="button"
                    disabled={wizardShipments.length === 0 || mutations.finaliseInvoice.isPending}
                    onClick={() => handleSaveWizardDraft(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium disabled:opacity-40"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Create &amp; Finalise Invoice</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-8 p-5 bg-slate-100 dark:bg-slate-950 overflow-y-auto max-h-[75vh]">
                {wizardPreviewInvoice ? (
                  <InvoicePreview invoice={wizardPreviewInvoice} settings={settings} />
                ) : (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Select a customer to preview invoice.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Credit / Debit Note Modal */}
      {adjTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <h3 className="text-base font-semibold">
              Issue {adjTarget.docType === 'CREDIT_NOTE' ? 'Credit Note' : 'Debit Note'} for{' '}
              {adjTarget.invoice.invoiceNo}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Adjustment Amount (₹)
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={adjAmountRupees}
                onChange={(e) => setAdjAmountRupees(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Reason</label>
              <input
                type="text"
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="e.g. Weight correction on AWB1024"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setAdjTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
              >
                Issue &amp; Finalise
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
