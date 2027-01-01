import { describe, expect, it } from 'vitest';
import { buildSeedDataset } from '../../services/seedData';
import { computeGstBreakdown, groupShipmentsByRoute, resolveRateForShipment } from '../billing';
import { formatInvoiceNumber, getIndianFinancialYear } from '../dates';
import {
  amountInWordsIndian,
  computeShipmentCharge,
  roundToNearestRupeePaise,
} from '../money';
import { computeGstinChecksumChar, validateGSTIN, validatePAN } from '../validation';

describe('amountInWordsIndian', () => {
  it('formats 1,34,946 rupees in Indian numbering system', () => {
    expect(amountInWordsIndian(13494600)).toBe(
      'One Lakh Thirty-Four Thousand Nine Hundred and Forty-Six Rupees Only'
    );
  });

  it('formats crores, lakhs, and single rupee correctly', () => {
    expect(amountInWordsIndian(100)).toBe('One Rupee Only');
    expect(amountInWordsIndian(10455000)).toBe(
      'One Lakh Four Thousand Five Hundred and Fifty Rupees Only'
    );
    expect(amountInWordsIndian(2050000000)).toBe('Two Crore Five Lakh Rupees Only');
  });
});

describe('computeShipmentCharge (minimum charge)', () => {
  it('applies ₹100 minimum charge for 5 kg at ₹8/kg', () => {
    const res = computeShipmentCharge({
      weightKg: 5,
      ratePerKgPaise: 800,
      minChargePaise: 10000,
    });
    expect(res.computedAmountPaise).toBe(4000);
    expect(res.chargeableAmountPaise).toBe(10000);
    expect(res.minChargeApplied).toBe(true);
  });

  it('applies ₹100 minimum charge for 16 kg at ₹4/kg', () => {
    const res = computeShipmentCharge({
      weightKg: 16,
      ratePerKgPaise: 400,
      minChargePaise: 10000,
    });
    expect(res.computedAmountPaise).toBe(6400);
    expect(res.chargeableAmountPaise).toBe(10000);
    expect(res.minChargeApplied).toBe(true);
  });

  it('bills weight × rate when above minimum charge', () => {
    const res = computeShipmentCharge({
      weightKg: 42,
      ratePerKgPaise: 700,
      minChargePaise: 10000,
    });
    expect(res.chargeableAmountPaise).toBe(29400);
    expect(res.minChargeApplied).toBe(false);
  });
});

describe('computeGstBreakdown', () => {
  it('sets taxes to zero under RCM', () => {
    const res = computeGstBreakdown({
      subtotalPaise: 1000000,
      rcm: true,
      gstRatePct: 5,
      sellerStateCode: '33',
      customerStateCode: '33',
      roundingMode: 'nearest_rupee',
    });
    expect(res.cgstPaise).toBe(0);
    expect(res.sgstPaise).toBe(0);
    expect(res.igstPaise).toBe(0);
    expect(res.grandTotalPaise).toBe(1000000);
    expect(res.taxDeclaration).toContain('reverse charge');
  });

  it('splits CGST+SGST for intra-state (state code 33) when RCM is No', () => {
    const res = computeGstBreakdown({
      subtotalPaise: 1000000,
      rcm: false,
      gstRatePct: 5,
      sellerStateCode: '33',
      customerStateCode: '33',
      roundingMode: 'nearest_rupee',
    });
    expect(res.taxMode).toBe('INTRA_STATE');
    expect(res.cgstPaise).toBe(25000);
    expect(res.sgstPaise).toBe(25000);
    expect(res.igstPaise).toBe(0);
    expect(res.grandTotalPaise).toBe(1050000);
  });

  it('charges IGST for inter-state when RCM is No', () => {
    const res = computeGstBreakdown({
      subtotalPaise: 1000000,
      rcm: false,
      gstRatePct: 5,
      sellerStateCode: '33',
      customerStateCode: '29',
      roundingMode: 'nearest_rupee',
    });
    expect(res.taxMode).toBe('INTER_STATE');
    expect(res.cgstPaise).toBe(0);
    expect(res.sgstPaise).toBe(0);
    expect(res.igstPaise).toBe(50000);
    expect(res.grandTotalPaise).toBe(1050000);
  });
});

describe('rounding', () => {
  it('rounds to nearest rupee and reports round-off delta', () => {
    expect(roundToNearestRupeePaise(10456)).toEqual({
      roundedPaise: 10500,
      roundOffPaise: 44,
    });
    expect(roundToNearestRupeePaise(10440)).toEqual({
      roundedPaise: 10400,
      roundOffPaise: -40,
    });
  });
});

describe('FY calculation & invoice numbering', () => {
  it('computes April-March Indian financial year', () => {
    expect(getIndianFinancialYear('2026-11-30')).toBe('2026-27');
    expect(getIndianFinancialYear('2026-04-01')).toBe('2026-27');
    expect(getIndianFinancialYear('2026-03-31')).toBe('2025-26');
  });

  it('formats sequential invoice numbers', () => {
    expect(
      formatInvoiceNumber({
        prefix: 'AE-',
        seq: 64,
        padding: 2,
        financialYear: '2026-27',
      })
    ).toBe('AE-64/2026-27');
  });
});

describe('PAN & GSTIN validation', () => {
  it('rejects incomplete GLS GSTIN 33OEPR5518J', () => {
    const res = validateGSTIN('33OEPR5518J');
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it('validates GSTIN checksum and embedded PAN', () => {
    const base14 = '33AABCU9603R1Z';
    const check = computeGstinChecksumChar(base14);
    const fullGstin = base14 + check;
    const res = validateGSTIN(fullGstin, {
      expectedStateCode: '33',
      expectedPan: 'AABCU9603R',
    });
    expect(res.valid).toBe(true);
    expect(res.warnings).toHaveLength(0);
  });

  it('warns when GSTIN state code 29 mismatches Chennai address', () => {
    const base14 = '29AABCN1234F1Z';
    const fullGstin = base14 + computeGstinChecksumChar(base14);
    const res = validateGSTIN(fullGstin, {
      expectedStateCode: '33',
      addressHint: 'Guindy, Chennai, Tamil Nadu',
    });
    expect(res.valid).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('validates PAN format', () => {
    expect(validatePAN('AABCU9603R').valid).toBe(true);
    expect(validatePAN('INVALID').valid).toBe(false);
  });
});

describe('route grouping & effective rate resolution', () => {
  it('resolves rate card active on shipment date', () => {
    const cards = [
      { id: '1', customerId: 'c1', routeCode: 'MAA-BLR', ratePerKgPaise: 400, effectiveFrom: '2026-11-01', createdAt: '' },
      { id: '2', customerId: 'c1', routeCode: 'MAA-BLR', ratePerKgPaise: 500, effectiveFrom: '2026-11-16', createdAt: '' },
    ];
    expect(resolveRateForShipment({ customerId: 'c1', routeCode: 'MAA-BLR', date: '2026-11-10', rateCards: cards })?.ratePerKgPaise).toBe(400);
    expect(resolveRateForShipment({ customerId: 'c1', routeCode: 'MAA-BLR', date: '2026-11-20', rateCards: cards })?.ratePerKgPaise).toBe(500);
  });

  it('groups shipments into sorted route summaries', () => {
    const summaries = groupShipmentsByRoute([
      { routeCode: 'MAA-COK', date: '2026-11-02', weightKg: 100, chargeableAmountPaise: 70000 },
      { routeCode: 'COK-MAA', date: '2026-11-05', weightKg: 50, chargeableAmountPaise: 35000 },
      { routeCode: 'MAA-COK', date: '2026-11-20', weightKg: 50, chargeableAmountPaise: 35000 },
    ]);
    expect(summaries).toHaveLength(2);
    expect(summaries[0].routeCode).toBe('COK-MAA');
    expect(summaries[1].amountPaise).toBe(105000);
    expect(summaries[1].dateRangeStart).toBe('2026-11-02');
    expect(summaries[1].dateRangeEnd).toBe('2026-11-20');
  });
});

describe('seeded invoice acceptance checks', () => {
  it('matches Balaji, Bluewings, and reconciliation discrepancies', () => {
    const seed = buildSeedDataset();
    const balajiInv = seed.invoices.find((i) => i.invoiceNo === 'AE-57/2026-27')!;
    expect(balajiInv.lines).toHaveLength(42);
    expect(balajiInv.grandTotalPaise).toBe(13494600);
    expect(balajiInv.amountInWords).toBe(
      'One Lakh Thirty-Four Thousand Nine Hundred and Forty-Six Rupees Only'
    );

    const bwcInv = seed.invoices.find((i) => i.invoiceNo === 'AE-58/2026-27')!;
    expect(bwcInv.grandTotalPaise).toBe(10455000);

    const critInv = seed.invoices.find((i) => i.invoiceNo === 'AE-59/2026-27')!;
    expect(critInv.reconciliationDiscrepancyPaise).not.toBe(0);

    const glsInv = seed.invoices.find((i) => i.invoiceNo === 'AE-60/2026-27')!;
    expect(glsInv.reconciliationDiscrepancyPaise).not.toBe(0);

    const nexusInv = seed.invoices.find((i) => i.invoiceNo === 'AE-62/2026-27')!;
    expect(nexusInv.reconciliationDiscrepancyPaise).not.toBe(0);
  });
});

