import { AlertTriangle } from 'lucide-react';
import { formatDateIN } from '../lib/dates';
import { formatINR, fromPaise } from '../lib/money';
import type { Invoice, SellerSettings } from '../types/domain';

interface InvoicePreviewProps {
  invoice: Invoice;
  settings: SellerSettings;
}

export function InvoicePreview({ invoice, settings }: InvoicePreviewProps) {
  const docLabel =
    invoice.docType === 'CREDIT_NOTE'
      ? 'CREDIT NOTE'
      : invoice.docType === 'DEBIT_NOTE'
        ? 'DEBIT NOTE'
        : 'INVOICE';

  return (
    <div className="space-y-6">
      {invoice.reconciliationDiscrepancyPaise !== undefined &&
        invoice.reconciliationDiscrepancyPaise !== 0 && (
          <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-2 flex-1">
                <p className="font-semibold text-amber-950 dark:text-amber-200">
                  Workbook Summary Discrepancy Detected &amp; Corrected
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums">
                  <div className="rounded border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 p-2.5">
                    <span className="text-slate-500 block">Old Excel Summary</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {formatINR(invoice.importedOriginalSummaryPaise || 0)}
                    </span>
                  </div>
                  <div className="rounded border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 p-2.5">
                    <span className="text-slate-500 block">Recomputed Annexure Sum</span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatINR(invoice.subtotalPaise)}
                    </span>
                  </div>
                  <div className="rounded border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 p-2.5">
                    <span className="text-slate-500 block">Difference</span>
                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                      {invoice.reconciliationDiscrepancyPaise > 0 ? '+' : ''}
                      {formatINR(invoice.reconciliationDiscrepancyPaise)}
                    </span>
                  </div>
                </div>
                {invoice.importedRouteDiscrepancies && invoice.importedRouteDiscrepancies.length > 0 && (
                  <div className="text-xs text-amber-900 dark:text-amber-300">
                    {invoice.importedRouteDiscrepancies.map((d) => (
                      <div key={d.routeCode}>
                        Route {d.routeCode}: Excel summary showed {formatINR(d.workbookAmountPaise)} vs. Annexure lines {formatINR(d.computedAmountPaise)}.
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

      {/* A4 Sheet Page 1: Summary */}
      <div className="relative overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-900 p-6 sm:p-8 shadow-sm">
        {(invoice.status === 'Draft' || invoice.status === 'Cancelled') && (
          <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center">
            <span className="text-6xl font-bold tracking-widest text-red-600/10 -rotate-25 uppercase">
              {invoice.status}
            </span>
          </div>
        )}

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-4">
            {settings.logoDataUrl && (
              <img
                src={settings.logoDataUrl}
                alt={settings.companyName}
                className="h-12 w-auto object-contain"
                referrerPolicy="no-referrer"
              />
            )}
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                {settings.companyName}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">{settings.address}</p>
              <p className="text-xs text-slate-600 font-mono mt-0.5">
                GSTIN: {settings.gstin || '-'} · PAN: {settings.pan || '-'} · State Code: {settings.stateCode}
              </p>
            </div>
          </div>
          <div className="sm:text-right">
            <p className="text-base font-bold tracking-wide text-slate-900">{docLabel}</p>
            <p className="text-xs text-slate-500 mt-0.5">Original for Recipient</p>
          </div>
        </div>

        {/* Buyer & Invoice Meta */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 py-4 border-b border-slate-200 text-xs">
          <div>
            <p className="font-semibold text-slate-500 mb-1">Billing Address</p>
            <p className="text-sm font-bold text-slate-900">{invoice.customerSnapshot.name}</p>
            <p className="text-slate-700 mt-1 whitespace-pre-line">
              {invoice.customerSnapshot.billingAddress}
            </p>
            <div className="mt-2 space-y-0.5 font-mono text-slate-700">
              <p>PAN: {invoice.customerSnapshot.pan || '-'}</p>
              <p>
                GSTIN: {invoice.customerSnapshot.gstin || '-'} · State Code:{' '}
                {invoice.customerSnapshot.stateCode || '-'}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Invoice No</span>
              <span className="font-mono font-semibold">{invoice.invoiceNo}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Invoice Date</span>
              <span className="font-mono font-medium">{formatDateIN(invoice.invoiceDate)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Due Date</span>
              <span className="font-mono font-medium">{formatDateIN(invoice.dueDate)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Billing Period</span>
              <span className="font-mono font-medium">
                {formatDateIN(invoice.periodStart)} to {formatDateIN(invoice.periodEnd)}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">RCM</span>
              <span className="font-mono font-semibold">{invoice.rcm ? 'YES' : 'NO'}</span>
            </div>
            {invoice.parentInvoiceNo && (
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Ref. Invoice</span>
                <span className="font-mono font-medium">{invoice.parentInvoiceNo}</span>
              </div>
            )}
          </div>
        </div>

        {/* Route Summary Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white">
                <th className="text-left py-2 px-3 font-semibold">Date Range</th>
                <th className="text-left py-2 px-3 font-semibold">Destination / Route</th>
                <th className="text-right py-2 px-3 font-semibold">Shipments</th>
                <th className="text-right py-2 px-3 font-semibold">Weight (kg)</th>
                <th className="text-right py-2 px-3 font-semibold">Chargeable Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.routeSummaries.map((r) => (
                <tr key={r.routeCode} className="border-b border-slate-200">
                  <td className="py-2 px-3 font-mono">
                    {formatDateIN(r.dateRangeStart)} to {formatDateIN(r.dateRangeEnd)}
                  </td>
                  <td className="py-2 px-3 font-medium">{r.routeCode}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{r.shipmentCount}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {r.totalWeightKg.toFixed(2)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">
                    {formatINR(r.amountPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Block */}
        <div className="mt-4 flex justify-end">
          <div className="w-full sm:w-80 border border-slate-200 text-xs">
            <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
              <span className="font-medium text-slate-600">Total Invoice Amount</span>
              <span className="font-mono font-semibold tabular-nums">
                {formatINR(invoice.subtotalPaise, { showDecimals: true })}
              </span>
            </div>
            <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
              <span className="text-slate-600">
                CGST {!invoice.rcm && invoice.cgstPaise > 0 ? `(${invoice.gstRatePct / 2}%)` : ''}
              </span>
              <span className="font-mono tabular-nums">
                {invoice.rcm || invoice.cgstPaise === 0
                  ? '—'
                  : formatINR(invoice.cgstPaise, { showDecimals: true })}
              </span>
            </div>
            <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
              <span className="text-slate-600">
                SGST {!invoice.rcm && invoice.sgstPaise > 0 ? `(${invoice.gstRatePct / 2}%)` : ''}
              </span>
              <span className="font-mono tabular-nums">
                {invoice.rcm || invoice.sgstPaise === 0
                  ? '—'
                  : formatINR(invoice.sgstPaise, { showDecimals: true })}
              </span>
            </div>
            <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
              <span className="text-slate-600">
                IGST {!invoice.rcm && invoice.igstPaise > 0 ? `(${invoice.gstRatePct}%)` : ''}
              </span>
              <span className="font-mono tabular-nums">
                {invoice.rcm || invoice.igstPaise === 0
                  ? '—'
                  : formatINR(invoice.igstPaise, { showDecimals: true })}
              </span>
            </div>
            {invoice.roundOffPaise !== 0 && (
              <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                <span className="text-slate-600">Round Off</span>
                <span className="font-mono tabular-nums">
                  {invoice.roundOffPaise > 0 ? '+' : ''}
                  {formatINR(invoice.roundOffPaise, { showDecimals: true })}
                </span>
              </div>
            )}
            <div className="flex justify-between px-3 py-2 bg-slate-900 text-white font-semibold">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums">{formatINR(invoice.grandTotalPaise)}</span>
            </div>
          </div>
        </div>

        {/* RCM & Words */}
        <div className="mt-4 space-y-1.5 text-xs">
          {invoice.rcm && (
            <p className="italic text-slate-600">
              Declaration: GST payable under reverse charge by recipient.
            </p>
          )}
          <p>
            <span className="font-semibold">Amount in Words:</span>{' '}
            <span>{invoice.amountInWords}</span>
          </p>
        </div>

        {/* Bank & Signatures */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="border border-slate-300 p-3 space-y-1">
            <p className="font-bold text-slate-800">Bank Details</p>
            <p>Bank Name: {settings.bankName}</p>
            <p className="font-mono">Account No: {settings.accountNo}</p>
            <p>Branch: {settings.branch}</p>
            <p className="font-mono">IFSC Code: {settings.ifscCode}</p>
          </div>
          <div className="border border-slate-300 p-3 flex flex-col justify-between items-center text-center min-h-24">
            <p className="font-bold text-slate-800">For {settings.companyName}</p>
            {settings.signatureDataUrl && (
              <img
                src={settings.signatureDataUrl}
                alt="Authorised Signature"
                className="h-10 object-contain my-1"
                referrerPolicy="no-referrer"
              />
            )}
            <p className="text-slate-600 pt-2">Receiver Signature / Authorised Signatory</p>
          </div>
        </div>

        <p className="mt-4 text-xs italic text-slate-600">{settings.footerNote}</p>
      </div>

      {/* Page 2+: Annexure */}
      {invoice.lines.length > 0 && (
        <div className="rounded-lg border border-slate-300 bg-white text-slate-900 p-6 sm:p-8 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ANNEXURE · {invoice.invoiceNo}
              </h3>
              <p className="text-xs text-slate-500">
                {invoice.customerSnapshot.name} · {invoice.lines.length} shipments
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">Page 2</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white">
                  <th className="text-left py-2 px-2.5 font-semibold">Date</th>
                  <th className="text-left py-2 px-2.5 font-semibold">AWB No</th>
                  <th className="text-left py-2 px-2.5 font-semibold">Destination</th>
                  <th className="text-right py-2 px-2.5 font-semibold">No. of Pieces</th>
                  <th className="text-right py-2 px-2.5 font-semibold">Weight (kg)</th>
                  <th className="text-right py-2 px-2.5 font-semibold">Rate (₹/kg)</th>
                  <th className="text-right py-2 px-2.5 font-semibold">Chargeable Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.lines.map((l) => (
                  <tr key={l.shipmentId || l.awbNo} className="border-b border-slate-100">
                    <td className="py-1.5 px-2.5 font-mono">{formatDateIN(l.date)}</td>
                    <td className="py-1.5 px-2.5 font-mono font-medium">{l.awbNo}</td>
                    <td className="py-1.5 px-2.5">{l.routeCode}</td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{l.pieces}</td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                      {l.weightKg.toFixed(2)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                      {fromPaise(l.ratePerKgPaise).toFixed(2)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono font-medium tabular-nums">
                      {formatINR(l.chargeableAmountPaise)}
                      {l.minChargeApplied && (
                        <span className="ml-1.5 text-[10px] font-sans font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1 py-0.5 rounded">
                          Min charge applied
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
    </div>
  );
}
