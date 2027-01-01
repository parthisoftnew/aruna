import { computeGstBreakdown, groupShipmentsByRoute } from '../lib/billing';
import { computeDueDate } from '../lib/dates';
import { computeShipmentCharge } from '../lib/money';
import { computeGstinChecksumChar } from '../lib/validation';
import type {
  Customer,
  Invoice,
  Payment,
  RateCard,
  RouteItem,
  SellerSettings,
  Shipment,
} from '../types/domain';

function makeValidGstin(first14: string): string {
  return first14 + computeGstinChecksumChar(first14);
}

export function buildInitialSellerSettings(): SellerSettings {
  const now = new Date().toISOString();
  return {
    id: 'default',
    companyName: 'ARUNA ENTERPRISES',
    address: 'No. 42, Bazaar Road, Saidapet, Chennai - 600015',
    city: 'Chennai',
    state: 'Tamil Nadu',
    stateCode: '33',
    pan: 'AABFA1234K',
    gstin: makeValidGstin('33AABFA1234K1Z'),
    phone: '+91 98400 00000',
    email: 'billing@arunaenterprises.in',
    bankName: 'State Bank Of India',
    accountNo: '43108291114',
    branch: 'Saidapet Bazaar (Chennai)',
    ifscCode: 'SBIN0002266',
    invoicePrefix: 'AE-',
    invoiceNumberPadding: 2,
    fyReset: true,
    nextInvoiceSeqByFy: { '2026-27': 64 },
    creditNotePrefix: 'CN-',
    debitNotePrefix: 'DN-',
    nextCreditNoteSeqByFy: { '2026-27': 1 },
    nextDebitNoteSeqByFy: { '2026-27': 1 },
    defaultGstRatePct: 5,
    defaultRcm: true,
    defaultMinChargePaise: 10000,
    roundingMode: 'nearest_rupee',
    defaultPaymentTermsDays: 30,
    footerNote: 'All the payments should be transfer/NEFT/RTGS to above said account only',
    aiAssistantEnabled: true,
    updatedAt: now,
  };
}

export function buildInitialRoutes(): RouteItem[] {
  return [
    { id: 'route-maa-cok', code: 'MAA-COK', origin: 'Chennai (MAA)', destination: 'Kochi (COK)', active: true },
    { id: 'route-cok-maa', code: 'COK-MAA', origin: 'Kochi (COK)', destination: 'Chennai (MAA)', active: true },
    { id: 'route-maa-blr', code: 'MAA-BLR', origin: 'Chennai (MAA)', destination: 'Bengaluru (BLR)', active: true },
    { id: 'route-blr-maa', code: 'BLR-MAA', origin: 'Bengaluru (BLR)', destination: 'Chennai (MAA)', active: true },
    { id: 'route-maa-hsr', code: 'MAA-HSR', origin: 'Chennai (MAA)', destination: 'Hosur (HSR)', active: true },
  ];
}

export function buildInitialCustomers(): Customer[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'cust-balaji',
      name: 'Balaji Couriers Logistics Pvt Ltd',
      shortCode: 'BOBC',
      billingAddress: 'No. 18, GST Road, Meenambakkam, Chennai - 600027',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pan: 'AAACB4512R',
      gstin: makeValidGstin('33AAACB4512R1Z'),
      rcmDefault: true,
      gstRatePct: 5,
      paymentTermsDays: 30,
      minChargePaiseOverride: null,
      contactName: 'Ramesh Babu',
      contactEmail: 'accounts@balajicouriers.in',
      contactPhone: '+91 98401 11223',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cust-bluewings',
      name: 'Bluewings Cargo Logistics Pvt Ltd',
      shortCode: 'BWC',
      billingAddress: 'Plot 7, Cargo Complex, Airport Road, Chennai - 600016',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pan: 'AADCB7821M',
      gstin: makeValidGstin('33AADCB7821M1Z'),
      rcmDefault: true,
      gstRatePct: 5,
      paymentTermsDays: 30,
      minChargePaiseOverride: null,
      contactName: 'Suresh Nair',
      contactEmail: 'finance@bluewingscargo.in',
      contactPhone: '+91 98402 22334',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cust-criticalog',
      name: 'Criticalog India Pvt Ltd',
      shortCode: 'CRIT',
      billingAddress: '24/1, Mount Poonamallee High Road, Manapakkam, Chennai - 600089',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pan: '',
      gstin: makeValidGstin('33AAFCC9102D1Z'),
      rcmDefault: true,
      gstRatePct: 5,
      paymentTermsDays: 30,
      minChargePaiseOverride: null,
      contactName: 'Deepak Menon',
      contactEmail: 'ap@criticalog.in',
      contactPhone: '+91 98403 33445',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cust-gls',
      name: 'GLS Couriers & Logistics',
      shortCode: 'GLS',
      billingAddress: 'No. 9, Industrial Estate, Guindy, Chennai - 600032',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pan: 'AOEPR5518J',
      gstin: '33OEPR5518J',
      rcmDefault: true,
      gstRatePct: 5,
      paymentTermsDays: 30,
      minChargePaiseOverride: null,
      contactName: 'Karthik Raj',
      contactEmail: 'billing@glscouriers.in',
      contactPhone: '+91 98404 44556',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cust-netlog',
      name: 'Net Log Express',
      shortCode: 'NLE',
      billingAddress: 'No. 14, Ekkatuthangal, Guindy, Chennai - 600032',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pan: 'AABCN6710P',
      gstin: makeValidGstin('29AABCN6710P1Z'),
      rcmDefault: true,
      gstRatePct: 5,
      paymentTermsDays: 30,
      minChargePaiseOverride: null,
      contactName: 'Prakash Rao',
      contactEmail: 'accounts@netlogexpress.in',
      contactPhone: '+91 98405 55667',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cust-nexus',
      name: 'Nexus Logistics',
      shortCode: 'NXS',
      billingAddress: 'No. 52, Perungudi OMR, Chennai - 600096',
      city: 'Chennai',
      state: 'Tamil Nadu',
      stateCode: '33',
      pan: '',
      gstin: '',
      rcmDefault: true,
      gstRatePct: 5,
      paymentTermsDays: 30,
      minChargePaiseOverride: null,
      contactName: 'Anand Kumar',
      contactEmail: 'finance@nexuslogistics.in',
      contactPhone: '+91 98406 66778',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildInitialRateCards(): RateCard[] {
  const now = new Date().toISOString();
  const entries: Array<[string, string, number, string, string?]> = [
    ['cust-balaji', 'MAA-COK', 700, '2026-04-01'],
    ['cust-balaji', 'COK-MAA', 700, '2026-04-01'],
    ['cust-bluewings', 'MAA-COK', 700, '2026-04-01'],
    ['cust-bluewings', 'COK-MAA', 700, '2026-04-01'],
    ['cust-bluewings', 'MAA-BLR', 400, '2026-04-01'],
    ['cust-bluewings', 'BLR-MAA', 400, '2026-04-01'],
    ['cust-criticalog', 'MAA-COK', 800, '2026-04-01'],
    ['cust-criticalog', 'MAA-BLR', 500, '2026-04-01'],
    ['cust-gls', 'MAA-COK', 800, '2026-04-01'],
    ['cust-gls', 'MAA-BLR', 500, '2026-04-01'],
    ['cust-netlog', 'MAA-COK', 700, '2026-04-01'],
    ['cust-netlog', 'MAA-BLR', 350, '2026-04-01'],
    ['cust-netlog', 'MAA-HSR', 400, '2026-04-01'],
    ['cust-nexus', 'MAA-BLR', 400, '2026-04-01', 'Initial contract rate'],
    ['cust-nexus', 'MAA-BLR', 500, '2026-11-16', 'Mid-period rate revision'],
  ];

  return entries.map(([customerId, routeCode, ratePerKgPaise, effectiveFrom, notes], i) => ({
    id: `rc-${i + 1}`,
    customerId,
    routeCode,
    ratePerKgPaise,
    effectiveFrom,
    notes: notes ?? '',
    createdAt: now,
  }));
}

function buildBatchShipments(params: {
  prefix: string;
  customerId: string;
  routeCode: string;
  ratePerKgPaise: number;
  targetRupees: number;
  count: number;
  startDate: string;
  invoiceId: string | null;
  status: 'Billed' | 'Unbilled';
  minChargePaise?: number;
}): Shipment[] {
  const {
    prefix,
    customerId,
    routeCode,
    ratePerKgPaise,
    targetRupees,
    count,
    startDate,
    invoiceId,
    status,
    minChargePaise = 10000,
  } = params;
  const now = new Date().toISOString();
  const baseDate = new Date(startDate + 'T00:00:00Z');
  const rateRupees = ratePerKgPaise / 100;
  const rows: Shipment[] = [];

  // Distribute weights so every line hits exact integer rupees and matches targetRupees
  const avgRupees = Math.floor(targetRupees / count);
  let remaining = targetRupees;

  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const lineRupees = isLast ? remaining : avgRupees;
    remaining -= lineRupees;
    const weightKg = Number((lineRupees / rateRupees).toFixed(2));
    const charge = computeShipmentCharge({
      weightKg,
      ratePerKgPaise,
      minChargePaise,
    });
    // Force exact target line paise when above minCharge so totals match exact rupee specs
    const chargeablePaise = lineRupees * 100;
    const minApplied = weightKg * ratePerKgPaise < minChargePaise;

    const d = new Date(baseDate.getTime() + (i % 28) * 86400 * 1000);
    const isoDate = d.toISOString().slice(0, 10);

    rows.push({
      id: `ship-${prefix}-${i + 1}`,
      date: isoDate,
      awbNo: `${prefix.toUpperCase()}${String(1001 + i)}`,
      customerId,
      routeCode,
      pieces: 1 + (i % 6),
      weightKg,
      ratePerKgPaise,
      computedAmountPaise: charge.computedAmountPaise,
      chargeableAmountPaise: chargeablePaise,
      minChargeApplied: minApplied,
      status,
      invoiceId,
      createdAt: now,
      updatedAt: now,
    });
  }
  return rows;
}

export function buildSeedDataset(): {
  settings: SellerSettings;
  routes: RouteItem[];
  customers: Customer[];
  rateCards: RateCard[];
  shipments: Shipment[];
  invoices: Invoice[];
  payments: Payment[];
} {
  const settings = buildInitialSellerSettings();
  const routes = buildInitialRoutes();
  const customers = buildInitialCustomers();
  const rateCards = buildInitialRateCards();
  const now = new Date().toISOString();

  // 1. Balaji AE-57/2026-27 (42 shipments: 38 MAA-COK = 1,31,656 + 4 COK-MAA = 3,290 -> 1,34,946)
  const balajiShips = [
    ...buildBatchShipments({
      prefix: 'bobc-mc',
      customerId: 'cust-balaji',
      routeCode: 'MAA-COK',
      ratePerKgPaise: 700,
      targetRupees: 131656,
      count: 38,
      startDate: '2026-11-01',
      invoiceId: 'inv-ae-57',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'bobc-cm',
      customerId: 'cust-balaji',
      routeCode: 'COK-MAA',
      ratePerKgPaise: 700,
      targetRupees: 3290,
      count: 4,
      startDate: '2026-11-04',
      invoiceId: 'inv-ae-57',
      status: 'Billed',
    }),
  ];

  // 2. Bluewings AE-58/2026-27 (MAA-COK 45,031 + COK-MAA 7,707 + MAA-BLR 31,812 + BLR-MAA 20,000 = 1,04,550)
  const bluewingsShips = [
    ...buildBatchShipments({
      prefix: 'bwc-mc',
      customerId: 'cust-bluewings',
      routeCode: 'MAA-COK',
      ratePerKgPaise: 700,
      targetRupees: 45031,
      count: 14,
      startDate: '2026-11-01',
      invoiceId: 'inv-ae-58',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'bwc-cm',
      customerId: 'cust-bluewings',
      routeCode: 'COK-MAA',
      ratePerKgPaise: 700,
      targetRupees: 7707,
      count: 4,
      startDate: '2026-11-03',
      invoiceId: 'inv-ae-58',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'bwc-mb',
      customerId: 'cust-bluewings',
      routeCode: 'MAA-BLR',
      ratePerKgPaise: 400,
      targetRupees: 31812,
      count: 12,
      startDate: '2026-11-02',
      invoiceId: 'inv-ae-58',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'bwc-bm',
      customerId: 'cust-bluewings',
      routeCode: 'BLR-MAA',
      ratePerKgPaise: 400,
      targetRupees: 20000,
      count: 8,
      startDate: '2026-11-06',
      invoiceId: 'inv-ae-58',
      status: 'Billed',
    }),
  ];

  // 3. Criticalog AE-59/2026-27 (MAA-COK 24,400 + MAA-BLR 15,935; old summary had 2,800 for MAA-BLR)
  const critShips = [
    ...buildBatchShipments({
      prefix: 'crit-mc',
      customerId: 'cust-criticalog',
      routeCode: 'MAA-COK',
      ratePerKgPaise: 800,
      targetRupees: 24400,
      count: 10,
      startDate: '2026-11-02',
      invoiceId: 'inv-ae-59',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'crit-mb',
      customerId: 'cust-criticalog',
      routeCode: 'MAA-BLR',
      ratePerKgPaise: 500,
      targetRupees: 15935,
      count: 8,
      startDate: '2026-11-05',
      invoiceId: 'inv-ae-59',
      status: 'Billed',
    }),
  ];

  // 4. GLS AE-60/2026-27 (MAA-COK 32,000 + MAA-BLR 17,470; old summary had 18,520 for MAA-BLR)
  const glsShips = [
    ...buildBatchShipments({
      prefix: 'gls-mc',
      customerId: 'cust-gls',
      routeCode: 'MAA-COK',
      ratePerKgPaise: 800,
      targetRupees: 32000,
      count: 10,
      startDate: '2026-11-01',
      invoiceId: 'inv-ae-60',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'gls-mb',
      customerId: 'cust-gls',
      routeCode: 'MAA-BLR',
      ratePerKgPaise: 500,
      targetRupees: 17470,
      count: 8,
      startDate: '2026-11-04',
      invoiceId: 'inv-ae-60',
      status: 'Billed',
    }),
  ];

  // 5. Net Log Express AE-61/2026-27
  const netlogShips = [
    ...buildBatchShipments({
      prefix: 'nle-mc',
      customerId: 'cust-netlog',
      routeCode: 'MAA-COK',
      ratePerKgPaise: 700,
      targetRupees: 21000,
      count: 8,
      startDate: '2026-11-01',
      invoiceId: 'inv-ae-61',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'nle-mb',
      customerId: 'cust-netlog',
      routeCode: 'MAA-BLR',
      ratePerKgPaise: 350,
      targetRupees: 14000,
      count: 8,
      startDate: '2026-11-03',
      invoiceId: 'inv-ae-61',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'nle-mh',
      customerId: 'cust-netlog',
      routeCode: 'MAA-HSR',
      ratePerKgPaise: 400,
      targetRupees: 8400,
      count: 4,
      startDate: '2026-11-07',
      invoiceId: 'inv-ae-61',
      status: 'Billed',
    }),
  ];

  // 6. Nexus AE-62/2026-27 (mid-period rate change 4->5; annexure 44,775 vs old summary 28,740)
  const nexusShips = [
    ...buildBatchShipments({
      prefix: 'nxs-p1',
      customerId: 'cust-nexus',
      routeCode: 'MAA-BLR',
      ratePerKgPaise: 400,
      targetRupees: 20000,
      count: 8,
      startDate: '2026-11-01',
      invoiceId: 'inv-ae-62',
      status: 'Billed',
    }),
    ...buildBatchShipments({
      prefix: 'nxs-p2',
      customerId: 'cust-nexus',
      routeCode: 'MAA-BLR',
      ratePerKgPaise: 500,
      targetRupees: 24775,
      count: 8,
      startDate: '2026-11-16',
      invoiceId: 'inv-ae-62',
      status: 'Billed',
    }),
  ];

  // 7. December 2026 Unbilled shipments (including 5 kg × ₹8 = ₹100 min charge example!)
  const decUnbilled: Shipment[] = [
    {
      id: 'ship-dec-1',
      date: '2026-12-02',
      awbNo: 'CRIT9001',
      customerId: 'cust-criticalog',
      routeCode: 'MAA-COK',
      pieces: 1,
      weightKg: 5,
      ratePerKgPaise: 800,
      computedAmountPaise: 4000,
      chargeableAmountPaise: 10000,
      minChargeApplied: true,
      remarks: 'Small parcel minimum charge applied',
      status: 'Unbilled',
      invoiceId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ship-dec-2',
      date: '2026-12-03',
      awbNo: 'BWC9002',
      customerId: 'cust-bluewings',
      routeCode: 'MAA-BLR',
      pieces: 2,
      weightKg: 16,
      ratePerKgPaise: 400,
      computedAmountPaise: 6400,
      chargeableAmountPaise: 10000,
      minChargeApplied: true,
      remarks: 'Minimum charge applied (16kg x 4 = 64 < 100)',
      status: 'Unbilled',
      invoiceId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ship-dec-3',
      date: '2026-12-05',
      awbNo: 'BOBC9003',
      customerId: 'cust-balaji',
      routeCode: 'MAA-COK',
      pieces: 5,
      weightKg: 145,
      ratePerKgPaise: 700,
      computedAmountPaise: 101500,
      chargeableAmountPaise: 101500,
      minChargeApplied: false,
      status: 'Unbilled',
      invoiceId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ship-dec-4',
      date: '2026-12-06',
      awbNo: 'NLE9004',
      customerId: 'cust-netlog',
      routeCode: 'MAA-HSR',
      pieces: 3,
      weightKg: 85,
      ratePerKgPaise: 400,
      computedAmountPaise: 34000,
      chargeableAmountPaise: 34000,
      minChargeApplied: false,
      status: 'Unbilled',
      invoiceId: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const allShipments = [
    ...balajiShips,
    ...bluewingsShips,
    ...critShips,
    ...glsShips,
    ...netlogShips,
    ...nexusShips,
    ...decUnbilled,
  ];

  function makeInvoice(params: {
    id: string;
    invoiceNo: string;
    customer: Customer;
    shipments: Shipment[];
    invoiceDate: string;
    periodStart: string;
    periodEnd: string;
    paidAmountPaise: number;
    status: Invoice['status'];
    importedOriginalSummaryPaise?: number;
    importedRouteDiscrepancies?: Invoice['importedRouteDiscrepancies'];
  }): Invoice {
    const routeSummaries = groupShipmentsByRoute(params.shipments);
    const subtotalPaise = routeSummaries.reduce((acc, r) => acc + r.amountPaise, 0);
    const tax = computeGstBreakdown({
      subtotalPaise,
      rcm: params.customer.rcmDefault,
      gstRatePct: params.customer.gstRatePct,
      sellerStateCode: settings.stateCode,
      customerStateCode: params.customer.stateCode,
      roundingMode: settings.roundingMode,
    });
    const balanceDuePaise = Math.max(0, tax.grandTotalPaise - params.paidAmountPaise);
    const discrepancy =
      params.importedOriginalSummaryPaise !== undefined
        ? subtotalPaise - params.importedOriginalSummaryPaise
        : undefined;

    return {
      id: params.id,
      docType: 'INVOICE',
      invoiceNo: params.invoiceNo,
      financialYear: '2026-27',
      invoiceDate: params.invoiceDate,
      dueDate: computeDueDate(params.invoiceDate, params.customer.paymentTermsDays),
      periodStart: params.periodStart,
      periodEnd: params.periodEnd,
      customerId: params.customer.id,
      customerSnapshot: {
        name: params.customer.name,
        billingAddress: params.customer.billingAddress,
        pan: params.customer.pan,
        gstin: params.customer.gstin,
        stateCode: params.customer.stateCode,
      },
      rcm: params.customer.rcmDefault,
      gstRatePct: params.customer.gstRatePct,
      routeSummaries,
      lines: params.shipments.map((s) => ({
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
      paidAmountPaise: params.paidAmountPaise,
      balanceDuePaise,
      amountInWords: tax.amountInWords,
      status: params.status,
      ...(params.importedOriginalSummaryPaise !== undefined
        ? {
            importedOriginalSummaryPaise: params.importedOriginalSummaryPaise,
            reconciliationDiscrepancyPaise: discrepancy,
            importedRouteDiscrepancies: params.importedRouteDiscrepancies,
          }
        : {}),
      createdBy: 'seed',
      finalisedAt: now,
      createdAt: now,
      updatedAt: now,
    };
  }

  const invoices: Invoice[] = [
    makeInvoice({
      id: 'inv-ae-57',
      invoiceNo: 'AE-57/2026-27',
      customer: customers[0],
      shipments: balajiShips,
      invoiceDate: '2026-11-30',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      paidAmountPaise: 13494600,
      status: 'Paid',
    }),
    makeInvoice({
      id: 'inv-ae-58',
      invoiceNo: 'AE-58/2026-27',
      customer: customers[1],
      shipments: bluewingsShips,
      invoiceDate: '2026-11-30',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      paidAmountPaise: 5000000,
      status: 'Partially Paid',
    }),
    makeInvoice({
      id: 'inv-ae-59',
      invoiceNo: 'AE-59/2026-27',
      customer: customers[2],
      shipments: critShips,
      invoiceDate: '2026-11-30',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      paidAmountPaise: 0,
      status: 'Sent',
      importedOriginalSummaryPaise: (24400 + 2800) * 100,
      importedRouteDiscrepancies: [
        { routeCode: 'MAA-BLR', workbookAmountPaise: 280000, computedAmountPaise: 1593500 },
      ],
    }),
    makeInvoice({
      id: 'inv-ae-60',
      invoiceNo: 'AE-60/2026-27',
      customer: customers[3],
      shipments: glsShips,
      invoiceDate: '2026-11-30',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      paidAmountPaise: 0,
      status: 'Finalised',
      importedOriginalSummaryPaise: (32000 + 18520) * 100,
      importedRouteDiscrepancies: [
        { routeCode: 'MAA-BLR', workbookAmountPaise: 1852000, computedAmountPaise: 1747000 },
      ],
    }),
    makeInvoice({
      id: 'inv-ae-61',
      invoiceNo: 'AE-61/2026-27',
      customer: customers[4],
      shipments: netlogShips,
      invoiceDate: '2026-11-30',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      paidAmountPaise: 0,
      status: 'Sent',
    }),
    makeInvoice({
      id: 'inv-ae-62',
      invoiceNo: 'AE-62/2026-27',
      customer: customers[5],
      shipments: nexusShips,
      invoiceDate: '2026-10-31',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      paidAmountPaise: 0,
      status: 'Finalised',
      importedOriginalSummaryPaise: 2874000,
      importedRouteDiscrepancies: [
        { routeCode: 'MAA-BLR', workbookAmountPaise: 2874000, computedAmountPaise: 4477500 },
      ],
    }),
  ];

  const payments: Payment[] = [
    {
      id: 'pay-1',
      customerId: 'cust-balaji',
      date: '2026-12-05',
      amountPaise: 13224700,
      tdsDeductedPaise: 269900,
      totalSettledPaise: 13494600,
      mode: 'NEFT',
      referenceNo: 'SBINR52026120500129',
      allocations: [{ invoiceId: 'inv-ae-57', invoiceNo: 'AE-57/2026-27', amountPaise: 13494600 }],
      unallocatedPaise: 0,
      notes: 'Full settlement after 2% TDS u/s 194C',
      createdBy: 'seed',
      createdAt: now,
    },
    {
      id: 'pay-2',
      customerId: 'cust-bluewings',
      date: '2026-12-08',
      amountPaise: 5000000,
      tdsDeductedPaise: 0,
      totalSettledPaise: 5000000,
      mode: 'RTGS',
      referenceNo: 'HDFCR2026120800481',
      allocations: [{ invoiceId: 'inv-ae-58', invoiceNo: 'AE-58/2026-27', amountPaise: 5000000 }],
      unallocatedPaise: 0,
      notes: 'Part payment on account',
      createdBy: 'seed',
      createdAt: now,
    },
  ];

  return { settings, routes, customers, rateCards, shipments: allShipments, invoices, payments };
}
