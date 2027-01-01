export const INDIAN_STATE_CODES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function validatePAN(pan: string): { valid: boolean; error?: string } {
  const cleaned = pan.trim().toUpperCase();
  if (!cleaned) {
    return { valid: false, error: 'PAN is blank' };
  }
  if (!PAN_REGEX.test(cleaned)) {
    return { valid: false, error: 'PAN must match AAAAA9999A format' };
  }
  return { valid: true };
}

export function computeGstinChecksumChar(first14: string): string {
  const chars = first14.toUpperCase();
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const codePoint = GSTIN_CHARSET.indexOf(chars[i]);
    if (codePoint === -1) return '';
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }
  const checkCodePoint = (36 - (sum % 36)) % 36;
  return GSTIN_CHARSET[checkCodePoint];
}

export interface GstinValidationResult {
  valid: boolean;
  isBlank: boolean;
  errors: string[];
  warnings: string[];
  extractedStateCode?: string;
  extractedPan?: string;
}

export function validateGSTIN(
  gstin: string,
  options?: {
    expectedStateCode?: string;
    expectedPan?: string;
    addressHint?: string;
  }
): GstinValidationResult {
  const cleaned = gstin.trim().toUpperCase();
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!cleaned) {
    return {
      valid: false,
      isBlank: true,
      errors: ['GSTIN is blank'],
      warnings: [],
    };
  }

  if (cleaned.length !== 15) {
    errors.push(`GSTIN must be 15 characters (got ${cleaned.length})`);
  }

  if (!GSTIN_REGEX.test(cleaned)) {
    errors.push('GSTIN does not match the 15-character statutory structure');
  } else {
    const expectedCheck = computeGstinChecksumChar(cleaned.slice(0, 14));
    if (expectedCheck !== cleaned[14]) {
      errors.push(`Invalid GSTIN checksum (expected '${expectedCheck}', got '${cleaned[14]}')`);
    }
  }

  const extractedStateCode = cleaned.length >= 2 ? cleaned.slice(0, 2) : undefined;
  const extractedPan = cleaned.length >= 12 ? cleaned.slice(2, 12) : undefined;

  if (extractedStateCode && !INDIAN_STATE_CODES[extractedStateCode]) {
    errors.push(`Unknown GST state code '${extractedStateCode}'`);
  }

  if (options?.expectedPan && extractedPan) {
    const expPan = options.expectedPan.trim().toUpperCase();
    if (expPan && extractedPan !== expPan) {
      errors.push(`Embedded PAN (${extractedPan}) does not match customer PAN (${expPan})`);
    }
  }

  if (options?.expectedStateCode && extractedStateCode) {
    const expState = options.expectedStateCode.trim().padStart(2, '0');
    if (expState && extractedStateCode !== expState) {
      warnings.push(
        `GSTIN state code ${extractedStateCode} (${INDIAN_STATE_CODES[extractedStateCode] || 'Unknown'}) differs from customer state code ${expState} (${INDIAN_STATE_CODES[expState] || 'Unknown'})`
      );
    }
  }

  if (options?.addressHint && extractedStateCode) {
    const addrLower = options.addressHint.toLowerCase();
    if (addrLower.includes('chennai') || addrLower.includes('tamil nadu')) {
      if (extractedStateCode !== '33') {
        warnings.push(
          `Address mentions Chennai/Tamil Nadu, but GSTIN state code is ${extractedStateCode} (${INDIAN_STATE_CODES[extractedStateCode] || 'Other state'})`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    isBlank: false,
    errors,
    warnings,
    extractedStateCode,
    extractedPan,
  };
}
