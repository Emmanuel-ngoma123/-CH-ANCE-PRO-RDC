import test from 'node:test';
import assert from 'node:assert/strict';
import { convertCurrency, formatMoney, sumSeparatedByCurrency } from './money';
import { calculateTax, selectApplicableTaxRule } from './taxEngine';
import { computeObligationBalance, validateAndComputePayment } from './payments';
import { computeDueDateForPeriod, evaluateReminderStage } from './deadlines';
import { assertPeriodMutable, hasPermission } from './auth';
import { generateReportExcel, generateReportPDF } from './reports';
import {
  SEED_AUTHORITIES,
  SEED_OBLIGATIONS,
  SEED_PERIODS,
  SEED_TAX_RULES,
  createInitialCompany,
  createInitialCompanyObligations,
} from './seedCatalog';
import type { ObligationPeriod, Payment, TaxRule } from '../types/domain';

const nowIso = '2026-12-15T10:00:00.000Z';
const company = createInitialCompany(nowIso);
const compObs = createInitialCompanyObligations(company, nowIso);
const decPeriod = SEED_PERIODS.find((p) => p.code === '2026-12')!;
const annualPeriod = SEED_PERIODS.find((p) => p.code === '2026')!;

function getContext(code: string) {
  const ob = SEED_OBLIGATIONS.find((o) => o.code === code)!;
  const co = compObs.find((c) => c.obligationId === ob.id)!;
  const period = ob.periodicity === 'annuelle' ? annualPeriod : decPeriod;
  const rule = selectApplicableTaxRule(SEED_TAX_RULES, ob.id, period.startDate, period.endDate);
  return { ob, co, period, rule };
}

test('1. TVA — calcul exact avec TVA collectée, déductible, crédit antérieur et régularisations', () => {
  const { ob, co, period, rule } = getContext('TVA');
  const res = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: {
      taxableSales: '100000.00', // 16 000 USD collectée
      exemptSales: '5000.00',
      taxablePurchases: '40000.00', // 6 400 USD déductible
      priorCredit: '1500.00',
      adjustments: '250.00',
    },
    existingDocumentsCount: 1,
    referenceDate: '2026-12-19',
  });

  // 16000 - 6400 - 1500 + 250 = 8350.00
  assert.equal(res.validationStatus, 'valide');
  assert.equal(res.taxableBase, '100000.00');
  assert.equal(res.grossTax, '16000.00');
  assert.equal(res.netAmountDue, '8350.00');
  assert.equal(res.creditCarryForward, '0.00');
  assert.ok(res.steps.length >= 7);
});

test('1b. TVA — report de crédit lorsque TVA déductible + crédit > TVA collectée', () => {
  const { ob, co, period, rule } = getContext('TVA');
  const res = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: {
      taxableSales: '10000.00', // 1 600
      taxablePurchases: '20000.00', // 3 200
      priorCredit: '400.00',
      adjustments: '0',
    },
    existingDocumentsCount: 1,
  });

  assert.equal(res.netAmountDue, '0.00');
  assert.equal(res.creditCarryForward, '2000.00');
});

test('2. IRPP / IPR — barème progressif RDC exact avec charges de famille et retenues', () => {
  const { ob, co, period, rule } = getContext('IRPP');
  // Base = 2 000 000 FC:
  // Tranche 1 (0 -> 162 000 @ 3%) = 4 860
  // Tranche 2 (162 000 -> 1 800 000 = 1 638 000 @ 15%) = 245 700
  // Tranche 3 (1 800 000 -> 2 000 000 = 200 000 @ 30%) = 60 000
  // Total brut = 310 560 FC
  // Avec 2 personnes à charge (2 * 2% = 4% réduction): 310 560 - 12 422.40 = 298 137.60
  const res = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: {
      salaryIncome: '2100000',
      otherIncome: '100000',
      exemptAllowances: '200000',
      dependentsCount: 2,
      withholdings: '0',
      installments: '0',
      adjustments: '0',
    },
    existingDocumentsCount: 1,
  });

  assert.equal(res.validationStatus, 'valide');
  assert.equal(res.taxableBase, '2000000.00');
  assert.equal(res.grossTax, '298137.60');
  assert.equal(res.netAmountDue, '298137.60');
});

test('3. IS / IBP — calcul 30% vs impôt minimum 1% du CA et imputation des acomptes', () => {
  const { ob, co, period, rule } = getContext('IS');
  // Cas A: Bénéfice fiscal = 120 000 + 10 000 - 5 000 = 125 000 -> 30% = 37 500
  // CA = 1 000 000 -> Min 1% = 10 000 (< 37 500) -> IBP = 37 500 - acomptes 15 000 = 22 500
  const resProfit = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: {
      accountingProfit: '120000',
      reintegrations: '10000',
      deductions: '5000',
      turnover: '1000000',
      installments: '15000',
    },
    existingDocumentsCount: 1,
  });
  assert.equal(resProfit.taxableBase, '125000.00');
  assert.equal(resProfit.grossTax, '37500.00');
  assert.equal(resProfit.netAmountDue, '22500.00');

  // Cas B: Déficit fiscal (-20 000), CA = 800 000 -> Impôt minimum 1% = 8 000
  const resMin = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: {
      accountingProfit: '-20000',
      reintegrations: '0',
      deductions: '0',
      turnover: '800000',
      installments: '2000',
    },
    existingDocumentsCount: 1,
  });
  assert.equal(resMin.grossTax, '8000.00');
  assert.equal(resMin.netAmountDue, '6000.00');
});

test('4. CNSS — ventilation exacte par branche (5% travailleur + 13% employeur = 18%)', () => {
  const { ob, co, period, rule } = getContext('CNSS');
  const res = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: { eligiblePayroll: '10000000' },
    existingDocumentsCount: 1,
  });

  // 5% = 500 000; 5% = 500 000; 1.5% = 150 000; 6.5% = 650 000; total = 1 800 000
  assert.equal(res.netAmountDue, '1800000.00');
  assert.equal(res.steps[1].amount, '500000.00');
  assert.equal(res.steps[2].amount, '500000.00');
  assert.equal(res.steps[3].amount, '150000.00');
  assert.equal(res.steps[4].amount, '650000.00');
  assert.equal(res.steps[5].amount, '1300000.00');
});

test('5. INPP — taux selon effectif (3% <=50, 2% 51-300, 1% >300)', () => {
  const { ob, co, period, rule } = getContext('INPP');
  const rSmall = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: { headcount: 25, enterpriseCategory: 'privee', payroll: '5000000' },
    existingDocumentsCount: 1,
  });
  assert.equal(rSmall.netAmountDue, '150000.00');

  const rMed = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: { headcount: 120, enterpriseCategory: 'privee', payroll: '5000000' },
    existingDocumentsCount: 1,
  });
  assert.equal(rMed.netAmountDue, '100000.00');

  const rLarge = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: { headcount: 450, enterpriseCategory: 'privee', payroll: '5000000' },
    existingDocumentsCount: 1,
  });
  assert.equal(rLarge.netAmountDue, '50000.00');
});

test('6. ONEM — 0,2% sur rémunération éligible', () => {
  const { ob, co, period, rule } = getContext('ONEM');
  const res = calculateTax({
    company,
    obligation: ob,
    companyObligation: co,
    period,
    taxRule: rule,
    inputs: { eligiblePayroll: '10000000' },
    existingDocumentsCount: 1,
  });
  assert.equal(res.netAmountDue, '20000.00');
});

test('6b. Règle non vérifiée / manquante bloque la validation avec "Règle réglementaire à confirmer"', () => {
  const { ob, co, period } = getContext('RETENUE_SOURCE');
  const unverifiedRule = SEED_TAX_RULES.find((r) => r.obligationId === ob.id)!;
  const res = calculateTax({
    company,
    obligation: ob,
    companyObligation: { ...co, isActive: true, applicabilityStatus: 'applicable' },
    period,
    taxRule: unverifiedRule,
    inputs: { taxableBase: '10000', credits: '0', adjustments: '0' },
  });

  assert.equal(res.validationStatus, 'bloque_regle_a_confirmer');
  assert.equal(res.blockingReason, 'Règle réglementaire à confirmer');
});

test('6c. Non-rétroactivité des barèmes versionnés', () => {
  const rules: TaxRule[] = [
    {
      ...SEED_TAX_RULES[0],
      id: 'rule-old',
      versionCode: 'TVA-OLD-2020',
      effectiveFrom: '2020-01-01',
      effectiveTo: '2025-12-31',
      ratePercent: '16',
    },
    {
      ...SEED_TAX_RULES[0],
      id: 'rule-new',
      versionCode: 'TVA-NEW-2026',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      ratePercent: '18',
    },
  ];
  const oldPick = selectApplicableTaxRule(rules, 'ob-tva', '2025-05-01', '2025-05-31');
  const newPick = selectApplicableTaxRule(rules, 'ob-tva', '2026-05-01', '2026-05-31');
  assert.equal(oldPick?.versionCode, 'TVA-OLD-2020');
  assert.equal(newPick?.versionCode, 'TVA-NEW-2026');
});

test('7. Conversion de devises et séparation stricte FC / USD', () => {
  const totals = sumSeparatedByCurrency([
    { amount: '150000.50', currency: 'CDF' },
    { amount: '250000.25', currency: 'CDF' },
    { amount: '1200.75', currency: 'USD' },
    { amount: '300.25', currency: 'USD' },
  ]);
  assert.equal(totals.CDF, '400000.75');
  assert.equal(totals.USD, '1501.00');

  const conv = convertCurrency({
    amount: '1000.00',
    fromCurrency: 'USD',
    toCurrency: 'CDF',
    exchangeRate: {
      id: 'fx-1',
      baseCurrency: 'USD',
      targetCurrency: 'CDF',
      rate: '2850.00',
      effectiveDate: '2026-12-15',
    },
  });
  assert.equal(conv.convertedAmount, '2850000.00');
  assert.equal(formatMoney(conv.convertedAmount, 'CDF'), '2 850 000,00 FC');
});

test('8 & 9. Paiement partiel, paiements multiples, anti-doublon et calcul du solde', () => {
  const op: ObligationPeriod = {
    id: 'op-1',
    companyObligationId: 'co-ob-tva',
    obligationId: 'ob-tva',
    periodId: 'per-2026-12',
    taxRuleId: 'rule-tva-2026',
    currency: 'USD',
    dueDate: '2027-01-15',
    calculatedAmount: '8350.00',
    declaredAmount: '8350.00',
    paidAmount: '0.00',
    remainingBalance: '8350.00',
    creditCarryForward: '0.00',
    status: 'declaree',
    isLocked: false,
    updatedAt: nowIso,
  };

  const p1 = validateAndComputePayment({
    obligationPeriod: op,
    existingPayments: [],
    amount: '3000.00',
    currency: 'USD',
    referenceNumber: 'VIR-RAWBANK-001',
    bankName: 'Rawbank',
    paymentDate: '2027-01-10',
  });
  assert.equal(p1.newPaidAmount, '3000.00');
  assert.equal(p1.newRemainingBalance, '5350.00');
  assert.equal(p1.newStatus, 'payee_partiellement');

  const opAfterP1: ObligationPeriod = {
    ...op,
    paidAmount: p1.newPaidAmount,
    remainingBalance: p1.newRemainingBalance,
    status: p1.newStatus,
  };

  const existingP1: Payment = {
    id: 'pay-1',
    obligationPeriodId: op.id,
    obligationId: op.obligationId,
    periodId: op.periodId,
    paymentDate: '2027-01-10',
    bankName: 'Rawbank',
    referenceNumber: 'VIR-RAWBANK-001',
    amount: '3000.00',
    currency: 'USD',
    exchangeRateUsed: '1.0000',
    convertedAmountPrimary: '3000.00',
    paymentMode: 'virement',
    createdByUserId: 'u1',
    createdAt: nowIso,
  };

  // Blocage doublon référence
  assert.throws(() => {
    validateAndComputePayment({
      obligationPeriod: opAfterP1,
      existingPayments: [existingP1],
      amount: '1000.00',
      currency: 'USD',
      referenceNumber: 'VIR-RAWBANK-001',
      bankName: 'Rawbank',
      paymentDate: '2027-01-11',
    });
  }, /Doublon détecté/);

  // Solde final
  const p2 = validateAndComputePayment({
    obligationPeriod: opAfterP1,
    existingPayments: [existingP1],
    amount: '5350.00',
    currency: 'USD',
    referenceNumber: 'VIR-RAWBANK-002',
    bankName: 'Rawbank',
    paymentDate: '2027-01-12',
  });
  assert.equal(p2.newPaidAmount, '8350.00');
  assert.equal(p2.newRemainingBalance, '0.00');
  assert.equal(p2.newStatus, 'payee');

  const recomputed = computeObligationBalance({
    calculatedAmount: '8350.00',
    declaredAmount: '8350.00',
    payments: [{ convertedAmountPrimary: '3000.00' }, { convertedAmountPrimary: '5350.00' }],
    currency: 'USD',
    dueDate: '2027-01-15',
    hasDeclaration: true,
  });
  assert.equal(recomputed.status, 'payee');
  assert.equal(recomputed.remainingBalance, '0.00');
});

test('10. Échéances et rappels J-10, J-5, J-1, Jour J, Retard', () => {
  const obTva = SEED_OBLIGATIONS.find((o) => o.code === 'TVA')!;
  const due = computeDueDateForPeriod(obTva, decPeriod);
  assert.equal(due, '2027-01-15');

  assert.equal(evaluateReminderStage('2027-01-15', 'declaree', '2027-01-05').stage, 'J-10');
  assert.equal(evaluateReminderStage('2027-01-15', 'declaree', '2027-01-10').stage, 'J-5');
  assert.equal(evaluateReminderStage('2027-01-15', 'declaree', '2027-01-14').stage, 'J-1');
  assert.equal(evaluateReminderStage('2027-01-15', 'declaree', '2027-01-15').stage, 'Jour J');
  assert.equal(evaluateReminderStage('2027-01-15', 'declaree', '2027-01-16').stage, 'Retard');
  assert.equal(evaluateReminderStage('2027-01-15', 'payee', '2027-01-20').stage, null);
});

test('11, 12 & 13. Permissions RBAC, archivage et immutabilité des périodes clôturées', () => {
  assert.equal(hasPermission('admin', 'users:manage'), true);
  assert.equal(hasPermission('charge_fiscalite', 'calculations:run'), true);
  assert.equal(hasPermission('charge_fiscalite', 'users:manage'), false);
  assert.equal(hasPermission('auditeur', 'payments:write'), false);
  assert.equal(hasPermission('lecteur', 'reports:generate'), false);

  assert.throws(() => assertPeriodMutable('cloturee', false), /clôturée/);
  assert.doesNotThrow(() => assertPeriodMutable('cloturee', true));
});

test('14 & 15. Export PDF et Export Excel valides', () => {
  const dataset = {
    company,
    reportType: 'mensuel' as const,
    title: 'État mensuel des obligations fiscales',
    periodLabel: 'Décembre 2026',
    generatedAt: '2026-12-19',
    generatedBy: 'Chargé de fiscalité',
    obligations: SEED_OBLIGATIONS,
    authorities: SEED_AUTHORITIES,
    periods: SEED_PERIODS,
    obligationPeriods: [
      {
        id: 'op-tva-dec',
        companyObligationId: 'co-ob-tva',
        obligationId: 'ob-tva',
        periodId: 'per-2026-12',
        taxRuleId: 'rule-tva-2026',
        currency: 'USD' as const,
        dueDate: '2027-01-15',
        calculatedAmount: '8350.00',
        declaredAmount: '8350.00',
        paidAmount: '3000.00',
        remainingBalance: '5350.00',
        creditCarryForward: '0.00',
        status: 'payee_partiellement' as const,
        isLocked: false,
        updatedAt: nowIso,
      },
    ],
    payments: [],
  };

  const pdfBytes = generateReportPDF(dataset);
  assert.ok(pdfBytes.length > 500);
  const pdfHeader = new TextDecoder().decode(pdfBytes.slice(0, 5));
  assert.equal(pdfHeader, '%PDF-');

  const xlsxBytes = generateReportExcel(dataset);
  assert.ok(xlsxBytes.length > 500);
  // XLSX is a ZIP container starting with 'PK'
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);
});
