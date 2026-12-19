import Decimal from 'decimal.js';
import type { CurrencyCode, CurrencyTotals, ExchangeRate } from '../types/domain';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type MoneyInput = string | number | Decimal;

export function d(value: MoneyInput | null | undefined): Decimal {
  if (value === null || value === undefined || value === '') {
    return new Decimal(0);
  }
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, '') : value;
  const parsed = new Decimal(clean);
  if (!parsed.isFinite()) {
    throw new Error(`Montant décimal invalide: ${String(value)}`);
  }
  return parsed;
}

export function roundMoney(value: MoneyInput, currency: CurrencyCode): string {
  const decimals = currency === 'USD' ? 2 : 2;
  return d(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals);
}

export function addMoney(a: MoneyInput, b: MoneyInput, currency: CurrencyCode): string {
  return roundMoney(d(a).plus(d(b)), currency);
}

export function subMoney(a: MoneyInput, b: MoneyInput, currency: CurrencyCode): string {
  return roundMoney(d(a).minus(d(b)), currency);
}

export function mulMoney(a: MoneyInput, b: MoneyInput, currency: CurrencyCode): string {
  return roundMoney(d(a).times(d(b)), currency);
}

export function maxMoney(a: MoneyInput, b: MoneyInput, currency: CurrencyCode): string {
  const da = d(a);
  const db = d(b);
  return roundMoney(da.greaterThanOrEqualTo(db) ? da : db, currency);
}

export function minMoney(a: MoneyInput, b: MoneyInput, currency: CurrencyCode): string {
  const da = d(a);
  const db = d(b);
  return roundMoney(da.lessThanOrEqualTo(db) ? da : db, currency);
}

export function compareMoney(a: MoneyInput, b: MoneyInput): number {
  return d(a).comparedTo(d(b));
}

/**
 * RÈGLE DE GESTION DES DEVISES :
 * Ne jamais additionner directement FC (CDF) et USD.
 * Cette fonction sépare strictement les totaux par devise.
 */
export function sumSeparatedByCurrency(
  items: Array<{ amount: MoneyInput; currency: CurrencyCode }>,
): CurrencyTotals {
  let cdfTotal = new Decimal(0);
  let usdTotal = new Decimal(0);

  for (const item of items) {
    if (item.currency === 'CDF') {
      cdfTotal = cdfTotal.plus(d(item.amount));
    } else if (item.currency === 'USD') {
      usdTotal = usdTotal.plus(d(item.amount));
    } else {
      throw new Error(`Devise non prise en charge: ${String(item.currency)}`);
    }
  }

  return {
    CDF: cdfTotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    USD: usdTotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
  };
}

/**
 * Convertit un montant d'une devise source vers une devise cible en utilisant
 * un taux de change explicitement enregistré (1 USD = X CDF).
 */
export function convertCurrency(params: {
  amount: MoneyInput;
  fromCurrency: CurrencyCode;
  toCurrency: CurrencyCode;
  exchangeRate: Pick<ExchangeRate, 'id' | 'baseCurrency' | 'targetCurrency' | 'rate' | 'effectiveDate'>;
}): {
  originalAmount: string;
  originalCurrency: CurrencyCode;
  convertedAmount: string;
  targetCurrency: CurrencyCode;
  rateUsed: string;
  rateDate: string;
  exchangeRateId: string;
} {
  const { amount, fromCurrency, toCurrency, exchangeRate } = params;
  const decAmount = d(amount);
  const decRate = d(exchangeRate.rate);

  if (decRate.lessThanOrEqualTo(0)) {
    throw new Error('Le taux de change doit être strictement positif.');
  }

  if (fromCurrency === toCurrency) {
    const same = roundMoney(decAmount, toCurrency);
    return {
      originalAmount: same,
      originalCurrency: fromCurrency,
      convertedAmount: same,
      targetCurrency: toCurrency,
      rateUsed: '1.0000',
      rateDate: exchangeRate.effectiveDate,
      exchangeRateId: exchangeRate.id,
    };
  }

  let converted: Decimal;
  if (exchangeRate.baseCurrency === fromCurrency && exchangeRate.targetCurrency === toCurrency) {
    converted = decAmount.times(decRate);
  } else if (exchangeRate.baseCurrency === toCurrency && exchangeRate.targetCurrency === fromCurrency) {
    converted = decAmount.div(decRate);
  } else {
    throw new Error(
      `Paire de taux incompatible (${exchangeRate.baseCurrency}/${exchangeRate.targetCurrency}) pour convertir ${fromCurrency} vers ${toCurrency}.`,
    );
  }

  return {
    originalAmount: roundMoney(decAmount, fromCurrency),
    originalCurrency: fromCurrency,
    convertedAmount: roundMoney(converted, toCurrency),
    targetCurrency: toCurrency,
    rateUsed: decRate.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4),
    rateDate: exchangeRate.effectiveDate,
    exchangeRateId: exchangeRate.id,
  };
}

export function formatMoney(value: MoneyInput, currency: CurrencyCode): string {
  const rounded = roundMoney(value, currency);
  const [intPart, decPart] = rounded.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return currency === 'USD' ? `${formattedInt},${decPart} $` : `${formattedInt},${decPart} FC`;
}
