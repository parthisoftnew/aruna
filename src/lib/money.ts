/**
 * Pure integer-paise money utilities and Indian numbering amount-in-words.
 */

export function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return paise / 100;
}

export function formatINR(paise: number, options?: { showDecimals?: boolean }): string {
  const showDecimals = options?.showDecimals ?? paise % 100 !== 0;
  const rupees = fromPaise(paise);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(rupees);
}

export function formatNumberIN(value: number, decimals = 2): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function roundToNearestRupeePaise(paise: number): {
  roundedPaise: number;
  roundOffPaise: number;
} {
  const roundedRupees = Math.round(paise / 100);
  const roundedPaise = roundedRupees * 100;
  const roundOffPaise = roundedPaise - paise;
  return { roundedPaise, roundOffPaise };
}

export function computeShipmentCharge(params: {
  weightKg: number;
  ratePerKgPaise: number;
  minChargePaise: number;
}): {
  computedAmountPaise: number;
  chargeableAmountPaise: number;
  minChargeApplied: boolean;
} {
  const { weightKg, ratePerKgPaise, minChargePaise } = params;
  if (weightKg <= 0 || ratePerKgPaise <= 0) {
    return {
      computedAmountPaise: 0,
      chargeableAmountPaise: 0,
      minChargeApplied: false,
    };
  }
  const computedAmountPaise = Math.round(weightKg * ratePerKgPaise);
  if (minChargePaise > 0 && computedAmountPaise < minChargePaise) {
    return {
      computedAmountPaise,
      chargeableAmountPaise: minChargePaise,
      minChargeApplied: true,
    };
  }
  return {
    computedAmountPaise,
    chargeableAmountPaise: computedAmountPaise,
    minChargeApplied: false,
  };
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one > 0 ? `${TENS[ten]}-${ONES[one]}` : TENS[ten];
}

function threeDigitsToWords(n: number): string {
  const hundred = Math.floor(n / 100);
  const rem = n % 100;
  if (hundred > 0 && rem > 0) {
    return `${ONES[hundred]} Hundred and ${twoDigitsToWords(rem)}`;
  }
  if (hundred > 0) {
    return `${ONES[hundred]} Hundred`;
  }
  return twoDigitsToWords(rem);
}

function integerToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  const parts: string[] = [];

  const crores = Math.floor(num / 10000000);
  let rem = num % 10000000;
  if (crores > 0) {
    parts.push(`${integerToIndianWords(crores)} Crore`);
  }

  const lakhs = Math.floor(rem / 100000);
  rem = rem % 100000;
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
  }

  const thousands = Math.floor(rem / 1000);
  rem = rem % 1000;
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
  }

  if (rem > 0) {
    // If there are higher scale units and rem < 100, add "and" for natural Indian English
    if (parts.length > 0 && rem < 100) {
      parts.push(`and ${twoDigitsToWords(rem)}`);
    } else {
      parts.push(threeDigitsToWords(rem));
    }
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function amountInWordsIndian(paise: number): string {
  const absPaise = Math.abs(Math.round(paise));
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;

  const prefix = paise < 0 ? 'Minus ' : '';
  const rupeePart = `${integerToIndianWords(rupees)} ${rupees === 1 ? 'Rupee' : 'Rupees'}`;

  if (remPaise > 0) {
    const paisePart = `${twoDigitsToWords(remPaise)} Paise`;
    return `${prefix}${rupeePart} and ${paisePart} Only`;
  }
  return `${prefix}${rupeePart} Only`;
}
