/**
 * Decimal-safe integer-cent monetary utilities for South African Rand (ZAR).
 * Never uses floating-point arithmetic for authoritative ledger balances.
 */

import { type Cents, DomainError, type IsoDate } from '../domain/entities.ts';

export function assertSafeIntegerCents(value: number, label = 'Amount'): void {
  if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new DomainError('NON_INTEGER_CENTS', `${label} must be a safe integer cent value.`);
  }
}

export function addCents(...values: readonly Cents[]): Cents {
  let sum = 0;
  for (const v of values) {
    assertSafeIntegerCents(v, 'Operand');
    sum += v;
  }
  assertSafeIntegerCents(sum, 'Sum');
  return sum;
}

/**
 * Formats integer cents as "R X,XXX.XX" (or "-R X,XXX.XX" / "(R X,XXX.XX)").
 */
export function formatZar(
  cents: Cents,
  options?: { showPlus?: boolean; parensForNegative?: boolean },
): string {
  const safe = Math.round(cents);
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const rands = Math.floor(abs / 100);
  const remCents = abs % 100;
  const grouped = rands.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const centsStr = remCents.toString().padStart(2, '0');
  const base = `R ${grouped}.${centsStr}`;

  if (isNegative) {
    return options?.parensForNegative ? `(${base})` : `-${base}`;
  }
  if (options?.showPlus && safe > 0) {
    return `+${base}`;
  }
  return base;
}

/**
 * Parses a decimal ZAR string (e.g. "1,150.50", "R 28 750.00", "-500") into integer cents
 * using string arithmetic to avoid IEEE-754 floating-point drift.
 */
export function parseZarToCents(input: string): Cents | null {
  const cleaned = input
    .trim()
    .replace(/^R\s*/i, '')
    .replace(/[\s,]/g, '');

  if (!cleaned || cleaned === '-' || cleaned === '+') return null;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return null;

  const sign = match[1] === '-' ? -1n : 1n;
  const wholePart = match[2];
  const fracRaw = match[3] ?? '';
  const fracTwo = fracRaw.slice(0, 2).padEnd(2, '0');
  const thirdDigit = fracRaw.length > 2 ? Number(fracRaw[2]) : 0;

  let centsBig = BigInt(wholePart) * 100n + BigInt(fracTwo);
  if (thirdDigit >= 5) centsBig += 1n;

  const signedBig = centsBig === 0n ? 0n : sign * centsBig;
  if (signedBig > BigInt(Number.MAX_SAFE_INTEGER) || signedBig < BigInt(Number.MIN_SAFE_INTEGER)) {
    return null;
  }
  return Number(signedBig);
}

/**
 * Computes quantity * unitPriceCents using exact integer math for common decimal quantities.
 * Parses quantity as scaled rational numerator / denominator (max 4 decimals).
 */
export function multiplyQuantityCents(quantity: number, unitPriceCents: Cents): Cents {
  assertSafeIntegerCents(unitPriceCents, 'Unit price');
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new DomainError('INVALID_QUANTITY', 'Quantity must be greater than zero.');
  }
  const qStr = quantity.toString();
  if (/e/i.test(qStr)) {
    throw new DomainError('INVALID_QUANTITY', 'Scientific notation is not supported for quantities.');
  }
  const [whole, frac = ''] = qStr.split('.');
  const scale = Math.pow(10, Math.min(frac.length, 4));
  const scaledQty = BigInt(whole) * BigInt(scale) + BigInt(frac.slice(0, 4).padEnd(Math.min(frac.length, 4), '0'));
  const prod = scaledQty * BigInt(unitPriceCents);
  const scaleBig = BigInt(scale);
  const half = scaleBig / 2n;
  const rounded = prod >= 0n ? (prod + half) / scaleBig : (prod - half) / scaleBig;
  const result = Number(rounded);
  assertSafeIntegerCents(result, 'Line amount');
  return result;
}

/**
 * Exact BigInt ratio rounding (half-up for positive cents) to eliminate float error in tax math.
 */
export function mulDivRoundHalfUp(amountCents: Cents, numerator: number, denominator: number): Cents {
  assertSafeIntegerCents(amountCents, 'Amount');
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator <= 0) {
    throw new DomainError('INVALID_RATIO', 'Tax ratio must use positive integer denominator.');
  }
  const num = BigInt(amountCents) * BigInt(numerator);
  const den = BigInt(denominator);
  const half = den / 2n;
  const res = num >= 0n ? (num + half) / den : (num - half) / den;
  const result = Number(res);
  assertSafeIntegerCents(result, 'Rounded amount');
  return result;
}

export function isValidIsoDate(date: string): date is IsoDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * South African human-readable date display (DD MMM YYYY, e.g. "05 Mar 2026").
 */
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatZaDate(isoDate: IsoDate): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${String(d).padStart(2, '0')} ${SHORT_MONTHS[m - 1]} ${y}`;
}

/**
 * Returns today's calendar date as YYYY-MM-DD in local time.
 */
export function getTodayIsoDate(now = new Date()): IsoDate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection for untrusted strings.
 * Plain signed numeric strings (e.g. "-1150.00") and JS numbers are preserved as numbers.
 */
export function escapeCsvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === 'string' && s.length > 0) {
    const first = s[0];
    const isFormulaPrefix =
      first === '=' ||
      first === '+' ||
      first === '@' ||
      first === '\t' ||
      first === '\r' ||
      (first === '-' && !/^-[\d.,\s]+$/.test(s));
    if (isFormulaPrefix) {
      s = `'${s}`;
    }
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
