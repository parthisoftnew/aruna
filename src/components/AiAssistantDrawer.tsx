import { Send, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { auth } from '../lib/firebase';
import { fromPaise } from '../lib/money';
import type { Customer, Invoice, Payment } from '../types/domain';

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
}

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
}

const SAMPLE_PROMPTS = [
  'How much is Criticalog yet to pay?',
  'Show November revenue by route',
  'Explain why invoice AE-59 total differs from its lines',
];

export function AiAssistantDrawer({
  open,
  onClose,
  customers,
  invoices,
  payments,
}: AiAssistantDrawerProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);

  const billingContext = useMemo(() => {
    const custMap = new Map(customers.map((c) => [c.id, c.name]));
    return {
      customers: customers.map((c) => ({
        name: c.name,
        gstin: c.gstin || 'BLANK',
        pan: c.pan || 'BLANK',
        stateCode: c.stateCode,
      })),
      invoices: invoices.map((inv) => ({
        invoiceNo: inv.invoiceNo,
        customer: inv.customerSnapshot.name || custMap.get(inv.customerId),
        date: inv.invoiceDate,
        period: `${inv.periodStart} to ${inv.periodEnd}`,
        status: inv.status,
        grandTotalRupees: fromPaise(inv.grandTotalPaise),
        paidRupees: fromPaise(inv.paidAmountPaise),
        balanceDueRupees: fromPaise(inv.balanceDuePaise),
        routes: inv.routeSummaries.map((r) => ({
          route: r.routeCode,
          shipments: r.shipmentCount,
          amountRupees: fromPaise(r.amountPaise),
        })),
        importedOriginalSummaryRupees:
          inv.importedOriginalSummaryPaise !== undefined
            ? fromPaise(inv.importedOriginalSummaryPaise)
            : null,
        discrepancyRupees:
          inv.reconciliationDiscrepancyPaise !== undefined
            ? fromPaise(inv.reconciliationDiscrepancyPaise)
            : null,
        routeDiscrepancies: inv.importedRouteDiscrepancies?.map((d) => ({
          route: d.routeCode,
          excelSummaryRupees: fromPaise(d.workbookAmountPaise),
          annexureSumRupees: fromPaise(d.computedAmountPaise),
        })),
      })),
      paymentsCount: payments.length,
    };
  }, [customers, invoices, payments]);

  if (!open) return null;

  const ask = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/ai/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || ''}`,
        },
        body: JSON.stringify({ question: q, billingContext }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: data.error || 'Unable to process query.' },
        ]);
      } else {
        setMessages((prev) => [...prev, { role: 'assistant', text: data.answer }]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Network error reaching assistant.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    ask(input);
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Billing Analyst Assistant
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Query receivables, route revenue, and discrepancies
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Close assistant"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Try asking:
            </p>
            {SAMPLE_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => ask(p)}
                className="block w-full text-left text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
              >
                {p}
              </button>
            ))}
          </div>
        )}

        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`rounded-lg p-3 text-sm whitespace-pre-wrap ${
              m.role === 'user'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 ml-8'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 mr-6'
            }`}
          >
            {m.text}
          </div>
        ))}

        {loading && (
          <div className="text-xs text-slate-500 dark:text-slate-400 px-1">
            Analysing billing ledger...
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about receivables, routes, or invoices..."
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-400"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="p-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40"
          aria-label="Send query"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
