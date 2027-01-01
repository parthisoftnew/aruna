import { Database, Download, Plus, Trash2, Upload } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAuditLogs, useBillingMutations, useUsersList } from '../hooks/useBillingData';
import { fromPaise, toPaise } from '../lib/money';
import { INDIAN_STATE_CODES } from '../lib/validation';
import { billingRepo, type BillingBackupPayload } from '../services/repositories';
import type { RouteItem, SellerSettings, UserRole } from '../types/domain';

interface SettingsPageProps {
  settings: SellerSettings;
  routes: RouteItem[];
}

export function SettingsPage({ settings, routes }: SettingsPageProps) {
  const { isAdmin, canEdit } = useAuth();
  const { notify, confirm } = useToast();
  const mutations = useBillingMutations();
  const usersQuery = useUsersList();
  const auditQuery = useAuditLogs();

  const [tab, setTab] = useState<'seller' | 'billing' | 'routes' | 'team' | 'backup'>('seller');
  const [form, setForm] = useState<SellerSettings>(settings);

  // Route entry
  const [newRouteCode, setNewRouteCode] = useState('');
  const [newRouteOrigin, setNewRouteOrigin] = useState('');
  const [newRouteDest, setNewRouteDest] = useState('');

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoDataUrl' | 'signatureDataUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 300 * 1024) {
      notify({ title: 'Image must be under 300 KB', tone: 'error' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, [field]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await mutations.saveSettings.mutateAsync(form);
      notify({ title: 'Settings saved', tone: 'success' });
    } catch (err) {
      notify({
        title: 'Save failed',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const handleAddRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newRouteCode.trim().toUpperCase();
    if (!code || !newRouteOrigin.trim() || !newRouteDest.trim()) {
      notify({ title: 'Enter route code, origin, and destination', tone: 'error' });
      return;
    }
    const item: RouteItem = {
      id: `route-${code.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
      code,
      origin: newRouteOrigin.trim(),
      destination: newRouteDest.trim(),
      active: true,
    };
    await mutations.saveRoute.mutateAsync(item);
    setNewRouteCode('');
    setNewRouteOrigin('');
    setNewRouteDest('');
    notify({ title: `Route ${code} saved`, tone: 'success' });
  };

  const handleExportBackup = async () => {
    const payload = await billingRepo.exportBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aruna-billing-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify({ title: 'Backup JSON exported', tone: 'success' });
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BillingBackupPayload;
      if (!parsed.version || !Array.isArray(parsed.customers)) {
        notify({ title: 'Invalid backup JSON file', tone: 'error' });
        return;
      }
      const ok = await confirm({
        title: 'Restore Database Backup?',
        description: `Restores ${parsed.customers.length} customers, ${parsed.shipments?.length || 0} shipments, and ${parsed.invoices?.length || 0} invoices.`,
        confirmLabel: 'Restore Now',
        destructive: true,
      });
      if (!ok) return;
      await mutations.restoreBackup.mutateAsync(parsed);
      notify({ title: 'Backup restored successfully', tone: 'success' });
    } catch (err) {
      notify({
        title: 'Restore failed',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Settings &amp; Administration
        </h2>
        <p className="text-xs text-slate-500">
          Configure seller details, bank account, numbering sequence, GST/RCM defaults, routes, team roles, and backups
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        {(
          [
            ['seller', 'Seller & Bank'],
            ['billing', 'Pricing, GST & Numbering'],
            ['routes', 'Routes Master'],
            ['team', 'Team & Audit Log'],
            ['backup', 'Backup & Sample Data'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === key
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'seller' && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Company Name</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">State Code</label>
              <select
                disabled={!isAdmin}
                value={form.stateCode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    stateCode: e.target.value,
                    state: INDIAN_STATE_CODES[e.target.value] || form.state,
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {Object.entries(INDIAN_STATE_CODES).map(([c, name]) => (
                  <option key={c} value={c}>
                    {c} — {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-500 mb-1">Registered Address</label>
            <textarea
              rows={2}
              disabled={!isAdmin}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Seller GSTIN</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Seller PAN</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.pan}
                onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Phone</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Email</label>
              <input
                type="email"
                disabled={!isAdmin}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
            <h3 className="text-sm font-semibold mb-3">Bank Details (Printed on Invoice)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label className="block font-medium text-slate-500 mb-1">Bank Name</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Account No</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.accountNo}
                  onChange={(e) => setForm({ ...form, accountNo: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Branch</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.branch}
                  onChange={(e) => setForm({ ...form, branch: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">IFSC Code</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.ifscCode}
                  onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono uppercase"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Company Logo (PNG/JPG)</label>
              <input
                type="file"
                accept="image/*"
                disabled={!isAdmin}
                onChange={(e) => handleImageUpload(e, 'logoDataUrl')}
                className="text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Digital Signature (PNG/JPG)
              </label>
              <input
                type="file"
                accept="image/*"
                disabled={!isAdmin}
                onChange={(e) => handleImageUpload(e, 'signatureDataUrl')}
                className="text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-500 mb-1">Invoice Footer Note</label>
            <input
              type="text"
              disabled={!isAdmin}
              value={form.footerNote}
              onChange={(e) => setForm({ ...form, footerNote: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={mutations.saveSettings.isPending}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
              >
                Save Seller Settings
              </button>
            </div>
          )}
        </form>
      )}

      {tab === 'billing' && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium text-slate-500 mb-1">Invoice Prefix</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={form.invoicePrefix}
                onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Number Padding</label>
              <input
                type="number"
                min={1}
                max={6}
                disabled={!isAdmin}
                value={form.invoiceNumberPadding}
                onChange={(e) =>
                  setForm({ ...form, invoiceNumberPadding: Number(e.target.value) || 2 })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Next Invoice Seq (FY 2026-27)
              </label>
              <input
                type="number"
                min={1}
                disabled={!isAdmin}
                value={form.nextInvoiceSeqByFy?.['2026-27'] ?? 64}
                onChange={(e) =>
                  setForm({
                    ...form,
                    nextInvoiceSeqByFy: {
                      ...form.nextInvoiceSeqByFy,
                      '2026-27': Number(e.target.value) || 1,
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Credit / Debit Prefixes
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.creditNotePrefix}
                  onChange={(e) => setForm({ ...form, creditNotePrefix: e.target.value })}
                  className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                />
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={form.debitNotePrefix}
                  onChange={(e) => setForm({ ...form, debitNotePrefix: e.target.value })}
                  className="w-1/2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 font-mono"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Default Min Charge / AWB (₹)
              </label>
              <input
                type="number"
                disabled={!isAdmin}
                value={fromPaise(form.defaultMinChargePaise)}
                onChange={(e) =>
                  setForm({ ...form, defaultMinChargePaise: toPaise(Number(e.target.value) || 0) })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Default GST Rate (%)</label>
              <input
                type="number"
                step="0.5"
                disabled={!isAdmin}
                value={form.defaultGstRatePct}
                onChange={(e) =>
                  setForm({ ...form, defaultGstRatePct: Number(e.target.value) || 0 })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Rounding Mode</label>
              <select
                disabled={!isAdmin}
                value={form.roundingMode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    roundingMode: e.target.value as 'nearest_rupee' | 'none',
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="nearest_rupee">Round to Nearest Rupee</option>
                <option value="none">Exact Paise (No Rounding)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">
                Default Payment Terms (Days)
              </label>
              <input
                type="number"
                disabled={!isAdmin}
                value={form.defaultPaymentTermsDays}
                onChange={(e) =>
                  setForm({ ...form, defaultPaymentTermsDays: Number(e.target.value) || 30 })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.defaultRcm}
                onChange={(e) => setForm({ ...form, defaultRcm: e.target.checked })}
              />
              <span>Default to RCM = YES (GST payable by recipient)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.fyReset}
                onChange={(e) => setForm({ ...form, fyReset: e.target.checked })}
              />
              <span>Reset invoice sequence every Indian Financial Year (April–March)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.aiAssistantEnabled}
                onChange={(e) => setForm({ ...form, aiAssistantEnabled: e.target.checked })}
              />
              <span>Enable Gemini Billing Analyst &amp; Import Row Cleaner</span>
            </label>
          </div>

          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={mutations.saveSettings.isPending}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
              >
                Save Pricing &amp; Numbering Rules
              </button>
            </div>
          )}
        </form>
      )}

      {tab === 'routes' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs">
          {canEdit && (
            <form onSubmit={handleAddRoute} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Code (e.g. MAA-HYD)"
                value={newRouteCode}
                onChange={(e) => setNewRouteCode(e.target.value.toUpperCase())}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono uppercase"
              />
              <input
                type="text"
                placeholder="Origin (e.g. Chennai)"
                value={newRouteOrigin}
                onChange={(e) => setNewRouteOrigin(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
              <input
                type="text"
                placeholder="Destination (e.g. Hyderabad)"
                value={newRouteDest}
                onChange={(e) => setNewRouteDest(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium py-2"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Route</span>
              </button>
            </form>
          )}

          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-3 text-left font-medium">Route Code</th>
                  <th className="py-2.5 px-3 text-left font-medium">Origin</th>
                  <th className="py-2.5 px-3 text-left font-medium">Destination</th>
                  {isAdmin && <th className="py-2.5 px-3 text-right font-medium">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {routes.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-3 font-mono font-semibold">{r.code}</td>
                    <td className="py-2.5 px-3">{r.origin}</td>
                    <td className="py-2.5 px-3">{r.destination}</td>
                    {isAdmin && (
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => mutations.deleteRoute.mutate(r.id)}
                          className="text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'team' && (
        <div className="space-y-6 text-xs">
          {isAdmin && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold">Team Members &amp; Roles</h3>
              </div>
              <table className="w-full">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2.5 px-4 text-left font-medium">User</th>
                    <th className="py-2.5 px-4 text-left font-medium">Email</th>
                    <th className="py-2.5 px-4 text-left font-medium">Role</th>
                    <th className="py-2.5 px-4 text-left font-medium">Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(usersQuery.data ?? []).map((u) => (
                    <tr key={u.uid}>
                      <td className="py-2.5 px-4 font-medium">{u.displayName}</td>
                      <td className="py-2.5 px-4 font-mono">{u.email}</td>
                      <td className="py-2.5 px-4">
                        <select
                          value={u.role}
                          onChange={(e) =>
                            mutations.updateUserRole.mutate({
                              uid: u.uid,
                              role: e.target.value as UserRole,
                              active: u.active,
                            })
                          }
                          className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                        >
                          <option value="Admin">Admin</option>
                          <option value="Accountant">Accountant</option>
                          <option value="Viewer">Viewer</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-4">
                        <input
                          type="checkbox"
                          checked={u.active}
                          onChange={(e) =>
                            mutations.updateUserRole.mutate({
                              uid: u.uid,
                              role: u.role,
                              active: e.target.checked,
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Audit Log (Latest 200 Actions)</h3>
            </div>
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 px-3 text-left font-medium">Time</th>
                    <th className="py-2 px-3 text-left font-medium">Actor</th>
                    <th className="py-2 px-3 text-left font-medium">Action</th>
                    <th className="py-2 px-3 text-left font-medium">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(auditQuery.data ?? []).map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">
                        {log.timestamp.replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="py-2 px-3">
                        {log.actorEmail} ({log.actorRole})
                      </td>
                      <td className="py-2 px-3 font-mono">{log.action}</td>
                      <td className="py-2 px-3">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'backup' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold">Export Full Database Backup</h3>
              <p className="text-slate-500 mt-1">
                Downloads settings, routes, customers, rate cards, shipments, invoices, and payments as JSON.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON Backup</span>
            </button>
          </div>

          {isAdmin && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold">Restore from JSON Backup</h3>
                  <p className="text-slate-500 mt-1">
                    Restores records from a previously exported Aruna Billing JSON file.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Restore Backup JSON</span>
                  <input
                    type="file"
                    accept="application/json"
                    onChange={handleImportBackup}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold">Reload Aruna Enterprises Sample Data</h3>
                  <p className="text-slate-500 mt-1">
                    Seeds all 6 monthly customer accounts, rate cards, shipments, and discrepancy checks.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={mutations.seedInitialData.isPending}
                  onClick={async () => {
                    const res = await mutations.seedInitialData.mutateAsync();
                    notify({
                      title: 'Sample dataset seeded',
                      description: `${res.counts.customers} customers, ${res.counts.shipments} shipments, ${res.counts.invoices} invoices`,
                      tone: 'success',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Seed Sample Dataset</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
