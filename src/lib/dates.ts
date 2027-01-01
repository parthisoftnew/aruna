import { addDays, format, isValid, parse } from 'date-fns';

export function formatDateIN(isoDate: string): string {
  if (!isoDate) return '';
  const parsed = parse(isoDate.slice(0, 10), 'yyyy-MM-dd', new Date());
  if (!isValid(parsed)) return isoDate;
  return format(parsed, 'dd-MM-yyyy');
}

export function parseDateToISO(input: string | number | Date): string | null {
  if (input instanceof Date) {
    return isValid(input) ? format(input, 'yyyy-MM-dd') : null;
  }
  if (typeof input === 'number' && Number.isFinite(input)) {
    // Excel serial date number (epoch 1899-12-30)
    const utcDays = Math.floor(input - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return isValid(d) ? format(d, 'yyyy-MM-dd') : null;
  }
  const str = String(input ?? '').trim();
  if (!str) return null;

  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = parse(str.slice(0, 10), 'yyyy-MM-dd', new Date());
    return isValid(d) ? format(d, 'yyyy-MM-dd') : null;
  }

  const normalized = str.replace(/[./]/g, '-');
  const candidates = ['dd-MM-yyyy', 'd-M-yyyy', 'dd-MM-yy', 'd-M-yy', 'dd-MMM-yyyy', 'dd-MMM-yy'];
  for (const fmt of candidates) {
    const d = parse(normalized, fmt, new Date());
    if (isValid(d)) {
      return format(d, 'yyyy-MM-dd');
    }
  }
  const native = new Date(str);
  return isValid(native) ? format(native, 'yyyy-MM-dd') : null;
}

export function getIndianFinancialYear(isoDate: string): string {
  const parsed = parse(isoDate.slice(0, 10), 'yyyy-MM-dd', new Date());
  const d = isValid(parsed) ? parsed : new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1-12
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function getFinancialYearBounds(fy: string): { start: string; end: string } {
  const match = fy.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    const currentFy = getIndianFinancialYear(format(new Date(), 'yyyy-MM-dd'));
    return getFinancialYearBounds(currentFy);
  }
  const startYear = Number(match[1]);
  return {
    start: `${startYear}-04-01`,
    end: `${startYear + 1}-03-31`,
  };
}

export function isDateInPeriod(isoDate: string, periodStart: string, periodEnd: string): boolean {
  if (!isoDate || !periodStart || !periodEnd) return false;
  return isoDate >= periodStart && isoDate <= periodEnd;
}

export function computeDueDate(invoiceDate: string, paymentTermsDays: number): string {
  const parsed = parse(invoiceDate.slice(0, 10), 'yyyy-MM-dd', new Date());
  if (!isValid(parsed)) return invoiceDate;
  return format(addDays(parsed, Math.max(0, paymentTermsDays)), 'yyyy-MM-dd');
}

export function formatInvoiceNumber(params: {
  prefix: string;
  seq: number;
  padding: number;
  financialYear: string;
}): string {
  const padded = String(params.seq).padStart(Math.max(1, params.padding), '0');
  return `${params.prefix}${padded}/${params.financialYear}`;
}
