import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { computeGstBreakdown } from '../lib/billing';
import { computeDueDate, formatInvoiceNumber, getIndianFinancialYear } from '../lib/dates';
import { OperationType, auth, db, handleFirestoreError } from '../lib/firebase';
import type {
  AppUser,
  AuditLogEntry,
  Customer,
  Invoice,
  InvoiceDocType,
  Payment,
  RateCard,
  RouteItem,
  SellerSettings,
  Shipment,
  UserRole,
} from '../types/domain';
import { buildInitialSellerSettings, buildSeedDataset } from './seedData';

export interface BillingBackupPayload {
  version: 1;
  exportedAt: string;
  settings: SellerSettings;
  routes: RouteItem[];
  customers: Customer[];
  rateCards: RateCard[];
  shipments: Shipment[];
  invoices: Invoice[];
  payments: Payment[];
}

export interface BillingRepository {
  ensureUserProfile(params: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
  }): Promise<AppUser>;
  listUsers(): Promise<AppUser[]>;
  updateUserRole(uid: string, role: UserRole, active: boolean, actor: AppUser): Promise<void>;

  getSettings(): Promise<SellerSettings>;
  saveSettings(settings: SellerSettings, actor: AppUser): Promise<void>;

  listRoutes(): Promise<RouteItem[]>;
  saveRoute(route: RouteItem, actor: AppUser): Promise<void>;
  deleteRoute(id: string, actor: AppUser): Promise<void>;

  listCustomers(): Promise<Customer[]>;
  saveCustomer(customer: Customer, actor: AppUser): Promise<void>;
  deleteCustomer(id: string, actor: AppUser): Promise<void>;

  listRateCards(): Promise<RateCard[]>;
  saveRateCard(rateCard: RateCard, actor: AppUser): Promise<void>;
  deleteRateCard(id: string, actor: AppUser): Promise<void>;

  listShipments(): Promise<Shipment[]>;
  saveShipment(shipment: Shipment, actor: AppUser): Promise<void>;
  saveShipmentsBatch(shipments: Shipment[], actor: AppUser): Promise<void>;
  deleteShipments(ids: string[], actor: AppUser): Promise<void>;

  listInvoices(): Promise<Invoice[]>;
  saveDraftInvoice(invoice: Invoice, actor: AppUser): Promise<void>;
  deleteDraftInvoice(invoiceId: string, actor: AppUser): Promise<void>;
  finaliseInvoice(invoiceId: string, actor: AppUser): Promise<Invoice>;
  markInvoiceSent(invoiceId: string, actor: AppUser): Promise<void>;
  cancelInvoice(invoiceId: string, reason: string, actor: AppUser): Promise<void>;
  createAdjustmentNote(params: {
    parentInvoice: Invoice;
    docType: 'CREDIT_NOTE' | 'DEBIT_NOTE';
    amountPaise: number;
    reason: string;
    actor: AppUser;
  }): Promise<Invoice>;

  listPayments(): Promise<Payment[]>;
  recordPayment(payment: Omit<Payment, 'id' | 'createdAt' | 'createdBy'>, actor: AppUser): Promise<Payment>;

  listAuditLogs(): Promise<AuditLogEntry[]>;
  logAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<void>;

  seedInitialData(actor: AppUser): Promise<{ counts: Record<string, number> }>;
  exportBackup(): Promise<BillingBackupPayload>;
  restoreBackup(payload: BillingBackupPayload, actor: AppUser): Promise<void>;
}

const BOOTSTRAP_ADMIN_EMAIL = 'parthisoftnew@gmail.com';

function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export class FirestoreBillingRepository implements BillingRepository {
  async logAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<void> {
    const id = newId('audit');
    const docData: AuditLogEntry = {
      ...entry,
      id,
      timestamp: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'auditLogs', id), docData);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `auditLogs/${id}`);
    }
  }

  async ensureUserProfile(params: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
  }): Promise<AppUser> {
    const path = `users/${params.uid}`;
    const ref = doc(db, 'users', params.uid);
    try {
      const snap = await getDoc(ref);
      const isBootstrap = params.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
      const now = new Date().toISOString();
      if (snap.exists()) {
        const existing = snap.data() as AppUser;
        return existing;
      }
      const created: AppUser = {
        uid: params.uid,
        email: params.email,
        displayName: params.displayName || params.email.split('@')[0],
        photoURL: params.photoURL || '',
        role: isBootstrap ? 'Admin' : 'Viewer',
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      await setDoc(ref, created);
      return created;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async listUsers(): Promise<AppUser[]> {
    try {
      const q = query(collection(db, 'users'), limit(100));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as AppUser);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'users');
    }
  }

  async updateUserRole(uid: string, role: UserRole, active: boolean, actor: AppUser): Promise<void> {
    const path = `users/${uid}`;
    try {
      await updateDoc(doc(db, 'users', uid), {
        role,
        active,
        updatedAt: new Date().toISOString(),
      });
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'UPDATE_USER_ROLE',
        entityType: 'User',
        entityId: uid,
        summary: `Set user ${uid} role=${role}, active=${active}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async getSettings(): Promise<SellerSettings> {
    const path = 'settings/default';
    try {
      const snap = await getDoc(doc(db, 'settings', 'default'));
      if (snap.exists()) {
        return snap.data() as SellerSettings;
      }
      return buildInitialSellerSettings();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  async saveSettings(settings: SellerSettings, actor: AppUser): Promise<void> {
    const path = 'settings/default';
    try {
      const payload: SellerSettings = {
        ...settings,
        id: 'default',
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'settings', 'default'), payload);
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SAVE_SETTINGS',
        entityType: 'Settings',
        entityId: 'default',
        summary: `Updated seller settings (${payload.companyName})`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async listRoutes(): Promise<RouteItem[]> {
    try {
      const snap = await getDocs(query(collection(db, 'routes'), limit(200)));
      return snap.docs.map((d) => d.data() as RouteItem).sort((a, b) => a.code.localeCompare(b.code));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'routes');
    }
  }

  async saveRoute(route: RouteItem, actor: AppUser): Promise<void> {
    const id = route.id || `route-${route.code.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
    const payload: RouteItem = { ...route, id, code: route.code.trim().toUpperCase() };
    try {
      await setDoc(doc(db, 'routes', id), payload);
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SAVE_ROUTE',
        entityType: 'Route',
        entityId: id,
        summary: `Saved route ${payload.code}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `routes/${id}`);
    }
  }

  async deleteRoute(id: string, actor: AppUser): Promise<void> {
    try {
      await deleteDoc(doc(db, 'routes', id));
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'DELETE_ROUTE',
        entityType: 'Route',
        entityId: id,
        summary: `Deleted route ${id}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `routes/${id}`);
    }
  }

  async listCustomers(): Promise<Customer[]> {
    try {
      const snap = await getDocs(query(collection(db, 'customers'), limit(300)));
      return snap.docs.map((d) => d.data() as Customer).sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'customers');
    }
  }

  async saveCustomer(customer: Customer, actor: AppUser): Promise<void> {
    const id = customer.id || newId('cust');
    const now = new Date().toISOString();
    const payload: Customer = {
      ...customer,
      id,
      createdAt: customer.createdAt || now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, 'customers', id), payload);
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SAVE_CUSTOMER',
        entityType: 'Customer',
        entityId: id,
        summary: `Saved customer ${payload.name}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `customers/${id}`);
    }
  }

  async deleteCustomer(id: string, actor: AppUser): Promise<void> {
    try {
      await deleteDoc(doc(db, 'customers', id));
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'DELETE_CUSTOMER',
        entityType: 'Customer',
        entityId: id,
        summary: `Deleted customer ${id}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `customers/${id}`);
    }
  }

  async listRateCards(): Promise<RateCard[]> {
    try {
      const snap = await getDocs(query(collection(db, 'rateCards'), limit(500)));
      return snap.docs.map((d) => d.data() as RateCard);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'rateCards');
    }
  }

  async saveRateCard(rateCard: RateCard, actor: AppUser): Promise<void> {
    const id = rateCard.id || newId('rc');
    const payload: RateCard = {
      ...rateCard,
      id,
      routeCode: rateCard.routeCode.trim().toUpperCase(),
      createdAt: rateCard.createdAt || new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'rateCards', id), payload);
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SAVE_RATE_CARD',
        entityType: 'RateCard',
        entityId: id,
        summary: `Rate card ${payload.routeCode} ₹${(payload.ratePerKgPaise / 100).toFixed(2)}/kg eff. ${payload.effectiveFrom}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rateCards/${id}`);
    }
  }

  async deleteRateCard(id: string, actor: AppUser): Promise<void> {
    try {
      await deleteDoc(doc(db, 'rateCards', id));
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'DELETE_RATE_CARD',
        entityType: 'RateCard',
        entityId: id,
        summary: `Deleted rate card ${id}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `rateCards/${id}`);
    }
  }

  async listShipments(): Promise<Shipment[]> {
    try {
      const snap = await getDocs(query(collection(db, 'shipments'), limit(2000)));
      return snap.docs
        .map((d) => d.data() as Shipment)
        .sort((a, b) => b.date.localeCompare(a.date));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'shipments');
    }
  }

  async saveShipment(shipment: Shipment, actor: AppUser): Promise<void> {
    const id = shipment.id || newId('ship');
    const now = new Date().toISOString();
    const payload: Shipment = {
      ...shipment,
      id,
      routeCode: shipment.routeCode.trim().toUpperCase(),
      createdAt: shipment.createdAt || now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, 'shipments', id), payload);
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SAVE_SHIPMENT',
        entityType: 'Shipment',
        entityId: id,
        summary: `Saved AWB ${payload.awbNo} (${payload.routeCode})`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shipments/${id}`);
    }
  }

  async saveShipmentsBatch(shipments: Shipment[], actor: AppUser): Promise<void> {
    if (shipments.length === 0) return;
    const now = new Date().toISOString();
    try {
      for (let i = 0; i < shipments.length; i += 400) {
        const chunk = shipments.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const s of chunk) {
          const id = s.id || newId('ship');
          batch.set(doc(db, 'shipments', id), {
            ...s,
            id,
            routeCode: s.routeCode.trim().toUpperCase(),
            createdAt: s.createdAt || now,
            updatedAt: now,
          });
        }
        await batch.commit();
      }
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'BATCH_SAVE_SHIPMENTS',
        entityType: 'Shipment',
        entityId: 'batch',
        summary: `Saved ${shipments.length} shipment rows`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'shipments');
    }
  }

  async deleteShipments(ids: string[], actor: AppUser): Promise<void> {
    if (ids.length === 0) return;
    try {
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        for (const id of ids.slice(i, i + 400)) {
          batch.delete(doc(db, 'shipments', id));
        }
        await batch.commit();
      }
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'DELETE_SHIPMENTS',
        entityType: 'Shipment',
        entityId: ids[0],
        summary: `Deleted ${ids.length} shipment(s)`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'shipments');
    }
  }

  async listInvoices(): Promise<Invoice[]> {
    try {
      const snap = await getDocs(query(collection(db, 'invoices'), limit(500)));
      return snap.docs
        .map((d) => d.data() as Invoice)
        .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'invoices');
    }
  }

  async saveDraftInvoice(invoice: Invoice, actor: AppUser): Promise<void> {
    const id = invoice.id || newId('inv');
    const now = new Date().toISOString();
    const payload: Invoice = {
      ...invoice,
      id,
      status: 'Draft',
      createdBy: invoice.createdBy || actor.email,
      createdAt: invoice.createdAt || now,
      updatedAt: now,
    };
    try {
      await setDoc(doc(db, 'invoices', id), payload);
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SAVE_DRAFT_INVOICE',
        entityType: 'Invoice',
        entityId: id,
        summary: `Saved draft invoice for ${payload.customerSnapshot.name} (${payload.lines.length} AWBs)`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `invoices/${id}`);
    }
  }

  async deleteDraftInvoice(invoiceId: string, actor: AppUser): Promise<void> {
    try {
      await deleteDoc(doc(db, 'invoices', invoiceId));
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'DELETE_DRAFT_INVOICE',
        entityType: 'Invoice',
        entityId: invoiceId,
        summary: `Deleted draft invoice ${invoiceId}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `invoices/${invoiceId}`);
    }
  }

  async finaliseInvoice(invoiceId: string, actor: AppUser): Promise<Invoice> {
    const path = `invoices/${invoiceId}`;
    try {
      const finalised = await runTransaction(db, async (tx) => {
        const invRef = doc(db, 'invoices', invoiceId);
        const settingsRef = doc(db, 'settings', 'default');
        const [invSnap, settingsSnap] = await Promise.all([tx.get(invRef), tx.get(settingsRef)]);

        if (!invSnap.exists()) throw new Error('Invoice not found');
        const inv = invSnap.data() as Invoice;
        if (inv.status !== 'Draft') {
          throw new Error('Only Draft invoices can be finalised');
        }

        const settings = settingsSnap.exists()
          ? (settingsSnap.data() as SellerSettings)
          : buildInitialSellerSettings();

        const fy = inv.financialYear || getIndianFinancialYear(inv.invoiceDate);
        const fyKey = settings.fyReset ? fy : 'ALL';

        const seqMap =
          inv.docType === 'CREDIT_NOTE'
            ? { ...(settings.nextCreditNoteSeqByFy || {}) }
            : inv.docType === 'DEBIT_NOTE'
              ? { ...(settings.nextDebitNoteSeqByFy || {}) }
              : { ...(settings.nextInvoiceSeqByFy || {}) };

        const currentSeq = seqMap[fyKey] ?? 1;
        const prefix =
          inv.docType === 'CREDIT_NOTE'
            ? settings.creditNotePrefix || 'CN-'
            : inv.docType === 'DEBIT_NOTE'
              ? settings.debitNotePrefix || 'DN-'
              : settings.invoicePrefix ?? 'AE-';

        const assignedNo = formatInvoiceNumber({
          prefix,
          seq: currentSeq,
          padding: settings.invoiceNumberPadding ?? 2,
          financialYear: fy,
        });

        seqMap[fyKey] = currentSeq + 1;

        const now = new Date().toISOString();
        const nextInv: Invoice = {
          ...inv,
          invoiceNo: assignedNo,
          financialYear: fy,
          status: 'Finalised',
          finalisedAt: now,
          updatedAt: now,
          balanceDuePaise: Math.max(0, inv.grandTotalPaise - inv.paidAmountPaise),
        };

        tx.set(invRef, nextInv);

        if (inv.docType === 'CREDIT_NOTE') {
          tx.update(settingsRef, { nextCreditNoteSeqByFy: seqMap, updatedAt: now });
        } else if (inv.docType === 'DEBIT_NOTE') {
          tx.update(settingsRef, { nextDebitNoteSeqByFy: seqMap, updatedAt: now });
        } else {
          tx.update(settingsRef, { nextInvoiceSeqByFy: seqMap, updatedAt: now });
        }

        // Lock all referenced shipments as Billed
        for (const line of inv.lines) {
          if (line.shipmentId) {
            const shipRef = doc(db, 'shipments', line.shipmentId);
            tx.update(shipRef, {
              status: 'Billed',
              invoiceId: inv.id,
              updatedAt: now,
            });
          }
        }

        return nextInv;
      });

      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'FINALISE_INVOICE',
        entityType: 'Invoice',
        entityId: invoiceId,
        summary: `Finalised ${finalised.invoiceNo} for ${finalised.customerSnapshot.name}`,
      });

      return finalised;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async markInvoiceSent(invoiceId: string, actor: AppUser): Promise<void> {
    const path = `invoices/${invoiceId}`;
    try {
      await updateDoc(doc(db, 'invoices', invoiceId), {
        status: 'Sent',
        updatedAt: new Date().toISOString(),
      });
      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'MARK_INVOICE_SENT',
        entityType: 'Invoice',
        entityId: invoiceId,
        summary: `Marked invoice ${invoiceId} as Sent`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async cancelInvoice(invoiceId: string, reason: string, actor: AppUser): Promise<void> {
    const path = `invoices/${invoiceId}`;
    try {
      await runTransaction(db, async (tx) => {
        const invRef = doc(db, 'invoices', invoiceId);
        const snap = await tx.get(invRef);
        if (!snap.exists()) throw new Error('Invoice not found');
        const inv = snap.data() as Invoice;
        const now = new Date().toISOString();

        tx.update(invRef, {
          status: 'Cancelled',
          balanceDuePaise: 0,
          notes: reason ? `CANCELLED: ${reason}` : inv.notes || 'Cancelled',
          updatedAt: now,
        });

        for (const line of inv.lines) {
          if (line.shipmentId) {
            tx.update(doc(db, 'shipments', line.shipmentId), {
              status: 'Unbilled',
              invoiceId: null,
              updatedAt: now,
            });
          }
        }
      });

      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'CANCEL_INVOICE',
        entityType: 'Invoice',
        entityId: invoiceId,
        summary: `Cancelled invoice ${invoiceId}: ${reason}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async createAdjustmentNote(params: {
    parentInvoice: Invoice;
    docType: 'CREDIT_NOTE' | 'DEBIT_NOTE';
    amountPaise: number;
    reason: string;
    actor: AppUser;
  }): Promise<Invoice> {
    const { parentInvoice, docType, amountPaise, reason, actor } = params;
    const settings = await this.getSettings();
    const today = new Date().toISOString().slice(0, 10);
    const fy = getIndianFinancialYear(today);

    const tax = computeGstBreakdown({
      subtotalPaise: amountPaise,
      rcm: parentInvoice.rcm,
      gstRatePct: parentInvoice.gstRatePct,
      sellerStateCode: settings.stateCode,
      customerStateCode: parentInvoice.customerSnapshot.stateCode,
      roundingMode: settings.roundingMode,
    });

    const id = newId(docType === 'CREDIT_NOTE' ? 'cn' : 'dn');
    const now = new Date().toISOString();
    const draftNote: Invoice = {
      id,
      docType: docType as InvoiceDocType,
      parentInvoiceId: parentInvoice.id,
      parentInvoiceNo: parentInvoice.invoiceNo,
      invoiceNo: 'DRAFT',
      financialYear: fy,
      invoiceDate: today,
      dueDate: computeDueDate(today, 15),
      periodStart: parentInvoice.periodStart,
      periodEnd: parentInvoice.periodEnd,
      customerId: parentInvoice.customerId,
      customerSnapshot: parentInvoice.customerSnapshot,
      rcm: parentInvoice.rcm,
      gstRatePct: parentInvoice.gstRatePct,
      routeSummaries: [
        {
          routeCode: 'ADJ',
          dateRangeStart: parentInvoice.periodStart,
          dateRangeEnd: parentInvoice.periodEnd,
          shipmentCount: 1,
          totalWeightKg: 0,
          amountPaise,
        },
      ],
      lines: [],
      subtotalPaise: amountPaise,
      cgstPaise: tax.cgstPaise,
      sgstPaise: tax.sgstPaise,
      igstPaise: tax.igstPaise,
      roundOffPaise: tax.roundOffPaise,
      grandTotalPaise: tax.grandTotalPaise,
      paidAmountPaise: 0,
      balanceDuePaise: docType === 'CREDIT_NOTE' ? 0 : tax.grandTotalPaise,
      amountInWords: tax.amountInWords,
      status: 'Draft',
      notes: reason,
      createdBy: actor.email,
      createdAt: now,
      updatedAt: now,
    };

    await this.saveDraftInvoice(draftNote, actor);
    return this.finaliseInvoice(id, actor);
  }

  async listPayments(): Promise<Payment[]> {
    try {
      const snap = await getDocs(query(collection(db, 'payments'), limit(500)));
      return snap.docs
        .map((d) => d.data() as Payment)
        .sort((a, b) => b.date.localeCompare(a.date));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'payments');
    }
  }

  async recordPayment(
    paymentInput: Omit<Payment, 'id' | 'createdAt' | 'createdBy'>,
    actor: AppUser
  ): Promise<Payment> {
    const id = newId('pay');
    const path = `payments/${id}`;
    const now = new Date().toISOString();

    const payment: Payment = {
      ...paymentInput,
      id,
      createdBy: actor.email,
      createdAt: now,
    };

    try {
      await runTransaction(db, async (tx) => {
        // Read all allocated invoices first
        const invSnaps = await Promise.all(
          payment.allocations.map((alloc) => tx.get(doc(db, 'invoices', alloc.invoiceId)))
        );

        tx.set(doc(db, 'payments', id), payment);

        for (let i = 0; i < payment.allocations.length; i++) {
          const alloc = payment.allocations[i];
          const snap = invSnaps[i];
          if (!snap.exists()) continue;
          const inv = snap.data() as Invoice;
          const nextPaid = inv.paidAmountPaise + alloc.amountPaise;
          const nextBalance = Math.max(0, inv.grandTotalPaise - nextPaid);
          const nextStatus =
            nextBalance === 0
              ? 'Paid'
              : nextPaid > 0
                ? 'Partially Paid'
                : inv.status;

          tx.update(doc(db, 'invoices', inv.id), {
            paidAmountPaise: nextPaid,
            balanceDuePaise: nextBalance,
            status: nextStatus,
            updatedAt: now,
          });
        }
      });

      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'RECORD_PAYMENT',
        entityType: 'Payment',
        entityId: id,
        summary: `Recorded ₹${(payment.totalSettledPaise / 100).toFixed(2)} (${payment.mode} ${payment.referenceNo})`,
      });

      return payment;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async listAuditLogs(): Promise<AuditLogEntry[]> {
    try {
      const snap = await getDocs(
        query(collection(db, 'auditLogs'), orderBy('timestamp', 'desc'), limit(200))
      );
      return snap.docs.map((d) => d.data() as AuditLogEntry);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'auditLogs');
    }
  }

  async seedInitialData(actor: AppUser): Promise<{ counts: Record<string, number> }> {
    const seed = buildSeedDataset();
    try {
      await setDoc(doc(db, 'settings', 'default'), seed.settings);

      const writeCollection = async <T extends { id: string }>(colName: string, items: T[]) => {
        for (let i = 0; i < items.length; i += 400) {
          const batch = writeBatch(db);
          for (const item of items.slice(i, i + 400)) {
            batch.set(doc(db, colName, item.id), item);
          }
          await batch.commit();
        }
      };

      await writeCollection('routes', seed.routes);
      await writeCollection('customers', seed.customers);
      await writeCollection('rateCards', seed.rateCards);
      await writeCollection('shipments', seed.shipments);
      await writeCollection('invoices', seed.invoices);
      await writeCollection('payments', seed.payments);

      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SEED_DATA',
        entityType: 'Settings',
        entityId: 'default',
        summary: `Seeded ${seed.customers.length} customers, ${seed.shipments.length} shipments, ${seed.invoices.length} invoices`,
      });

      return {
        counts: {
          routes: seed.routes.length,
          customers: seed.customers.length,
          rateCards: seed.rateCards.length,
          shipments: seed.shipments.length,
          invoices: seed.invoices.length,
          payments: seed.payments.length,
        },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'seed');
    }
  }

  async exportBackup(): Promise<BillingBackupPayload> {
    const [settings, routes, customers, rateCards, shipments, invoices, payments] = await Promise.all([
      this.getSettings(),
      this.listRoutes(),
      this.listCustomers(),
      this.listRateCards(),
      this.listShipments(),
      this.listInvoices(),
      this.listPayments(),
    ]);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings,
      routes,
      customers,
      rateCards,
      shipments,
      invoices,
      payments,
    };
  }

  async restoreBackup(payload: BillingBackupPayload, actor: AppUser): Promise<void> {
    try {
      if (payload.settings) {
        await setDoc(doc(db, 'settings', 'default'), { ...payload.settings, id: 'default' });
      }
      const restoreCol = async <T extends { id: string }>(colName: string, items: T[]) => {
        for (let i = 0; i < items.length; i += 400) {
          const batch = writeBatch(db);
          for (const item of items.slice(i, i + 400)) {
            batch.set(doc(db, colName, item.id), item);
          }
          await batch.commit();
        }
      };

      await restoreCol('routes', payload.routes || []);
      await restoreCol('customers', payload.customers || []);
      await restoreCol('rateCards', payload.rateCards || []);
      await restoreCol('shipments', payload.shipments || []);
      await restoreCol('invoices', payload.invoices || []);
      await restoreCol('payments', payload.payments || []);

      await this.logAudit({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'RESTORE_BACKUP',
        entityType: 'Settings',
        entityId: 'default',
        summary: `Restored JSON backup from ${payload.exportedAt}`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'restoreBackup');
    }
  }
}

export const billingRepo: BillingRepository = new FirestoreBillingRepository();
export { auth };
