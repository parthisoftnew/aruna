import { Copy, FileDown, Mail, Plus } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useBillingMutations } from '../hooks/useBillingData';
import { formatDateIN } from '../lib/dates';
import { formatINR, fromPaise, toPaise } from '../lib/money';
import { downloadCustomerStatementPdf } from '../lib/pdfGenerator';
import type {
  Customer,
  Invoice,
  Payment,
  PaymentAllocation,
  PaymentMode,
  SellerSettings,
} from '../types/domain';

interface PaymentsPageProps {
  payments: Payment[];
  invoices: Invoice[];
  customers: Customer[];
  settings: SellerSettings;
}

export function PaymentsPage({
  payments,
  invoices,
  customers,
  settings,
}: PaymentsPageProps) {
  const { canEdit } = useAuth();
  const { notify } = useToast();
  const mutations = useBillingMutations();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'receipts' | 'ageing' | 'ledger'>('receipts');
  const [customerId, setCustomerId] = useState(
    () => searchParams.get('customerId') || customers[0]?.id || ''
  );

  // Payment entry form
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payAmount, setPayAmount] = useState('');
  const [payTds, setPayTds] = useState('0');
  const [payMode, setPayMode] = useState<PaymentMode>('NEFT');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [allocInputs, setAllocInputs] = useState<Record<string, string>>({});

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const todayIso = new Date().toISOString().slice(0, 10);

  const openCustomerInvoices = useMemo(() => {
    return invoices.filter(
      (i) =>
        i.customerId === customerId &&
        i.balanceDuePaise > 0 &&
        i.status !== 'Draft' &&
        i.status !== 'Cancelled'
    );
  }, [invoices, customerId]);

  const totalSettledPaise = toPaise((Number(payAmount) || 0) + (Number(payTds) || 0));
  const totalAllocatedPaise = useMemo(() => {
    return openCustomerInvoices.reduce((acc, inv) => {
      return acc + toPaise(Number(allocInputs[inv.id]) || 0);
    }, 0);
  }, [openCustomerInvoices, allocInputs]);

  const handleAutoAllocate = () => {
    let remaining = totalSettledPaise;
    const next: Record<string, string> = {};
    const sorted = [...openCustomerInvoices].sort((a, b) =>
      a.invoiceDate.localeCompare(b.invoiceDate)
    );
    for (const inv of sorted) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, inv.balanceDuePaise);
      next[inv.id] = String(fromPaise(take));
      remaining -= take;
    }
    setAllocInputs(next);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) return;
    const amountPaise = toPaise(Number(payAmount) || 0);
    const tdsDeductedPaise = toPaise(Number(payTds) || 0);
    if (amountPaise <= 0 && tdsDeductedPaise <= 0) {
      notify({ title: 'Enter payment or TDS amount', tone: 'error' });
      return;
    }
    if (totalAllocatedPaise > totalSettledPaise) {
      notify({
        title: 'Allocated amount exceeds total settled (Amount + TDS)',
        tone: 'error',
      });
      return;
    }

    const allocations: PaymentAllocation[] = [];
    for (const inv of openCustomerInvoices) {
      const allocPaise = toPaise(Number(allocInputs[inv.id]) || 0);
      if (allocPaise > 0) {
        allocations.push({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          amountPaise: Math.min(allocPaise, inv.balanceDuePaise),
        });
      }
    }

    const allocatedSum = allocations.reduce((a, b) => a + b.amountPaise, 0);
    await mutations.recordPayment.mutateAsync({
      customerId,
      date: payDate,
      amountPaise,
      tdsDeductedPaise,
      totalSettledPaise,
      mode: payMode,
      referenceNo: payRef.trim(),
      allocations,
      unallocatedPaise: Math.max(0, totalSettledPaise - allocatedSum),
      notes: payNotes.trim(),
    });

    setPayAmount('');
    setPayTds('0');
    setPayRef('');
    setPayNotes('');
    setAllocInputs({});
    notify({ title: 'Payment recorded & allocated', tone: 'success' });
  };

  // Ageing buckets by customer
  const ageingRows = useMemo(() => {
    const todayMs = new Date(todayIso + 'T00:00:00Z').getTime();
    const map = new Map<
      string,
      {
        customer: Customer;
        b0_30: number;
        b31_60: number;
        b61_90: number;
        b90plus: number;
        overdueCount: number;
        total: number;
      }
    >();

    for (const inv of invoices) {
      if (inv.balanceDuePaise <= 0 || inv.status === 'Draft' || inv.status === 'Cancelled') {
        continue;
      }
      const cust = custMap.get(inv.customerId);
      if (!cust) continue;
      const dueMs = new Date((inv.dueDate || inv.invoiceDate) + 'T00:00:00Z').getTime();
      const daysOverdue = Math.max(0, Math.floor((todayMs - dueMs) / 86400000));
      const row = map.get(cust.id) || {
        customer: cust,
        b0_30: 0,
        b31_60: 0,
        b61_90: 0,
        b90plus: 0,
        overdueCount: 0,
        total: 0,
      };
      if (daysOverdue > 0) row.overdueCount += 1;
      if (daysOverdue <= 30) row.b0_30 += inv.balanceDuePaise;
      else if (daysOverdue <= 60) row.b31_60 += inv.balanceDuePaise;
      else if (daysOverdue <= 90) row.b61_90 += inv.balanceDuePaise;
      else row.b90plus += inv.balanceDuePaise;
      row.total += inv.balanceDuePaise;
      map.set(cust.id, row);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [invoices, custMap, todayIso]);

  const buildReminderText = (cust: Customer, totalDuePaise: number) => {
    const openInvs = invoices
      .filter(
        (i) =>
          i.customerId === cust.id &&
          i.balanceDuePaise > 0 &&
          i.status !== 'Draft' &&
          i.status !== 'Cancelled'
      )
      .map((i) => `- ${i.invoiceNo} (Due ${formatDateIN(i.dueDate)}): ${formatINR(i.balanceDuePaise)}`)
      .join('\n');

    return `Dear ${cust.contactName || cust.name},\n\nThis is a polite payment reminder from ${settings.companyName} regarding outstanding freight invoices totaling ${formatINR(totalDuePaise)}:\n${openInvs}\n\nKindly remit via NEFT/RTGS to:\nBank: ${settings.bankName}, A/C: ${settings.accountNo}, IFSC: ${settings.ifscCode} (${settings.branch}).\n\nThank you,\n${settings.companyName}`;
  };

  const copyReminder = async (cust: Customer, totalDuePaise: number) => {
    const msg = buildReminderText(cust, totalDuePaise);
    await navigator.clipboard.writeText(msg);
    notify({ title: 'Payment reminder copied to clipboard', tone: 'success' });
  };

  const selectedCustomer = custMap.get(customerId);
  const ledgerEntries = useMemo(() => {
    if (!selectedCustomer) return [];
    const items: Array<{
      date: string;
      ref: string;
      particulars: string;
      debit: number;
      credit: number;
    }> = [];
    for (const inv of invoices) {
      if (inv.customerId !== selectedCustomer.id || inv.status === 'Draft' || inv.status === 'Cancelled')
        continue;
      items.push({
        date: inv.invoiceDate,
        ref: inv.invoiceNo,
        particulars: `Invoice (${inv.periodStart} to ${inv.periodEnd})`,
        debit: inv.docType === 'CREDIT_NOTE' ? 0 : inv.grandTotalPaise,
        credit: inv.docType === 'CREDIT_NOTE' ? inv.grandTotalPaise : 0,
      });
    }
    for (const p of payments) {
      if (p.customerId !== selectedCustomer.id) continue;
      items.push({
        date: p.date,
        ref: p.referenceNo || p.mode,
        particulars: `Receipt (${p.mode})${p.tdsDeductedPaise > 0 ? ` incl. TDS ${formatINR(p.tdsDeductedPaise)}` : ''}`,
        debit: 0,
        credit: p.totalSettledPaise,
      });
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    return items.map((e) => {
      running += e.debit - e.credit;
      return { ...e, balance: running };
    });
  }, [selectedCustomer, invoices, payments]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Payments &amp; Receivables
          </h2>
          <p className="text-xs text-slate-500">
            Allocate NEFT/RTGS receipts with TDS, track ageing buckets, and generate customer statements
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          {(
            [
              ['receipts', 'Receipts & Allocation'],
              ['ageing', 'Ageing & Reminders'],
              ['ledger', 'Customer Ledger'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                tab === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'receipts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {canEdit && (
            <form
              onSubmit={handleSubmitPayment}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs"
            >
              <h3 className="text-sm font-semibold">Record Payment Receipt</h3>

              <div>
                <label className="block font-medium text-slate-500 mb-1">Customer</label>
                <select
                  value={customerId}
                  onChange={(e) => {
                    setCustomerId(e.target.value);
                    setAllocInputs({});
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
                  <label className="block font-medium text-slate-500 mb-1">Receipt Date</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-500 mb-1">Mode</label>
                  <select
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                  >
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="UPI">UPI</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Cash">Cash</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-500 mb-1">Amount Received (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-500 mb-1">TDS Deducted (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={payTds}
                    onChange={(e) => setPayTds(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-500 mb-1">UTR / Reference No</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. SBINR520261205..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                />
              </div>

              {openCustomerInvoices.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Allocate to Open Invoices</span>
                    <button
                      type="button"
                      onClick={handleAutoAllocate}
                      className="text-slate-700 dark:text-slate-300 underline"
                    >
                      Auto-fill FIFO
                    </button>
                  </div>
                  {openCustomerInvoices.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-medium">{inv.invoiceNo}</span>
                        <span className="text-slate-500 ml-2">
                          Due {formatINR(inv.balanceDuePaise)}
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0"
                        value={allocInputs[inv.id] || ''}
                        onChange={(e) =>
                          setAllocInputs((prev) => ({ ...prev, [inv.id]: e.target.value }))
                        }
                        className="w-28 text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                      />
                    </div>
                  ))}
                  <p className="text-slate-500">
                    Unallocated advance credit:{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {formatINR(Math.max(0, totalSettledPaise - totalAllocatedPaise))}
                    </span>
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={mutations.recordPayment.isPending}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
              >
                <Plus className="w-4 h-4" />
                <span>Save Payment</span>
              </button>
            </form>
          )}

          <div
            className={`${canEdit ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden`}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Recent Payment Receipts</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 px-3 text-left font-medium">Date</th>
                    <th className="py-2.5 px-3 text-left font-medium">Customer</th>
                    <th className="py-2.5 px-3 text-left font-medium">Mode / Ref</th>
                    <th className="py-2.5 px-3 text-right font-medium">Bank Recd</th>
                    <th className="py-2.5 px-3 text-right font-medium">TDS</th>
                    <th className="py-2.5 px-3 text-right font-medium">Total Settled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        {formatDateIN(p.date)}
                      </td>
                      <td className="py-2.5 px-3 font-medium">
                        {custMap.get(p.customerId)?.name || p.customerId}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-500">
                        {p.mode} · {p.referenceNo || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatINR(p.amountPaise)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatINR(p.tdsDeductedPaise)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                        {formatINR(p.totalSettledPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'ageing' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-4 text-left font-medium">Customer</th>
                  <th className="py-2.5 px-3 text-right font-medium">0–30 Days</th>
                  <th className="py-2.5 px-3 text-right font-medium">31–60 Days</th>
                  <th className="py-2.5 px-3 text-right font-medium">61–90 Days</th>
                  <th className="py-2.5 px-3 text-right font-medium">90+ Days</th>
                  <th className="py-2.5 px-3 text-right font-medium">Total Due</th>
                  <th className="py-2.5 px-4 text-right font-medium">Reminder</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ageingRows.map((r) => (
                  <tr key={r.customer.id}>
                    <td className="py-3 px-4">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {r.customer.name}
                      </span>
                      {r.overdueCount > 0 && (
                        <span className="ml-2 text-[11px] font-medium text-red-600">
                          {r.overdueCount} overdue
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(r.b0_30)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatINR(r.b31_60)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-600">
                      {formatINR(r.b61_90)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-red-600">
                      {formatINR(r.b90plus)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">
                      {formatINR(r.total)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyReminder(r.customer, r.total)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </button>
                        {r.customer.contactEmail && (
                          <a
                            href={`mailto:${r.customer.contactEmail}?subject=${encodeURIComponent(
                              `Payment Reminder — ${settings.companyName}`
                            )}&body=${encodeURIComponent(buildReminderText(r.customer, r.total))}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Mail className="w-3 h-3" />
                            <span>Email</span>
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {ageingRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      All finalised invoices are settled.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            {selectedCustomer && (
              <button
                type="button"
                onClick={() =>
                  downloadCustomerStatementPdf({
                    customer: selectedCustomer,
                    invoices: invoices.filter((i) => i.customerId === selectedCustomer.id),
                    payments: payments.filter((p) => p.customerId === selectedCustomer.id),
                    settings,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Download Statement PDF</span>
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-3 text-left font-medium">Date</th>
                  <th className="py-2.5 px-3 text-left font-medium">Reference</th>
                  <th className="py-2.5 px-3 text-left font-medium">Particulars</th>
                  <th className="py-2.5 px-3 text-right font-medium">Debit</th>
                  <th className="py-2.5 px-3 text-right font-medium">Credit</th>
                  <th className="py-2.5 px-3 text-right font-medium">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ledgerEntries.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-3 font-mono">{formatDateIN(row.date)}</td>
                    <td className="py-2.5 px-3 font-mono font-medium">{row.ref}</td>
                    <td className="py-2.5 px-3">{row.particulars}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {row.debit > 0 ? formatINR(row.debit) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {row.credit > 0 ? formatINR(row.credit) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      {formatINR(row.balance)}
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
