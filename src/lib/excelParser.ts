import * as XLSX from 'xlsx';
import type { Customer, Invoice, SellerSettings, Shipment } from '../types/domain';
import { formatDateIN, isDateInPeriod, parseDateToISO } from './dates';
import { computeShipmentCharge, fromPaise, toPaise } from './money';
import { validateGSTIN, validatePAN } from './validation';

export interface ParsedWorkbookRow {
  rowIndex: number;
  dateIso: string;
  awbNo: string;
  routeCode: string;
  pieces: number;
  weightKg: number;
  rateRupees: number;
  workbookAmountRupees: number;
  computedAmountRupees: number;
  minChargeApplied: boolean;
  errors: string[];
  warnings: string[];
}

export interface ParsedArunaWorkbook {
  fileName: string;
  isArunaFormat: boolean;
  customerName: string;
  billingAddress: string;
  pan: string;
  gstin: string;
  stateCode: string;
  invoiceNo: string;
  invoiceDateIso: string;
  periodStartIso: string;
  periodEndIso: string;
  rcm: boolean;
  summaryRows: Array<{ routeCode: string; dateRange: string; amountRupees: number }>;
  summaryTotalRupees: number;
  annexureTotalRupees: number;
  discrepancyRupees: number;
  customerWarnings: string[];
  customerErrors: string[];
  rows: ParsedWorkbookRow[];
}

function cellStr(grid: unknown[][], r: number, c: number): string {
  const row = grid[r];
  if (!row) return '';
  const val = row[c];
  return val == null ? '' : String(val).trim();
}

function cellNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/[₹,\s]/g, '')
    .trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parsePeriodRange(text: string): { start: string; end: string } {
  const matches = text.match(/\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/g);
  if (matches && matches.length >= 2) {
    const start = parseDateToISO(matches[0]) || '';
    const end = parseDateToISO(matches[1]) || '';
    return { start, end };
  }
  return { start: '', end: '' };
}

export function extractRawSheetGrid(buffer: ArrayBuffer): {
  sheetName: string;
  grid: unknown[][];
} {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    raw: true,
  });
  return { sheetName, grid };
}

export function parseArunaWorkbook(params: {
  buffer: ArrayBuffer;
  fileName: string;
  existingShipments: Shipment[];
  customers: Customer[];
  minChargePaise: number;
}): ParsedArunaWorkbook {
  const { buffer, fileName, existingShipments, customers, minChargePaise } = params;
  const { grid } = extractRawSheetGrid(buffer);

  // Locate Annexure header row (typically around row 46, index 45, or scan all rows)
  let annexureHeaderIdx = -1;
  let colMap = {
    date: 0,
    awb: 1,
    route: 2,
    pieces: 3,
    weight: 4,
    rate: 5,
    amount: 6,
  };

  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] || [];
    const joined = row.map((v) => String(v ?? '').toLowerCase().trim()).join('|');
    if (joined.includes('awb') && (joined.includes('destination') || joined.includes('route')) && joined.includes('weight')) {
      annexureHeaderIdx = r;
      row.forEach((cell, cIdx) => {
        const txt = String(cell ?? '').toLowerCase().trim();
        if (txt === 'date' || txt.includes('ship date')) colMap.date = cIdx;
        else if (txt.includes('awb')) colMap.awb = cIdx;
        else if (txt.includes('destination') || txt.includes('route')) colMap.route = cIdx;
        else if (txt.includes('pice') || txt.includes('piece') || txt.includes('pcs')) colMap.pieces = cIdx;
        else if (txt.includes('weight')) colMap.weight = cIdx;
        else if (txt.includes('rate')) colMap.rate = cIdx;
        else if (txt.includes('chargeable') || txt.includes('amount')) colMap.amount = cIdx;
      });
      break;
    }
  }

  const isArunaFormat = annexureHeaderIdx >= 0;

  // Scan top block (rows 0..annexureHeaderIdx) for customer metadata, invoice meta, and summary table
  let customerName = '';
  const addrLines: string[] = [];
  let pan = '';
  let gstin = '';
  let stateCode = '';
  let invoiceNo = '';
  let invoiceDateIso = '';
  let periodStartIso = '';
  let periodEndIso = '';
  let rcm = true;
  const summaryRows: Array<{ routeCode: string; dateRange: string; amountRupees: number }> = [];
  let summaryTotalRupees = 0;

  const scanLimit = annexureHeaderIdx > 0 ? annexureHeaderIdx : Math.min(grid.length, 45);
  for (let r = 0; r < scanLimit; r++) {
    const row = grid[r] || [];
    const rowText = row.map((v) => String(v ?? '').trim()).filter(Boolean).join(' ');
    const lower = rowText.toLowerCase();

    // Billing block rows 8..16 (1-indexed 9..17)
    if (r >= 7 && r <= 17) {
      const colA = cellStr(grid, r, 0);
      const colB = cellStr(grid, r, 1);
      const leftText = colA || colB;
      if (leftText && !leftText.toLowerCase().includes('billing address') && !leftText.toLowerCase().includes('invoice')) {
        if (leftText.toLowerCase().includes('pan')) {
          const m = leftText.match(/[A-Z]{5}[0-9]{4}[A-Z]/i);
          if (m) pan = m[0].toUpperCase();
        } else if (leftText.toLowerCase().includes('gst')) {
          const m = leftText.replace(/gstin|gst|no|:|-/gi, '').trim();
          if (m) gstin = m.toUpperCase();
        } else if (leftText.toLowerCase().includes('state')) {
          const m = leftText.match(/\d{2}/);
          if (m) stateCode = m[0];
        } else if (!customerName) {
          customerName = leftText;
        } else {
          addrLines.push(leftText);
        }
      }
    }

    // Invoice metadata in col C/D/E
    for (let c = 2; c < Math.min(row.length, 7); c++) {
      const cell = cellStr(grid, r, c);
      const cellLow = cell.toLowerCase();
      const nextVal = cellStr(grid, r, c + 1);
      if (cellLow.includes('invoice no')) {
        invoiceNo = nextVal || cell.replace(/invoice no[:\s-]*/i, '').trim();
      } else if (cellLow.includes('invoice date') || cellLow === 'date') {
        const parsed = parseDateToISO(row[c + 1] as string | number) || parseDateToISO(cell.replace(/invoice date[:\s-]*/i, ''));
        if (parsed) invoiceDateIso = parsed;
      } else if (cellLow.includes('period')) {
        const rng = parsePeriodRange(nextVal || cell);
        if (rng.start) periodStartIso = rng.start;
        if (rng.end) periodEndIso = rng.end;
      } else if (cellLow.includes('rcm')) {
        rcm = !(nextVal || cell).toLowerCase().includes('no');
      } else if (cellLow.includes('pan') && !pan) {
        const m = (nextVal || cell).match(/[A-Z]{5}[0-9]{4}[A-Z]/i);
        if (m) pan = m[0].toUpperCase();
      } else if (cellLow.includes('gst') && !gstin) {
        const m = (nextVal || cell).replace(/gstin|gst|no|:|-/gi, '').trim();
        if (m) gstin = m.toUpperCase();
      } else if (cellLow.includes('state code') && !stateCode) {
        const m = (nextVal || cell).match(/\d{2}/);
        if (m) stateCode = m[0];
      }
    }

    // Also inspect col D directly if it carries standalone invoice no like AE-57/2026-27
    const colD = cellStr(grid, r, 3);
    if (!invoiceNo && /^(AE-)?\d+\/\d{4}-\d{2}$/i.test(colD)) {
      invoiceNo = colD;
    }

    // Summary route rows (e.g., Date range | MAA-COK | 131656)
    const routeMatch = rowText.match(/\b([A-Z]{3}-[A-Z]{3})\b/);
    if (routeMatch && !lower.includes('awb')) {
      const nums = row.map(cellNum).filter((n) => n > 0);
      if (nums.length > 0) {
        summaryRows.push({
          routeCode: routeMatch[1],
          dateRange: cellStr(grid, r, 0) || cellStr(grid, r, 1),
          amountRupees: nums[nums.length - 1],
        });
      }
    }
    if (lower.includes('total invoice amount') || lower.includes('total invocie amount') || lower.includes('grand total')) {
      const nums = row.map(cellNum).filter((n) => n > 0);
      if (nums.length > 0) summaryTotalRupees = nums[nums.length - 1];
    }
  }

  if (summaryTotalRupees === 0 && summaryRows.length > 0) {
    summaryTotalRupees = summaryRows.reduce((acc, r) => acc + r.amountRupees, 0);
  }

  const billingAddress = addrLines.join(', ');
  const matchedCustomer = customers.find(
    (c) =>
      c.name.toLowerCase() === customerName.toLowerCase() ||
      (customerName && c.name.toLowerCase().includes(customerName.toLowerCase().split(' ')[0]))
  );
  const effectiveMinCharge = matchedCustomer?.minChargePaiseOverride ?? minChargePaise;

  // Validate customer GSTIN & PAN
  const customerWarnings: string[] = [];
  const customerErrors: string[] = [];
  if (gstin) {
    const gstCheck = validateGSTIN(gstin, {
      expectedStateCode: stateCode,
      expectedPan: pan,
      addressHint: billingAddress,
    });
    customerErrors.push(...gstCheck.errors);
    customerWarnings.push(...gstCheck.warnings);
  } else {
    customerWarnings.push('Customer GSTIN is blank in workbook.');
  }
  if (pan) {
    const panCheck = validatePAN(pan);
    if (!panCheck.valid && panCheck.error) customerErrors.push(panCheck.error);
  } else {
    customerWarnings.push('Customer PAN is blank in workbook.');
  }

  // Parse Annexure lines
  const rows: ParsedWorkbookRow[] = [];
  const seenAwbsInFile = new Set<string>();
  const existingCustomerAwbs = new Set(
    existingShipments
      .filter((s) => (matchedCustomer ? s.customerId === matchedCustomer.id : false))
      .map((s) => s.awbNo.trim().toUpperCase())
  );
  const existingAllAwbs = new Set(existingShipments.map((s) => s.awbNo.trim().toUpperCase()));

  const startRow = annexureHeaderIdx >= 0 ? annexureHeaderIdx + 1 : 0;
  for (let r = startRow; r < grid.length; r++) {
    const row = grid[r] || [];
    const awbNo = cellStr(grid, r, colMap.awb);
    const routeCode = cellStr(grid, r, colMap.route).toUpperCase();
    const rawDate = row[colMap.date];
    const dateIso = parseDateToISO(rawDate as string | number) || '';
    const pieces = Math.round(cellNum(row[colMap.pieces]));
    const weightKg = cellNum(row[colMap.weight]);
    const rateRupees = cellNum(row[colMap.rate]);
    const workbookAmountRupees = cellNum(row[colMap.amount]);

    // Stop or skip blank / total footer rows
    const joined = row.map((v) => String(v ?? '').toLowerCase()).join(' ');
    if (!awbNo && !routeCode && weightKg === 0) continue;
    if (joined.includes('total') && !awbNo) continue;
    if (!awbNo) continue;

    const ratePerKgPaise = toPaise(rateRupees);
    const charge = computeShipmentCharge({
      weightKg,
      ratePerKgPaise,
      minChargePaise: effectiveMinCharge,
    });
    const computedAmountRupees = fromPaise(charge.chargeableAmountPaise);

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!dateIso) errors.push('Invalid or missing shipment date');
    if (weightKg <= 0) errors.push('Missing or zero weight');
    if (rateRupees <= 0) warnings.push('Rate is zero or missing');
    if (!routeCode) errors.push('Missing destination/route');

    const awbUpper = awbNo.trim().toUpperCase();
    if (seenAwbsInFile.has(awbUpper)) {
      errors.push(`Duplicate AWB ${awbUpper} inside this file`);
    }
    seenAwbsInFile.add(awbUpper);

    if (existingCustomerAwbs.has(awbUpper)) {
      errors.push(`AWB ${awbUpper} already exists for this customer`);
    } else if (existingAllAwbs.has(awbUpper)) {
      warnings.push(`AWB ${awbUpper} exists on another customer`);
    }

    if (periodStartIso && periodEndIso && dateIso && !isDateInPeriod(dateIso, periodStartIso, periodEndIso)) {
      warnings.push(`Date ${formatDateIN(dateIso)} is outside billing period`);
    }

    if (
      workbookAmountRupees > 0 &&
      computedAmountRupees > 0 &&
      Math.abs(workbookAmountRupees - computedAmountRupees) > 1
    ) {
      warnings.push(
        `Workbook amount ₹${workbookAmountRupees} differs from computed ₹${computedAmountRupees}`
      );
    }

    rows.push({
      rowIndex: r + 1,
      dateIso,
      awbNo,
      routeCode,
      pieces: pieces || 1,
      weightKg,
      rateRupees,
      workbookAmountRupees,
      computedAmountRupees,
      minChargeApplied: charge.minChargeApplied,
      errors,
      warnings,
    });
  }

  const annexureTotalRupees = rows.reduce((acc, r) => acc + (r.computedAmountRupees || r.workbookAmountRupees), 0);
  const discrepancyRupees =
    summaryTotalRupees > 0 ? Math.round((annexureTotalRupees - summaryTotalRupees) * 100) / 100 : 0;

  return {
    fileName,
    isArunaFormat,
    customerName,
    billingAddress,
    pan,
    gstin,
    stateCode,
    invoiceNo,
    invoiceDateIso: invoiceDateIso || new Date().toISOString().slice(0, 10),
    periodStartIso,
    periodEndIso,
    rcm,
    summaryRows,
    summaryTotalRupees,
    annexureTotalRupees,
    discrepancyRupees,
    customerWarnings,
    customerErrors,
    rows,
  };
}

export function downloadShipmentTemplateXlsx() {
  const wb = XLSX.utils.book_new();
  const rows = [
    ['Date', 'AWB No', 'Destination', 'No. of Pieces', 'Weight (kg)', 'Rate (₹/kg)', 'Chargeable Amount', 'Remarks'],
    ['02-12-2026', 'AWB10001', 'MAA-COK', 2, 25, 7, 175, 'Standard air freight'],
    ['03-12-2026', 'AWB10002', 'MAA-BLR', 1, 5, 8, 100, 'Min charge ₹100 applied'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Shipments');
  XLSX.writeFile(wb, 'Aruna_Billing_Shipment_Template.xlsx');
}

export function exportShipmentsXlsx(shipments: Shipment[], customers: Customer[], filename = 'Shipments_Export.xlsx') {
  const custMap = new Map(customers.map((c) => [c.id, c.name]));
  const rows = [
    ['Date', 'AWB No', 'Customer', 'Destination', 'No. of Pieces', 'Weight (kg)', 'Rate (₹/kg)', 'Chargeable Amount (₹)', 'Min Charge Applied', 'Status', 'Remarks'],
    ...shipments.map((s) => [
      formatDateIN(s.date),
      s.awbNo,
      custMap.get(s.customerId) || s.customerId,
      s.routeCode,
      s.pieces,
      s.weightKg,
      fromPaise(s.ratePerKgPaise),
      fromPaise(s.chargeableAmountPaise),
      s.minChargeApplied ? 'Yes' : 'No',
      s.status,
      s.remarks || '',
    ]),
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Shipments');
  XLSX.writeFile(wb, filename);
}

export function exportInvoiceWorkbookXlsx(invoice: Invoice, settings: SellerSettings) {
  const aoa: unknown[][] = [];
  aoa.push([settings.companyName]);
  aoa.push([settings.address]);
  aoa.push([`GSTIN: ${settings.gstin} | PAN: ${settings.pan} | State Code: ${settings.stateCode}`]);
  aoa.push([]);
  aoa.push(['INVOICE']);
  aoa.push([]);
  aoa.push(['Billing Address:', '', '', 'Invoice No:', invoice.invoiceNo]);
  aoa.push([invoice.customerSnapshot.name, '', '', 'Invoice Date:', formatDateIN(invoice.invoiceDate)]);
  aoa.push([invoice.customerSnapshot.billingAddress, '', '', 'Period:', `${formatDateIN(invoice.periodStart)} to ${formatDateIN(invoice.periodEnd)}`]);
  aoa.push([`PAN: ${invoice.customerSnapshot.pan || '-'}`, '', '', 'RCM:', invoice.rcm ? 'YES' : 'NO']);
  aoa.push([`GSTIN: ${invoice.customerSnapshot.gstin || '-'}`, '', '', 'State Code:', invoice.customerSnapshot.stateCode || '-']);
  aoa.push([]);
  aoa.push(['Date Range', 'Destination / Route', 'Shipments', 'Total Weight (kg)', 'Chargeable Amount (₹)']);

  for (const r of invoice.routeSummaries) {
    aoa.push([
      `${formatDateIN(r.dateRangeStart)} to ${formatDateIN(r.dateRangeEnd)}`,
      r.routeCode,
      r.shipmentCount,
      r.totalWeightKg,
      fromPaise(r.amountPaise),
    ]);
  }

  aoa.push([]);
  aoa.push(['', '', '', 'Total Invoice Amount', fromPaise(invoice.subtotalPaise)]);
  aoa.push(['', '', '', 'CGST', fromPaise(invoice.cgstPaise)]);
  aoa.push(['', '', '', 'SGST', fromPaise(invoice.sgstPaise)]);
  aoa.push(['', '', '', 'IGST', fromPaise(invoice.igstPaise)]);
  aoa.push(['', '', '', 'Round Off', fromPaise(invoice.roundOffPaise)]);
  aoa.push(['', '', '', 'Grand Total', fromPaise(invoice.grandTotalPaise)]);
  aoa.push(['Amount in Words:', invoice.amountInWords]);
  aoa.push([]);
  aoa.push([`Bank: ${settings.bankName} | A/C: ${settings.accountNo} | Branch: ${settings.branch} | IFSC Code: ${settings.ifscCode}`]);
  aoa.push([settings.footerNote]);
  aoa.push([]);
  aoa.push(['ANNEXURE']);
  aoa.push(['Date', 'AWB No', 'Destination', 'No. of Pieces', 'Weight (kg)', 'Rate (₹/kg)', 'Chargeable Amount (₹)']);

  for (const l of invoice.lines) {
    aoa.push([
      formatDateIN(l.date),
      l.awbNo,
      l.routeCode,
      l.pieces,
      l.weightKg,
      fromPaise(l.ratePerKgPaise),
      fromPaise(l.chargeableAmountPaise),
    ]);
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, 'Invoice');
  const safeNo = invoice.invoiceNo.replace(/[/\\?%*:|"<>]/g, '_');
  XLSX.writeFile(wb, `${safeNo}.xlsx`);
}
