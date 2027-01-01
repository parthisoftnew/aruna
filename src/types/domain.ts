export type UserRole = 'Admin' | 'Accountant' | 'Viewer';

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface RouteItem {
  id: string;
  code: string;
  origin: string;
  destination: string;
  description?: string;
  active: boolean;
}

export interface SellerSettings {
  id: string;
  companyName: string;
  address: string;
  city: string;
  state: string;
  stateCode: string;
  pan: string;
  gstin: string;
  phone: string;
  email: string;
  bankName: string;
  accountNo: string;
  branch: string;
  ifscCode: string;
  invoicePrefix: string;
  invoiceNumberPadding: number;
  fyReset: boolean;
  nextInvoiceSeqByFy: Record<string, number>;
  creditNotePrefix: string;
  debitNotePrefix: string;
  nextCreditNoteSeqByFy: Record<string, number>;
  nextDebitNoteSeqByFy: Record<string, number>;
  defaultGstRatePct: number;
  defaultRcm: boolean;
  defaultMinChargePaise: number;
  roundingMode: 'nearest_rupee' | 'none';
  defaultPaymentTermsDays: number;
  footerNote: string;
  logoDataUrl?: string;
  signatureDataUrl?: string;
  aiAssistantEnabled: boolean;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  shortCode: string;
  billingAddress: string;
  city: string;
  state: string;
  stateCode: string;
  pan: string;
  gstin: string;
  rcmDefault: boolean;
  gstRatePct: number;
  paymentTermsDays: number;
  minChargePaiseOverride: number | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RateCard {
  id: string;
  customerId: string;
  routeCode: string;
  ratePerKgPaise: number;
  effectiveFrom: string; // YYYY-MM-DD
  notes?: string;
  createdAt: string;
}

export type ShipmentStatus = 'Unbilled' | 'Billed' | 'Disputed';

export interface Shipment {
  id: string;
  date: string; // YYYY-MM-DD
  awbNo: string;
  customerId: string;
  routeCode: string;
  pieces: number;
  weightKg: number;
  ratePerKgPaise: number;
  computedAmountPaise: number;
  chargeableAmountPaise: number;
  minChargeApplied: boolean;
  rateOverrideReason?: string;
  remarks?: string;
  status: ShipmentStatus;
  invoiceId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InvoiceStatus =
  | 'Draft'
  | 'Finalised'
  | 'Sent'
  | 'Partially Paid'
  | 'Paid'
  | 'Cancelled';

export type InvoiceDocType = 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';

export interface InvoiceRouteSummary {
  routeCode: string;
  dateRangeStart: string;
  dateRangeEnd: string;
  shipmentCount: number;
  totalWeightKg: number;
  amountPaise: number;
}

export interface InvoiceLineSnapshot {
  shipmentId: string;
  date: string;
  awbNo: string;
  routeCode: string;
  pieces: number;
  weightKg: number;
  ratePerKgPaise: number;
  chargeableAmountPaise: number;
  minChargeApplied: boolean;
}

export interface CustomerSnapshot {
  name: string;
  billingAddress: string;
  pan: string;
  gstin: string;
  stateCode: string;
}

export interface Invoice {
  id: string;
  docType: InvoiceDocType;
  parentInvoiceId?: string;
  parentInvoiceNo?: string;
  invoiceNo: string;
  financialYear: string;
  invoiceDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  customerId: string;
  customerSnapshot: CustomerSnapshot;
  rcm: boolean;
  gstRatePct: number;
  routeSummaries: InvoiceRouteSummary[];
  lines: InvoiceLineSnapshot[];
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  paidAmountPaise: number;
  balanceDuePaise: number;
  amountInWords: string;
  status: InvoiceStatus;
  importedOriginalSummaryPaise?: number;
  reconciliationDiscrepancyPaise?: number;
  importedRouteDiscrepancies?: Array<{
    routeCode: string;
    workbookAmountPaise: number;
    computedAmountPaise: number;
  }>;
  notes?: string;
  createdBy: string;
  finalisedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentMode = 'NEFT' | 'RTGS' | 'UPI' | 'Cheque' | 'Cash';

export interface PaymentAllocation {
  invoiceId: string;
  invoiceNo: string;
  amountPaise: number;
}

export interface Payment {
  id: string;
  customerId: string;
  date: string; // YYYY-MM-DD
  amountPaise: number;
  tdsDeductedPaise: number;
  totalSettledPaise: number;
  mode: PaymentMode;
  referenceNo: string;
  allocations: PaymentAllocation[];
  unallocatedPaise: number;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  entityType: 'Customer' | 'RateCard' | 'Shipment' | 'Invoice' | 'Payment' | 'Settings' | 'Route' | 'User';
  entityId: string;
  summary: string;
  timestamp: string;
}
