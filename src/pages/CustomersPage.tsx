import { AlertTriangle, CheckCircle2, Plus, Trash2, XCircle } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useBillingMutations } from '../hooks/useBillingData';
import { formatDateIN } from '../lib/dates';
import { formatINR, fromPaise, toPaise } from '../lib/money';
import { INDIAN_STATE_CODES, validateGSTIN, validatePAN } from '../lib/validation';
import type { Customer, RateCard, RouteItem, SellerSettings } from '../types/domain';

interface CustomersPageProps {
  customers: Customer[];
  rateCards: RateCard[];
  routes: RouteItem[];
  settings: SellerSettings;
}

export function CustomersPage({
  customers,
  rateCards,
  routes,
  settings,
}: CustomersPageProps) {
  const { canEdit, isAdmin } = useAuth();
  const { notify, confirm } = useToast();
  const mutations = useBillingMutations();
  const [searchParams] = useSearchParams();

  const [selectedId, setSelectedId] = useState<string>(
    () => searchParams.get('selected') || customers[0]?.id || ''
  );
  const [tab, setTab] = useState<'profile' | 'rates'>('profile');
  const [search, setSearch] = useState('');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  // Rate card form state
  const [rcRoute, setRcRoute] = useState(routes[0]?.code || 'MAA-COK');
  const [rcRateRupees, setRcRateRupees] = useState('7');
  const [rcEffectiveFrom, setRcEffectiveFrom] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [rcNotes, setRcNotes] = useState('');

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.gstin.toLowerCase().includes(q) ||
        c.shortCode.toLowerCase().includes(q)
    );
  }, [customers, search]);

  const activeCustomer =
    editingCustomer ||
    customers.find((c) => c.id === selectedId) ||
    filteredCustomers[0] ||
    null;

  const activeValidation = useMemo(() => {
    if (!activeCustomer) return null;
    const gst = validateGSTIN(activeCustomer.gstin, {
      expectedStateCode: activeCustomer.stateCode,
      expectedPan: activeCustomer.pan,
      addressHint: `${activeCustomer.billingAddress} ${activeCustomer.city}`,
    });
    const pan = validatePAN(activeCustomer.pan);
    return { gst, pan };
  }, [activeCustomer]);

  const customerRates = useMemo(() => {
    if (!activeCustomer) return [];
    return rateCards
      .filter((r) => r.customerId === activeCustomer.id)
      .sort((a, b) =>
        a.routeCode === b.routeCode
          ? b.effectiveFrom.localeCompare(a.effectiveFrom)
          : a.routeCode.localeCompare(b.routeCode)
      );
  }, [rateCards, activeCustomer]);

  const startNewCustomer = () => {
    const now = new Date().toISOString();
    setEditingCustomer({
      id: `cust-${Date.now().toString(36)}`,
      name: '',
      shortCode: '',
      billingAddress: '',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pan: '',
      gstin: '',
      rcmDefault: settings.defaultRcm,
      gstRatePct: settings.defaultGstRatePct,
      paymentTermsDays: settings.defaultPaymentTermsDays,
      minChargePaiseOverride: null,
      contactName: '',
      contactEmail: '',
      contactPhone: '',
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    setTab('profile');
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;
    if (!activeCustomer.name.trim()) {
      notify({ title: 'Customer name is required', tone: 'error' });
      return;
    }
    try {
      await mutations.saveCustomer.mutateAsync({
        ...activeCustomer,
        pan: activeCustomer.pan.trim().toUpperCase(),
        gstin: activeCustomer.gstin.trim().toUpperCase(),
        shortCode: activeCustomer.shortCode.trim().toUpperCase(),
      });
      setSelectedId(activeCustomer.id);
      setEditingCustomer(null);
      notify({ title: 'Customer saved', tone: 'success' });
    } catch (err) {
      notify({
        title: 'Failed to save customer',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  const handleDeleteCustomer = async (c: Customer) => {
    const ok = await confirm({
      title: `Delete ${c.name}?`,
      description: 'Existing invoices retain a snapshot, but new shipments cannot reference this customer.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    await mutations.deleteCustomer.mutateAsync(c.id);
    setEditingCustomer(null);
    setSelectedId('');
    notify({ title: 'Customer deleted', tone: 'info' });
  };

  const handleAddRateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;
    const rateNum = Number(rcRateRupees);
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      notify({ title: 'Enter a valid rate per kg', tone: 'error' });
      return;
    }
    const rc: RateCard = {
      id: `rc-${Date.now().toString(36)}`,
      customerId: activeCustomer.id,
      routeCode: rcRoute,
      ratePerKgPaise: toPaise(rateNum),
      effectiveFrom: rcEffectiveFrom,
      notes: rcNotes.trim(),
      createdAt: new Date().toISOString(),
    };
    await mutations.saveRateCard.mutateAsync(rc);
    setRcNotes('');
    notify({ title: `Rate card added for ${rc.routeCode}`, tone: 'success' });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Customers &amp; Rate Cards
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage billing profiles, GSTIN/PAN validation, minimum charge overrides, and effective-dated route rates
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={startNewCustomer}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter customers or GSTIN..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-400"
            />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[640px] overflow-y-auto">
            {filteredCustomers.map((c) => {
              const gst = validateGSTIN(c.gstin, {
                expectedStateCode: c.stateCode,
                expectedPan: c.pan,
                addressHint: `${c.billingAddress} ${c.city}`,
              });
              const hasErr = !gst.isBlank && !gst.valid;
              const hasWarn = gst.isBlank || gst.warnings.length > 0 || !c.pan;
              const isSelected = activeCustomer?.id === c.id && !editingCustomer?.id?.startsWith('cust-' + Date.now().toString(36).slice(0, 3));

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setEditingCustomer(null);
                    setSelectedId(c.id);
                  }}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800/80'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                      {c.name}
                    </span>
                    {hasErr ? (
                      <span title="Invalid GSTIN" className="shrink-0 mt-0.5">
                        <XCircle className="w-4 h-4 text-red-600" />
                      </span>
                    ) : hasWarn ? (
                      <span title="Compliance warning" className="shrink-0 mt-0.5">
                        <AlertTriangle className="w-4 h-4 text-amber-500" />
                      </span>
                    ) : (
                      <span title="Valid GSTIN & PAN" className="shrink-0 mt-0.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
                    <span>{c.gstin || 'No GSTIN'}</span>
                    <span>·</span>
                    <span>{c.rcmDefault ? 'RCM' : `${c.gstRatePct}% GST`}</span>
                  </div>
                </button>
              );
            })}
            {filteredCustomers.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                No customers match your search.
              </div>
            )}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          {!activeCustomer ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Select a customer or add a new customer account.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Header + Tabs */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeCustomer.name || 'New Customer'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    State Code {activeCustomer.stateCode || '-'} · {activeCustomer.paymentTermsDays} days credit terms
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
                  <button
                    type="button"
                    onClick={() => setTab('profile')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                      tab === 'profile'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Profile &amp; Tax
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('rates')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                      tab === 'rates'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Rate Card ({customerRates.length})
                  </button>
                </div>
              </div>

              {/* Validation Banner */}
              {activeValidation &&
                (activeValidation.gst.errors.length > 0 ||
                  activeValidation.gst.warnings.length > 0 ||
                  !activeValidation.pan.valid) && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs space-y-1">
                    {activeValidation.gst.errors.map((err, i) => (
                      <p key={`ge-${i}`} className="text-red-700 dark:text-red-400 font-medium">
                        GSTIN Error: {err}
                      </p>
                    ))}
                    {!activeValidation.pan.valid && (
                      <p className="text-amber-800 dark:text-amber-300">
                        PAN Notice: {activeValidation.pan.error}
                      </p>
                    )}
                    {activeValidation.gst.warnings.map((w, i) => (
                      <p key={`gw-${i}`} className="text-amber-800 dark:text-amber-300">
                        Warning: {w}
                      </p>
                    ))}
                  </div>
                )}

              {tab === 'profile' && (
                <form onSubmit={handleSaveCustomer} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Legal Name
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={activeCustomer.name}
                        onChange={(e) =>
                          setEditingCustomer({ ...activeCustomer, name: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Short Code
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={activeCustomer.shortCode}
                        onChange={(e) =>
                          setEditingCustomer({ ...activeCustomer, shortCode: e.target.value })
                        }
                        placeholder="e.g. BOBC"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Billing Address
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canEdit}
                      value={activeCustomer.billingAddress}
                      onChange={(e) =>
                        setEditingCustomer({ ...activeCustomer, billingAddress: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        GSTIN (15 chars)
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        maxLength={15}
                        value={activeCustomer.gstin}
                        onChange={(e) =>
                          setEditingCustomer({
                            ...activeCustomer,
                            gstin: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        PAN (AAAAA9999A)
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        maxLength={10}
                        value={activeCustomer.pan}
                        onChange={(e) =>
                          setEditingCustomer({
                            ...activeCustomer,
                            pan: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        State Code
                      </label>
                      <select
                        disabled={!canEdit}
                        value={activeCustomer.stateCode}
                        onChange={(e) =>
                          setEditingCustomer({
                            ...activeCustomer,
                            stateCode: e.target.value,
                            state: INDIAN_STATE_CODES[e.target.value] || activeCustomer.state,
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        {Object.entries(INDIAN_STATE_CODES).map(([code, name]) => (
                          <option key={code} value={code}>
                            {code} — {name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        RCM Default
                      </label>
                      <select
                        disabled={!canEdit}
                        value={activeCustomer.rcmDefault ? 'yes' : 'no'}
                        onChange={(e) =>
                          setEditingCustomer({
                            ...activeCustomer,
                            rcmDefault: e.target.value === 'yes',
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        <option value="yes">RCM - YES</option>
                        <option value="no">RCM - NO (Forward Charge)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        GST Rate (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        disabled={!canEdit}
                        value={activeCustomer.gstRatePct}
                        onChange={(e) =>
                          setEditingCustomer({
                            ...activeCustomer,
                            gstRatePct: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Payment Terms (Days)
                      </label>
                      <input
                        type="number"
                        disabled={!canEdit}
                        value={activeCustomer.paymentTermsDays}
                        onChange={(e) =>
                          setEditingCustomer({
                            ...activeCustomer,
                            paymentTermsDays: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Min Charge Override (₹)
                      </label>
                      <input
                        type="number"
                        disabled={!canEdit}
                        placeholder={`Default ₹${fromPaise(settings.defaultMinChargePaise)}`}
                        value={
                          activeCustomer.minChargePaiseOverride !== null
                            ? fromPaise(activeCustomer.minChargePaiseOverride)
                            : ''
                        }
                        onChange={(e) =>
                          setEditingCustomer({
                            ...activeCustomer,
                            minChargePaiseOverride:
                              e.target.value === '' ? null : toPaise(Number(e.target.value)),
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Contact Person
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={activeCustomer.contactName}
                        onChange={(e) =>
                          setEditingCustomer({ ...activeCustomer, contactName: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Contact Email
                      </label>
                      <input
                        type="email"
                        disabled={!canEdit}
                        value={activeCustomer.contactEmail}
                        onChange={(e) =>
                          setEditingCustomer({ ...activeCustomer, contactEmail: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Contact Phone
                      </label>
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={activeCustomer.contactPhone}
                        onChange={(e) =>
                          setEditingCustomer({ ...activeCustomer, contactPhone: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={activeCustomer.active}
                        onChange={(e) =>
                          setEditingCustomer({ ...activeCustomer, active: e.target.checked })
                        }
                        className="rounded border-slate-300"
                      />
                      <span>Active customer account</span>
                    </label>

                    <div className="flex items-center gap-3">
                      {isAdmin && customers.some((c) => c.id === activeCustomer.id) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomer(activeCustomer)}
                          className="px-3 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          Delete
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="submit"
                          disabled={mutations.saveCustomer.isPending}
                          className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-slate-200"
                        >
                          {mutations.saveCustomer.isPending ? 'Saving...' : 'Save Customer'}
                        </button>
                      )}
                    </div>
                  </div>
                </form>
              )}

              {tab === 'rates' && (
                <div className="space-y-5">
                  {canEdit && (
                    <form
                      onSubmit={handleAddRateCard}
                      className="grid grid-cols-1 sm:grid-cols-5 gap-3 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                    >
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Route
                        </label>
                        <select
                          value={rcRoute}
                          onChange={(e) => setRcRoute(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                        >
                          {routes.map((r) => (
                            <option key={r.id} value={r.code}>
                              {r.code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Rate (₹/kg)
                        </label>
                        <input
                          type="number"
                          step="0.25"
                          value={rcRateRupees}
                          onChange={(e) => setRcRateRupees(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Effective From
                        </label>
                        <input
                          type="date"
                          value={rcEffectiveFrom}
                          onChange={(e) => setRcEffectiveFrom(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Notes
                        </label>
                        <input
                          type="text"
                          value={rcNotes}
                          onChange={(e) => setRcNotes(e.target.value)}
                          placeholder="Revision reason"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="submit"
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
                        >
                          Add Rate
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                          <th className="text-left py-2.5 px-3 font-medium">Route</th>
                          <th className="text-right py-2.5 px-3 font-medium">Rate (₹/kg)</th>
                          <th className="text-left py-2.5 px-3 font-medium">Effective From</th>
                          <th className="text-left py-2.5 px-3 font-medium">Notes</th>
                          {canEdit && <th className="text-right py-2.5 px-3 font-medium">Action</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {customerRates.map((rc) => (
                          <tr key={rc.id}>
                            <td className="py-2.5 px-3 font-mono font-medium">{rc.routeCode}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                              {formatINR(rc.ratePerKgPaise, { showDecimals: true })}
                            </td>
                            <td className="py-2.5 px-3 font-mono">{formatDateIN(rc.effectiveFrom)}</td>
                            <td className="py-2.5 px-3 text-slate-500">{rc.notes || '—'}</td>
                            {canEdit && (
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => mutations.deleteRateCard.mutate(rc.id)}
                                  className="text-slate-400 hover:text-red-600"
                                  aria-label="Delete rate card"
                                >
                                  <Trash2 className="w-3.5 h-3.5 inline" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                        {customerRates.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-500">
                              No rate cards defined for this customer yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
