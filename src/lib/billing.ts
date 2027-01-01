import type {
  InvoiceLineSnapshot,
  InvoiceRouteSummary,
  RateCard,
  Shipment,
} from '../types/domain';
import { amountInWordsIndian, roundToNearestRupeePaise } from './money';

export interface GstCalculationResult {
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  taxMode: 'RCM' | 'INTRA_STATE' | 'INTER_STATE';
  taxDeclaration: string;
  amountInWords: string;
}

export function computeGstBreakdown(params: {
  subtotalPaise: number;
  rcm: boolean;
  gstRatePct: number;
  sellerStateCode: string;
  customerStateCode: string;
  roundingMode: 'nearest_rupee' | 'none';
}): GstCalculationResult {
  const {
    subtotalPaise,
    rcm,
    gstRatePct,
    sellerStateCode,
    customerStateCode,
    roundingMode,
  } = params;

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  let taxMode: GstCalculationResult['taxMode'] = 'RCM';
  let taxDeclaration = 'GST payable under reverse charge by recipient';

  if (!rcm && gstRatePct > 0) {
    const sellerCode = sellerStateCode.trim().padStart(2, '0');
    const custCode = customerStateCode.trim().padStart(2, '0');
    if (sellerCode && custCode && sellerCode === custCode) {
      taxMode = 'INTRA_STATE';
      const halfRate = gstRatePct / 2;
      cgstPaise = Math.round((subtotalPaise * halfRate) / 100);
      sgstPaise = Math.round((subtotalPaise * halfRate) / 100);
      taxDeclaration = `CGST @ ${halfRate}% + SGST @ ${halfRate}%`;
    } else {
      taxMode = 'INTER_STATE';
      igstPaise = Math.round((subtotalPaise * gstRatePct) / 100);
      taxDeclaration = `IGST @ ${gstRatePct}%`;
    }
  }

  const rawTotal = subtotalPaise + cgstPaise + sgstPaise + igstPaise;
  let roundOffPaise = 0;
  let grandTotalPaise = rawTotal;

  if (roundingMode === 'nearest_rupee') {
    const rounded = roundToNearestRupeePaise(rawTotal);
    roundOffPaise = rounded.roundOffPaise;
    grandTotalPaise = rounded.roundedPaise;
  }

  return {
    subtotalPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    roundOffPaise,
    grandTotalPaise,
    taxMode,
    taxDeclaration,
    amountInWords: amountInWordsIndian(grandTotalPaise),
  };
}

export function groupShipmentsByRoute(
  lines: Array<Pick<Shipment | InvoiceLineSnapshot, 'routeCode' | 'date' | 'weightKg' | 'chargeableAmountPaise'>>
): InvoiceRouteSummary[] {
  const map = new Map<string, InvoiceRouteSummary>();
  for (const line of lines) {
    const code = line.routeCode.trim().toUpperCase();
    const existing = map.get(code);
    if (!existing) {
      map.set(code, {
        routeCode: code,
        dateRangeStart: line.date,
        dateRangeEnd: line.date,
        shipmentCount: 1,
        totalWeightKg: Number(line.weightKg.toFixed(3)),
        amountPaise: line.chargeableAmountPaise,
      });
    } else {
      if (line.date < existing.dateRangeStart) existing.dateRangeStart = line.date;
      if (line.date > existing.dateRangeEnd) existing.dateRangeEnd = line.date;
      existing.shipmentCount += 1;
      existing.totalWeightKg = Number((existing.totalWeightKg + line.weightKg).toFixed(3));
      existing.amountPaise += line.chargeableAmountPaise;
    }
  }

  return Array.from(map.values()).sort((a, b) => a.routeCode.localeCompare(b.routeCode));
}

export function resolveRateForShipment(params: {
  customerId: string;
  routeCode: string;
  date: string;
  rateCards: RateCard[];
}): RateCard | null {
  const { customerId, routeCode, date, rateCards } = params;
  const targetRoute = routeCode.trim().toUpperCase();
  const candidates = rateCards
    .filter(
      (rc) =>
        rc.customerId === customerId &&
        rc.routeCode.trim().toUpperCase() === targetRoute &&
        rc.effectiveFrom <= date
    )
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

  if (candidates.length > 0) return candidates[0];

  // Fallback to earliest future rate card if none <= date
  const fallback = rateCards
    .filter(
      (rc) =>
        rc.customerId === customerId &&
        rc.routeCode.trim().toUpperCase() === targetRoute
    )
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  return fallback[0] ?? null;
}
