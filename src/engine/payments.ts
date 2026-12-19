import type {
  CurrencyCode,
  ExchangeRate,
  ObligationPeriod,
  ObligationPeriodStatus,
  Payment,
} from '../types/domain';
import { compareMoney, convertCurrency, d, roundMoney } from './money';

export interface ValidatePaymentInput {
  obligationPeriod: ObligationPeriod;
  existingPayments: Payment[];
  amount: string | number;
  currency: CurrencyCode;
  referenceNumber: string;
  bankName: string;
  paymentDate: string;
  exchangeRate?: ExchangeRate | null;
}

export interface PaymentAllocationResult {
  amountInObligationCurrency: string;
  exchangeRateUsed: string;
  newPaidAmount: string;
  newRemainingBalance: string;
  newStatus: ObligationPeriodStatus;
}

export function computeObligationBalance(params: {
  calculatedAmount: string;
  declaredAmount: string;
  payments: Array<{ convertedAmountPrimary: string }>;
  currency: CurrencyCode;
  dueDate: string;
  referenceDate?: string;
  hasDeclaration: boolean;
  isBlocked?: boolean;
}): {
  referenceDue: string;
  paidAmount: string;
  remainingBalance: string;
  status: ObligationPeriodStatus;
} {
  const {
    calculatedAmount,
    declaredAmount,
    payments,
    currency,
    dueDate,
    referenceDate = new Date().toISOString().slice(0, 10),
    hasDeclaration,
    isBlocked = false,
  } = params;

  const decDeclared = d(declaredAmount);
  const decCalculated = d(calculatedAmount);
  const referenceDue = decDeclared.greaterThan(0) ? decDeclared : decCalculated;

  let paidTotal = d(0);
  for (const p of payments) {
    paidTotal = paidTotal.plus(d(p.convertedAmountPrimary));
  }

  const remaining = referenceDue.minus(paidTotal);
  const clampedRemaining = remaining.greaterThan(0) ? remaining : d(0);

  let status: ObligationPeriodStatus;
  if (isBlocked) {
    status = 'bloquee';
  } else if (referenceDue.greaterThan(0) && paidTotal.greaterThanOrEqualTo(referenceDue)) {
    status = 'payee';
  } else if (paidTotal.greaterThan(0) && paidTotal.lessThan(referenceDue)) {
    status = dueDate < referenceDate ? 'en_retard' : 'payee_partiellement';
  } else if (dueDate < referenceDate && referenceDue.greaterThan(0)) {
    status = 'en_retard';
  } else if (hasDeclaration) {
    status = 'declaree';
  } else if (decCalculated.greaterThan(0)) {
    status = 'calculee';
  } else {
    status = 'a_calculer';
  }

  return {
    referenceDue: roundMoney(referenceDue, currency),
    paidAmount: roundMoney(paidTotal, currency),
    remainingBalance: roundMoney(clampedRemaining, currency),
    status,
  };
}

export function validateAndComputePayment(input: ValidatePaymentInput): PaymentAllocationResult {
  const decAmount = d(input.amount);
  if (decAmount.lessThanOrEqualTo(0)) {
    throw new Error('Le montant du paiement doit être strictement supérieur à zéro.');
  }

  const trimmedRef = input.referenceNumber.trim();
  if (!trimmedRef) {
    throw new Error('La référence bancaire ou quittance est obligatoire.');
  }

  if (!input.bankName.trim()) {
    throw new Error('Le nom de la banque ou du canal de paiement est obligatoire.');
  }

  // Contrôle anti-doublon de référence de paiement
  const duplicateRef = input.existingPayments.some(
    (p) =>
      p.referenceNumber.trim().toLowerCase() === trimmedRef.toLowerCase() &&
      p.obligationPeriodId === input.obligationPeriod.id,
  );
  if (duplicateRef) {
    throw new Error(`Doublon détecté : un paiement avec la référence "${trimmedRef}" existe déjà pour cette échéance.`);
  }

  const targetCurrency = input.obligationPeriod.currency;
  let amountInObligationCurrency = roundMoney(decAmount, targetCurrency);
  let exchangeRateUsed = '1.0000';

  if (input.currency !== targetCurrency) {
    if (!input.exchangeRate) {
      throw new Error(
        `Un taux de change enregistré (${input.currency}/${targetCurrency}) est obligatoire pour convertir ce paiement.`,
      );
    }
    const conv = convertCurrency({
      amount: decAmount,
      fromCurrency: input.currency,
      toCurrency: targetCurrency,
      exchangeRate: input.exchangeRate,
    });
    amountInObligationCurrency = conv.convertedAmount;
    exchangeRateUsed = conv.rateUsed;
  }

  const currentPaid = d(input.obligationPeriod.paidAmount);
  const referenceDue =
    d(input.obligationPeriod.declaredAmount).greaterThan(0)
      ? d(input.obligationPeriod.declaredAmount)
      : d(input.obligationPeriod.calculatedAmount);

  if (referenceDue.lessThanOrEqualTo(0)) {
    throw new Error('Impossible d’enregistrer un paiement avant qu’un montant dû soit calculé ou déclaré.');
  }

  const currentRemaining = referenceDue.minus(currentPaid);
  if (compareMoney(amountInObligationCurrency, currentRemaining) > 0) {
    throw new Error(
      `Surpaiement bloqué : le paiement (${amountInObligationCurrency} ${targetCurrency}) dépasse le solde restant (${roundMoney(currentRemaining, targetCurrency)} ${targetCurrency}).`,
    );
  }

  const newPaid = currentPaid.plus(d(amountInObligationCurrency));
  const newRemaining = referenceDue.minus(newPaid);
  const isFullyPaid = newRemaining.lessThanOrEqualTo(0);

  return {
    amountInObligationCurrency,
    exchangeRateUsed,
    newPaidAmount: roundMoney(newPaid, targetCurrency),
    newRemainingBalance: roundMoney(newRemaining.greaterThan(0) ? newRemaining : 0, targetCurrency),
    newStatus: isFullyPaid ? 'payee' : 'payee_partiellement',
  };
}
