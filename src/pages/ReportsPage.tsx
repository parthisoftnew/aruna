import { FileDown, FileSpreadsheet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDateIN } from '../lib/dates';
import { formatINR, fromPaise } from '../lib/money';
import { exportReportTablePdf, exportReportTableXlsx } from '../lib/pdfGenerator';
import type { Customer, Invoice, Shipment } from '../types/domain';

interface ReportsPageProps {
  customers: Customer[];
  invoices: Invoice[];
  shipments: Shipment[];
}

type ReportKey =
  | 'sales_register'
  | 'route_revenue'
  | 'gst_rcm'
  | 'outstanding'
  | 'unbilled'
  | 'awb_search';

export function ReportsPage({ customers, invoices, shipments }: ReportsPageProps) {
  const [activeReport, setActiveReport] = useState<ReportKey>('sales_register');
  const [monthFilter, setMonthFilter] = useState('2026-11');
  const [awbQuery, setAwbQuery] = useState('');

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const invMap = useMemo(() => new Map(invoices.map((i) => [i.id, i])), [invoices]);

  const finalisedInvoices = useMemo(
    () => invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled'),
    [invoices]
  );

  const reportData = useMemo(() => {
    if (activeReport === 'sales_register') {
      const byCust = new Map<string, { name: string; count: number; taxable: number; tax: number; total: number }>();
      for (const inv of finalisedInvoices) {
        const prev = byCust.get(inv.customerId) || {
          name: inv.customerSnapshot.name,
          count: 0,
          taxable: 0,
          tax: 0,
          total: 0,
        };
        prev.count += 1;
        prev.taxable += inv.subtotalPaise;
        prev.tax += inv.cgstPaise + inv.sgstPaise + inv.igstPaise;
        prev.total += inv.grandTotalPaise;
        byCust.set(inv.customerId, prev);
      }
      return {
        title: 'Customer-Wise Sales Register',
        headers: ['Customer', 'Invoices', 'Taxable Value (₹)', 'GST (₹)', 'Grand Total (₹)'],
        rows: Array.from(byCust.values()).map((r) => [
          r.name,
          r.count,
          fromPaise(r.taxable),
          fromPaise(r.tax),
          fromPaise(r.total),
        ]),
      };
    }

    if (activeReport === 'route_revenue') {
      const byRoute = new Map<string, { count: number; weight: number; amount: number }>();
      for (const inv of finalisedInvoices) {
        for (const r of inv.routeSummaries) {
          const prev = byRoute.get(r.routeCode) || { count: 0, weight: 0, amount: 0 };
          prev.count += r.shipmentCount;
          prev.weight += r.totalWeightKg;
          prev.amount += r.amountPaise;
          byRoute.set(r.routeCode, prev);
        }
      }
      return {
        title: 'Route-Wise Revenue Report',
        headers: ['Route', 'Shipments', 'Total Weight (kg)', 'Revenue (₹)'],
        rows: Array.from(byRoute.entries())
          .sort((a, b) => b[1].amount - a[1].amount)
          .map(([route, r]) => [route, r.count, Number(r.weight.toFixed(2)), fromPaise(r.amount)]),
      };
    }

    if (activeReport === 'gst_rcm') {
      const monthInvs = finalisedInvoices.filter((i) => i.invoiceDate.startsWith(monthFilter));
      return {
        title: `Monthly GST / RCM Register (${monthFilter})`,
        headers: [
          'Invoice No',
          'Date',
          'Customer',
          'GSTIN',
          'State',
          'RCM',
          'Taxable (₹)',
          'CGST (₹)',
          'SGST (₹)',
          'IGST (₹)',
          'Total (₹)',
        ],
        rows: monthInvs.map((i) => [
          i.invoiceNo,
          formatDateIN(i.invoiceDate),
          i.customerSnapshot.name,
          i.customerSnapshot.gstin || 'UNREGISTERED',
          i.customerSnapshot.stateCode || '-',
          i.rcm ? 'YES' : 'NO',
          fromPaise(i.subtotalPaise),
          fromPaise(i.cgstPaise),
          fromPaise(i.sgstPaise),
          fromPaise(i.igstPaise),
          fromPaise(i.grandTotalPaise),
        ]),
      };
    }

    if (activeReport === 'outstanding') {
      return {
        title: 'Outstanding Invoices Report',
        headers: ['Invoice No', 'Date', 'Due Date', 'Customer', 'Total (₹)', 'Paid (₹)', 'Balance Due (₹)'],
        rows: finalisedInvoices
          .filter((i) => i.balanceDuePaise > 0)
          .map((i) => [
            i.invoiceNo,
            formatDateIN(i.invoiceDate),
            formatDateIN(i.dueDate),
            i.customerSnapshot.name,
            fromPaise(i.grandTotalPaise),
            fromPaise(i.paidAmountPaise),
            fromPaise(i.balanceDuePaise),
          ]),
      };
    }

    if (activeReport === 'unbilled') {
      const unbilled = shipments.filter((s) => s.status === 'Unbilled');
      return {
        title: 'Unbilled Shipments Report',
        headers: ['Date', 'AWB No', 'Customer', 'Route', 'Pieces', 'Weight (kg)', 'Amount (₹)'],
        rows: unbilled.map((s) => [
          formatDateIN(s.date),
          s.awbNo,
          custMap.get(s.customerId)?.name || s.customerId,
          s.routeCode,
          s.pieces,
          s.weightKg,
          fromPaise(s.chargeableAmountPaise),
        ]),
      };
    }

    // AWB Search
    const q = awbQuery.trim().toLowerCase();
    const matched = q
      ? shipments.filter((s) => s.awbNo.toLowerCase().includes(q))
      : shipments.slice(0, 50);

    return {
      title: 'AWB Lookup & Traceability',
      headers: ['AWB No', 'Date', 'Customer', 'Route', 'Weight (kg)', 'Amount (₹)', 'Status', 'Invoice No'],
      rows: matched.map((s) => [
        s.awbNo,
        formatDateIN(s.date),
        custMap.get(s.customerId)?.name || s.customerId,
        s.routeCode,
        s.weightKg,
        fromPaise(s.chargeableAmountPaise),
        s.status,
        s.invoiceId ? invMap.get(s.invoiceId)?.invoiceNo || s.invoiceId : '—',
      ]),
    };
  }, [activeReport, finalisedInvoices, shipments, monthFilter, awbQuery, custMap, invMap]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Financial &amp; Compliance Reports
          </h2>
          <p className="text-xs text-slate-500">
            Export monthly GST/RCM registers, route analytics, and receivables schedules to Excel or PDF
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportReportTableXlsx(
                reportData.title,
                reportData.headers,
                reportData.rows,
                `${activeReport}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportReportTablePdf(
                reportData.title,
                reportData.headers,
                reportData.rows,
                `${activeReport}.pdf`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(
            [
              ['sales_register', 'Sales Register'],
              ['route_revenue', 'Route Revenue'],
              ['gst_rcm', 'GST / RCM Register'],
              ['outstanding', 'Outstanding'],
              ['unbilled', 'Unbilled AWBs'],
              ['awb_search', 'AWB Search'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveReport(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                activeReport === key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {activeReport === 'gst_rcm' && (
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono"
          />
        )}

        {activeReport === 'awb_search' && (
          <input
            type="text"
            value={awbQuery}
            onChange={(e) => setAwbQuery(e.target.value)}
            placeholder="Enter AWB number..."
            className="w-60 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono"
          />
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{reportData.title}</h3>
          <span className="text-xs text-slate-500">{reportData.rows.length} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                {reportData.headers.map((h) => (
                  <th key={h} className="py-2.5 px-3 text-left font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {reportData.rows.map((row, idx) => (
                <tr key={idx}>
                  {row.map((cell, cIdx) => {
                    const isCurrency = reportData.headers[cIdx]?.includes('(₹)');
                    return (
                      <td
                        key={cIdx}
                        className={`py-2.5 px-3 whitespace-nowrap ${
                          typeof cell === 'number' ? 'font-mono tabular-nums' : ''
                        }`}
                      >
                        {isCurrency && typeof cell === 'number'
                          ? formatINR(Math.round(cell * 100))
                          : String(cell)}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {reportData.rows.length === 0 && (
                <tr>
                  <td colSpan={reportData.headers.length} className="py-10 text-center text-slate-500">
                    No records match this report criteria.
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
