import { FileSpreadsheet, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function LoginScreen() {
  const { signIn, authError } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 flex items-center justify-center font-bold text-lg">
            AE
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Aruna Billing
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aruna Enterprises · Chennai
            </p>
          </div>
        </div>

        <p className="mt-6 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Freight and courier invoicing, AWB shipment register, GST/RCM compliance, and customer receivables ledger.
        </p>

        <div className="mt-6 space-y-2.5 text-xs text-slate-600 dark:text-slate-400 border-y border-slate-100 dark:border-slate-800 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 text-slate-500 shrink-0" />
            <span>Excel workbook import with automated route reconciliation</span>
          </div>
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
            <span>GSTIN checksum validation, RCM &amp; CGST/SGST/IGST rules</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-slate-500 shrink-0" />
            <span>Role-based access (Admin, Accountant, Viewer) with audit log</span>
          </div>
        </div>

        {authError && (
          <div className="mt-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
            {authError}
          </div>
        )}

        <button
          type="button"
          onClick={signIn}
          className="mt-6 w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors cursor-pointer"
        >
          <span>Sign in with Google</span>
        </button>
      </div>
    </div>
  );
}
