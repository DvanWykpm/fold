/**
 * Configurable, jurisdiction-aware TaxCode engine.
 * Tax rates are read from organisation-owned TaxCode records rather than hardcoded in posting logic.
 */

import {
  type Cents,
  DomainError,
  type IsoDate,
  type TaxBasis,
  type TaxCode,
  type TaxRegime,
} from '../domain/entities.ts';
import { mulDivRoundHalfUp, multiplyQuantityCents } from './money.ts';

export interface TaxSplitResult {
  netCents: Cents;
  taxCents: Cents;
  grossCents: Cents;
  effectiveRateBps: number;
  taxCode: TaxCode;
}

/**
 * Resolves the effective basis points for a TaxCode under the active organisation regime and date.
 * Under TURNOVER_TAX, VAT is never charged regardless of TaxCode selection.
 */
export function resolveEffectiveRateBps(
  taxCode: TaxCode,
  regime: TaxRegime,
  asOfDate?: IsoDate,
): number {
  if (!taxCode.active) {
    throw new DomainError('INACTIVE_TAX_CODE', `Tax code "${taxCode.code}" is inactive.`);
  }
  if (asOfDate && taxCode.effectiveFrom && asOfDate < taxCode.effectiveFrom) {
    throw new DomainError(
      'TAX_CODE_NOT_EFFECTIVE',
      `Tax code "${taxCode.code}" is not effective on ${asOfDate} (starts ${taxCode.effectiveFrom}).`,
    );
  }
  if (asOfDate && taxCode.effectiveTo && asOfDate > taxCode.effectiveTo) {
    throw new DomainError(
      'TAX_CODE_EXPIRED',
      `Tax code "${taxCode.code}" expired on ${taxCode.effectiveTo}.`,
    );
  }
  if (regime === 'TURNOVER_TAX') {
    return 0;
  }
  return taxCode.rateBps;
}

/**
 * Splits a gross or net integer-cent amount into exact integer cents with the invariant:
 *   netCents + taxCents === grossCents
 */
export function splitTaxAmount(
  amountCents: Cents,
  taxCode: TaxCode,
  taxBasis: TaxBasis,
  regime: TaxRegime,
  asOfDate?: IsoDate,
): TaxSplitResult {
  if (amountCents < 0) {
    throw new DomainError('NEGATIVE_AMOUNT', 'Taxable amount cannot be negative.');
  }
  const effectiveRateBps = resolveEffectiveRateBps(taxCode, regime, asOfDate);

  if (effectiveRateBps === 0) {
    return {
      netCents: amountCents,
      taxCents: 0,
      grossCents: amountCents,
      effectiveRateBps: 0,
      taxCode,
    };
  }

  if (taxBasis === 'INCLUSIVE') {
    const netCents = mulDivRoundHalfUp(amountCents, 10000, 10000 + effectiveRateBps);
    const taxCents = amountCents - netCents;
    return {
      netCents,
      taxCents,
      grossCents: amountCents,
      effectiveRateBps,
      taxCode,
    };
  }

  const taxCents = mulDivRoundHalfUp(amountCents, effectiveRateBps, 10000);
  return {
    netCents: amountCents,
    taxCents,
    grossCents: amountCents + taxCents,
    effectiveRateBps,
    taxCode,
  };
}

export function computeTaxableLine(params: {
  quantity: number;
  unitPriceCents: Cents;
  taxCode: TaxCode;
  taxBasis: TaxBasis;
  regime: TaxRegime;
  asOfDate?: IsoDate;
}): TaxSplitResult {
  const lineAmountCents = multiplyQuantityCents(params.quantity, params.unitPriceCents);
  return splitTaxAmount(
    lineAmountCents,
    params.taxCode,
    params.taxBasis,
    params.regime,
    params.asOfDate,
  );
}

export function getOrgTaxCodes(taxCodes: readonly TaxCode[], organisationId: string): TaxCode[] {
  return taxCodes.filter((tc) => tc.organisationId === organisationId);
}

export function findTaxCodeOrThrow(
  taxCodes: readonly TaxCode[],
  organisationId: string,
  taxCodeId: string,
): TaxCode {
  const found = taxCodes.find((tc) => tc.organisationId === organisationId && tc.id === taxCodeId);
  if (!found) {
    throw new DomainError(
      'TAX_CODE_NOT_FOUND',
      `Tax code "${taxCodeId}" does not exist in organisation "${organisationId}".`,
    );
  }
  return found;
}

export function findTaxCodeByCode(
  taxCodes: readonly TaxCode[],
  organisationId: string,
  code: string,
): TaxCode | undefined {
  return taxCodes.find(
    (tc) => tc.organisationId === organisationId && tc.code.toLowerCase() === code.trim().toLowerCase(),
  );
}
