import Decimal from 'decimal.js';
import type {
  CalculationStep,
  CalculatorType,
  Company,
  CompanyObligation,
  ControlCheckResult,
  CurrencyCode,
  DocumentRecord,
  Obligation,
  ObligationPeriod,
  Period,
  TaxRule,
} from '../types/domain';
import { d, roundMoney } from './money';

export interface CalculateTaxContext {
  company: Company;
  obligation: Obligation;
  companyObligation: CompanyObligation;
  period: Period;
  obligationPeriod?: ObligationPeriod;
  taxRule: TaxRule | null;
  inputs: Record<string, string | number | boolean>;
  existingPaymentsCount?: number;
  existingDocumentsCount?: number;
  referenceDate?: string; // YYYY-MM-DD
}

export interface CalculateTaxResult {
  calculatorType: CalculatorType;
  currency: CurrencyCode;
  taxableBase: string;
  grossTax: string;
  creditsApplied: string;
  adjustments: string;
  netAmountDue: string;
  creditCarryForward: string;
  steps: CalculationStep[];
  controlChecks: ControlCheckResult[];
  validationStatus: 'valide' | 'bloque_regle_a_confirmer';
  blockingReason?: string;
}

export function selectApplicableTaxRule(
  rules: TaxRule[],
  obligationId: string,
  periodStart: string,
  periodEnd: string,
): TaxRule | null {
  const candidates = rules
    .filter((r) => r.obligationId === obligationId)
    .filter((r) => r.effectiveFrom <= periodEnd && (r.effectiveTo === null || r.effectiveTo >= periodStart))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));

  return candidates[0] ?? null;
}

function makeStep(
  order: number,
  label: string,
  formula: string,
  amount: Decimal,
  currency: CurrencyCode,
): CalculationStep {
  return {
    order,
    label,
    formula,
    amount: roundMoney(amount, currency),
    currency,
  };
}

export function runControlChecks(ctx: CalculateTaxContext, taxableBase: Decimal): ControlCheckResult[] {
  const checks: ControlCheckResult[] = [];
  const today = ctx.referenceDate ?? new Date().toISOString().slice(0, 10);

  // 1. Base imposable valide
  const baseValid = taxableBase.isFinite() && taxableBase.greaterThanOrEqualTo(0);
  checks.push({
    code: 'VALID_BASE',
    label: 'Base imposable valide',
    passed: baseValid,
    severity: baseValid ? 'info' : 'bloquant',
    message: baseValid
      ? 'La base imposable saisie est valide et non négative.'
      : 'La base imposable est invalide ou négative.',
  });

  // 2. Taux applicable à la période & règle vérifiée
  const ruleMatchesPeriod =
    ctx.taxRule !== null &&
    ctx.taxRule.effectiveFrom <= ctx.period.endDate &&
    (ctx.taxRule.effectiveTo === null || ctx.taxRule.effectiveTo >= ctx.period.startDate);
  const ruleVerified = ctx.taxRule !== null && ctx.taxRule.verificationStatus === 'verifie';
  const ruleOk = ruleMatchesPeriod && ruleVerified;
  checks.push({
    code: 'RULE_VERIFIED',
    label: 'Règle et taux applicables à la période',
    passed: ruleOk,
    severity: ruleOk ? 'info' : 'bloquant',
    message: !ctx.taxRule
      ? 'Règle réglementaire à confirmer : aucun barème actif trouvé pour cette période.'
      : !ruleMatchesPeriod
        ? 'Règle réglementaire à confirmer : la règle sélectionnée ne couvre pas la période.'
        : !ruleVerified
          ? 'Règle réglementaire à confirmer : le statut de vérification de ce barème est en attente de validation.'
          : `Barème vérifié (${ctx.taxRule.versionCode} — ${ctx.taxRule.legalReference}).`,
  });

  // 3. Exonérations & applicabilité entreprise
  const vatConflict =
    ctx.obligation.requiresVatSubject &&
    (ctx.company.vatRegime !== 'Assujetti' || ctx.company.isVatExempt);
  const inactiveObligation = !ctx.companyObligation.isActive || ctx.companyObligation.applicabilityStatus === 'non_applicable';
  checks.push({
    code: 'EXEMPTIONS_APPLICABILITY',
    label: 'Vérification des exonérations et applicabilité',
    passed: !vatConflict && !inactiveObligation,
    severity: vatConflict || inactiveObligation ? 'bloquant' : 'info',
    message: vatConflict
      ? `Régime TVA entreprise (${ctx.company.vatRegime}) incompatible avec le calcul de TVA collectée.`
      : inactiveObligation
        ? 'Obligation désactivée ou marquée non applicable pour cette entreprise.'
        : 'Obligation applicable au régime fiscal de l’entreprise.',
  });

  // 4. Crédits antérieurs
  const priorCredit = d(ctx.inputs.priorCredit as string | number | undefined);
  checks.push({
    code: 'PRIOR_CREDITS',
    label: 'Contrôle des crédits antérieurs',
    passed: priorCredit.greaterThanOrEqualTo(0),
    severity: priorCredit.lessThan(0) ? 'bloquant' : 'info',
    message: priorCredit.greaterThan(0)
      ? `Crédit antérieur imputé : ${roundMoney(priorCredit, ctx.obligationPeriod?.currency ?? ctx.obligation.defaultCurrency)}.`
      : 'Aucun crédit antérieur négatif détecté.',
  });

  // 5. Paiements déjà enregistrés
  const paidAmount = d(ctx.obligationPeriod?.paidAmount);
  checks.push({
    code: 'EXISTING_PAYMENTS',
    label: 'Paiements déjà enregistrés',
    passed: true,
    severity: paidAmount.greaterThan(0) ? 'avertissement' : 'info',
    message: paidAmount.greaterThan(0)
      ? `Un montant de ${roundMoney(paidAmount, ctx.obligationPeriod?.currency ?? ctx.obligation.defaultCurrency)} a déjà été payé sur cette période.`
      : 'Aucun paiement préalable enregistré pour cette période.',
  });

  // 6. Prévention des doubles paiements / période verrouillée
  const locked = Boolean(ctx.obligationPeriod?.isLocked || ctx.period.status === 'cloturee');
  checks.push({
    code: 'NO_DOUBLE_BOOKING',
    label: 'Verrouillage et prévention des doubles comptabilisations',
    passed: !locked,
    severity: locked ? 'bloquant' : 'info',
    message: locked
      ? 'La période ou l’obligation est déjà clôturée/verrouillée : utilisez une déclaration rectificative ou déverrouillez avec audit.'
      : 'Période ouverte sans double comptabilisation.',
  });

  // 7. Documents justificatifs manquants
  const docCount = ctx.existingDocumentsCount ?? 0;
  checks.push({
    code: 'MISSING_DOCUMENTS',
    label: 'Détection des documents manquants',
    passed: docCount > 0,
    severity: docCount > 0 ? 'info' : 'avertissement',
    message:
      docCount > 0
        ? `${docCount} pièce(s) justificative(s) rattachée(s).`
        : 'Aucune pièce justificative importée pour cette période (pensez à joindre les facturiers/états de paie).',
  });

  // 8. Détection d'échéance dépassée
  const dueDate = ctx.obligationPeriod?.dueDate;
  const isOverdue = Boolean(
    dueDate &&
      dueDate < today &&
      ctx.obligationPeriod?.status !== 'payee',
  );
  checks.push({
    code: 'OVERDUE_CHECK',
    label: 'Contrôle des échéances dépassées',
    passed: !isOverdue,
    severity: isOverdue ? 'avertissement' : 'info',
    message: isOverdue
      ? `Échéance dépassée (${dueDate}) : des pénalités ou majorations de retard peuvent s’appliquer.`
      : dueDate
        ? `Échéance réglementaire fixée au ${dueDate}.`
        : 'Calendrier de période vérifié.',
  });

  return checks;
}

export function calculateTax(ctx: CalculateTaxContext): CalculateTaxResult {
  const currency =
    ctx.obligationPeriod?.currency ??
    ctx.companyObligation.currencyOverride ??
    ctx.obligation.defaultCurrency;
  const rule = ctx.taxRule;
  const type = ctx.obligation.calculatorType;

  let taxableBase = new Decimal(0);
  let grossTax = new Decimal(0);
  let creditsApplied = new Decimal(0);
  let adjustments = new Decimal(0);
  let netAmountDue = new Decimal(0);
  let creditCarryForward = new Decimal(0);
  const steps: CalculationStep[] = [];

  if (type === 'TVA') {
    const sales = d(ctx.inputs.taxableSales as number | string);
    const exemptSales = d(ctx.inputs.exemptSales as number | string);
    const purchases = d(ctx.inputs.taxablePurchases as number | string);
    const priorCredit = d(ctx.inputs.priorCredit as number | string);
    const adj = d(ctx.inputs.adjustments as number | string);
    const rate = d(rule?.ratePercent ?? '0');

    const collectedVat = sales.times(rate).div(100);
    const deductibleVat = purchases.times(rate).div(100);
    const netRaw = collectedVat.minus(deductibleVat).minus(priorCredit).plus(adj);

    taxableBase = sales;
    grossTax = collectedVat;
    creditsApplied = deductibleVat.plus(priorCredit);
    adjustments = adj;

    if (netRaw.greaterThanOrEqualTo(0)) {
      netAmountDue = netRaw;
      creditCarryForward = new Decimal(0);
    } else {
      netAmountDue = new Decimal(0);
      creditCarryForward = netRaw.abs();
    }

    steps.push(
      makeStep(1, 'Chiffre d’affaires taxable (Ventes)', 'Base imposable des ventes taxables', sales, currency),
      makeStep(2, 'Ventes exonérées / exportations (hors base)', 'Informatif, taux 0%', exemptSales, currency),
      makeStep(3, 'TVA collectée', `${sales.toFixed(2)} × ${rate.toFixed(2)}%`, collectedVat, currency),
      makeStep(4, 'Achats et charges déductibles', 'Base déductible éligible', purchases, currency),
      makeStep(5, 'TVA déductible', `${purchases.toFixed(2)} × ${rate.toFixed(2)}%`, deductibleVat, currency),
      makeStep(6, 'Crédit de TVA antérieur imputé', 'Report du mois précédent', priorCredit, currency),
      makeStep(7, 'Régularisations nettes', 'Ajustements TVA (+/-)', adj, currency),
      makeStep(
        8,
        netRaw.greaterThanOrEqualTo(0) ? 'TVA nette à payer' : 'Crédit de TVA à reporter',
        'TVA collectée - TVA déductible - Crédit antérieur + Régularisations',
        netRaw.greaterThanOrEqualTo(0) ? netAmountDue : creditCarryForward,
        currency,
      ),
    );
  } else if (type === 'IRPP') {
    const salaryIncome = d(ctx.inputs.salaryIncome as number | string);
    const otherIncome = d(ctx.inputs.otherIncome as number | string);
    const exemptAllowances = d(ctx.inputs.exemptAllowances as number | string);
    const dependentsCount = Math.max(0, Math.min(9, Number(ctx.inputs.dependentsCount ?? 0)));
    const withholdings = d(ctx.inputs.withholdings as number | string);
    const installments = d(ctx.inputs.installments as number | string);
    const adj = d(ctx.inputs.adjustments as number | string);

    const grossTotal = salaryIncome.plus(otherIncome);
    const base = Decimal.max(0, grossTotal.minus(exemptAllowances));
    taxableBase = base;

    const brackets = [...(rule?.brackets ?? [])].sort((a, b) => a.bracketOrder - b.bracketOrder);
    let progressiveTax = new Decimal(0);
    let stepIndex = 1;

    steps.push(
      makeStep(stepIndex++, 'Revenus salariaux bruts', 'Rémunérations imposables', salaryIncome, currency),
      makeStep(stepIndex++, 'Autres catégories de revenus', 'Primes, avantages, autres revenus', otherIncome, currency),
      makeStep(stepIndex++, 'Indemnités et déductions légales exonérées', 'Transport / logement dans la limite légale', exemptAllowances, currency),
      makeStep(stepIndex++, 'Base imposable nette (RNI)', 'Revenus bruts - Exonérations', base, currency),
    );

    if (brackets.length > 0) {
      for (const b of brackets) {
        const minB = d(b.minAmount);
        const maxB = b.maxAmount !== null ? d(b.maxAmount) : null;
        const rateB = d(b.ratePercent);

        if (base.greaterThan(minB)) {
          const upper = maxB !== null ? Decimal.min(base, maxB) : base;
          const slice = Decimal.max(0, upper.minus(minB));
          const sliceTax = slice.times(rateB).div(100);
          progressiveTax = progressiveTax.plus(sliceTax);

          steps.push(
            makeStep(
              stepIndex++,
              `Tranche barème ${b.label} (${rateB.toFixed(0)}%)`,
              `Tranche de ${slice.toFixed(2)} × ${rateB.toFixed(2)}%`,
              sliceTax,
              currency,
            ),
          );
        }
      }
    } else {
      const flatRate = d(rule?.ratePercent ?? '0');
      progressiveTax = base.times(flatRate).div(100);
      steps.push(
        makeStep(stepIndex++, 'Impôt proportionnel appliqué', `${base.toFixed(2)} × ${flatRate.toFixed(2)}%`, progressiveTax, currency),
      );
    }

    // Réduction charges de famille (2% par personne à charge, max 9)
    const depPct = d((rule?.parameters?.dependentReductionPerChildPercent as number | string | undefined) ?? '0');
    const depReduction = depPct.greaterThan(0)
      ? progressiveTax.times(depPct.times(dependentsCount)).div(100)
      : new Decimal(0);
    let taxAfterFamily = Decimal.max(0, progressiveTax.minus(depReduction));

    if (depReduction.greaterThan(0)) {
      steps.push(
        makeStep(
          stepIndex++,
          `Réduction charges de famille (${dependentsCount} pers.)`,
          `${dependentsCount} × ${depPct.toFixed(0)}% sur impôt brut`,
          depReduction,
          currency,
        ),
      );
    }

    // Plafonnement légal éventuel (ex: 30% de la base imposable en RDC)
    const maxEffRate = d((rule?.parameters?.maxEffectiveRatePercent as number | string | undefined) ?? '0');
    if (maxEffRate.greaterThan(0)) {
      const capAmount = base.times(maxEffRate).div(100);
      if (taxAfterFamily.greaterThan(capAmount)) {
        taxAfterFamily = capAmount;
        steps.push(
          makeStep(
            stepIndex++,
            `Plafonnement légal (${maxEffRate.toFixed(0)}% de la base)`,
            `Plafond : ${base.toFixed(2)} × ${maxEffRate.toFixed(2)}%`,
            capAmount,
            currency,
          ),
        );
      }
    }

    // Impôt minimum légal si base > 0
    const minTax = d(rule?.minimumAmount ?? '0');
    if (base.greaterThan(0) && minTax.greaterThan(0) && taxAfterFamily.lessThan(minTax)) {
      taxAfterFamily = minTax;
      steps.push(
        makeStep(stepIndex++, 'Application du minimum légal IPR', `Minimum réglementaire de ${minTax.toFixed(2)}`, minTax, currency),
      );
    }

    grossTax = taxAfterFamily;
    creditsApplied = withholdings.plus(installments);
    adjustments = adj;
    const rawNet = taxAfterFamily.minus(creditsApplied).plus(adj);
    netAmountDue = Decimal.max(0, rawNet);
    creditCarryForward = rawNet.lessThan(0) ? rawNet.abs() : new Decimal(0);

    steps.push(
      makeStep(stepIndex++, 'Retenues à la source déjà opérées', 'Déduction retenues', withholdings, currency),
      makeStep(stepIndex++, 'Acomptes déjà versés', 'Déduction acomptes', installments, currency),
      makeStep(stepIndex++, 'Régularisation', 'Ajustement période', adj, currency),
      makeStep(stepIndex++, 'IRPP / IPR net à payer', 'Impôt après plafond - Retenues - Acomptes + Régularisation', netAmountDue, currency),
    );
  } else if (type === 'IS') {
    const accountingProfit = d(ctx.inputs.accountingProfit as number | string);
    const reintegrations = d(ctx.inputs.reintegrations as number | string);
    const deductions = d(ctx.inputs.deductions as number | string);
    const turnover = d(ctx.inputs.turnover as number | string);
    const installments = d(ctx.inputs.installments as number | string);
    const rate = d(rule?.ratePercent ?? '30');
    const minTurnoverRate = d((rule?.parameters?.minimumTurnoverRatePercent as number | string | undefined) ?? '1');
    const statutoryFloor = d(rule?.minimumAmount ?? '0');

    const fiscalResult = accountingProfit.plus(reintegrations).minus(deductions);
    taxableBase = Decimal.max(0, fiscalResult);

    const theoreticalTax = fiscalResult.greaterThan(0) ? fiscalResult.times(rate).div(100) : new Decimal(0);
    const turnoverMinTax = turnover.times(minTurnoverRate).div(100);
    const minimumTax = Decimal.max(turnoverMinTax, turnover.greaterThan(0) ? statutoryFloor : new Decimal(0));

    const usesMinimum = minimumTax.greaterThan(theoreticalTax);
    const totalIsDue = Decimal.max(theoreticalTax, minimumTax);

    grossTax = totalIsDue;
    creditsApplied = installments;
    const rawBalance = totalIsDue.minus(installments);
    netAmountDue = Decimal.max(0, rawBalance);
    creditCarryForward = rawBalance.lessThan(0) ? rawBalance.abs() : new Decimal(0);

    steps.push(
      makeStep(1, 'Résultat comptable avant impôt', 'Bénéfice ou perte comptable', accountingProfit, currency),
      makeStep(2, 'Réintégrations fiscales', 'Charges non déductibles', reintegrations, currency),
      makeStep(3, 'Déductions fiscales', 'Produits non imposables / reports déficitaires', deductions, currency),
      makeStep(4, 'Résultat fiscal imposable', 'Résultat comptable + Réintégrations - Déductions', fiscalResult, currency),
      makeStep(5, `IS / IBP au taux normal (${rate.toFixed(0)}%)`, `max(0, Résultat fiscal) × ${rate.toFixed(2)}%`, theoreticalTax, currency),
      makeStep(6, `Impôt minimum (${minTurnoverRate.toFixed(1)}% du CA)`, `${turnover.toFixed(2)} × ${minTurnoverRate.toFixed(2)}%`, minimumTax, currency),
      makeStep(
        7,
        usesMinimum ? 'Impôt retenu (Impôt minimum appliqué)' : 'Impôt retenu (Régime du bénéfice réel)',
        'max(IS théorique, Impôt minimum)',
        totalIsDue,
        currency,
      ),
      makeStep(8, 'Acomptes provisionnels versés', 'Acomptes imputables sur l’exercice', installments, currency),
      makeStep(
        9,
        rawBalance.greaterThanOrEqualTo(0) ? 'Solde IS / IBP à payer' : 'Excédent d’acomptes à reporter',
        'Impôt retenu - Acomptes versés',
        rawBalance.greaterThanOrEqualTo(0) ? netAmountDue : creditCarryForward,
        currency,
      ),
    );
  } else if (type === 'CNSS') {
    const eligiblePayroll = d(ctx.inputs.eligiblePayroll as number | string);
    const workerRate = d((rule?.parameters?.workerPensionPercent as number | string | undefined) ?? '5');
    const empPensionRate = d((rule?.parameters?.employerPensionPercent as number | string | undefined) ?? '5');
    const empRiskRate = d((rule?.parameters?.employerRiskPercent as number | string | undefined) ?? '1.5');
    const empFamilyRate = d((rule?.parameters?.employerFamilyPercent as number | string | undefined) ?? '6.5');

    taxableBase = eligiblePayroll;
    const workerShare = eligiblePayroll.times(workerRate).div(100);
    const empPension = eligiblePayroll.times(empPensionRate).div(100);
    const empRisk = eligiblePayroll.times(empRiskRate).div(100);
    const empFamily = eligiblePayroll.times(empFamilyRate).div(100);
    const employerTotal = empPension.plus(empRisk).plus(empFamily);
    const grandTotal = workerShare.plus(employerTotal);

    grossTax = grandTotal;
    netAmountDue = grandTotal;

    steps.push(
      makeStep(1, 'Masse salariale soumise à cotisation CNSS', 'Assiette de rémunération brute éligible', eligiblePayroll, currency),
      makeStep(2, `Part travailleur — Pensions (${workerRate.toFixed(1)}%)`, `${eligiblePayroll.toFixed(2)} × ${workerRate.toFixed(2)}%`, workerShare, currency),
      makeStep(3, `Part employeur — Pensions (${empPensionRate.toFixed(1)}%)`, `${eligiblePayroll.toFixed(2)} × ${empPensionRate.toFixed(2)}%`, empPension, currency),
      makeStep(4, `Part employeur — Risques professionnels (${empRiskRate.toFixed(1)}%)`, `${eligiblePayroll.toFixed(2)} × ${empRiskRate.toFixed(2)}%`, empRisk, currency),
      makeStep(5, `Part employeur — Prestations aux familles (${empFamilyRate.toFixed(1)}%)`, `${eligiblePayroll.toFixed(2)} × ${empFamilyRate.toFixed(2)}%`, empFamily, currency),
      makeStep(6, 'Total part employeur (13%)', 'Pensions + Risques + Familles', employerTotal, currency),
      makeStep(7, 'Cotisation totale CNSS à verser (18%)', 'Part travailleur + Part employeur', grandTotal, currency),
    );
  } else if (type === 'INPP') {
    const payroll = d(ctx.inputs.payroll as number | string);
    const headcount = Math.max(0, Number(ctx.inputs.headcount ?? 0));
    const category = String(ctx.inputs.enterpriseCategory ?? (ctx.company.isPublicEnterprise ? 'publique' : 'privee'));

    let appliedRate = new Decimal(0);
    let categoryLabel = 'Entreprise publique (exonérée : 0%)';
    if (category !== 'publique') {
      if (headcount <= 50) {
        appliedRate = d((rule?.parameters?.rateSmall as number | string | undefined) ?? '3');
        categoryLabel = 'Entreprise privée ≤ 50 travailleurs (3%)';
      } else if (headcount <= 300) {
        appliedRate = d((rule?.parameters?.rateMedium as number | string | undefined) ?? '2');
        categoryLabel = 'Entreprise privée 51 à 300 travailleurs (2%)';
      } else {
        appliedRate = d((rule?.parameters?.rateLarge as number | string | undefined) ?? '1');
        categoryLabel = 'Entreprise privée > 300 travailleurs (1%)';
      }
    }

    taxableBase = payroll;
    const contribution = payroll.times(appliedRate).div(100);
    grossTax = contribution;
    netAmountDue = contribution;

    steps.push(
      makeStep(1, 'Effectif déclaré', `${headcount} travailleur(s) — ${categoryLabel}`, new Decimal(headcount), currency),
      makeStep(2, 'Masse salariale brute', 'Assiette INPP', payroll, currency),
      makeStep(3, `Cotisation INPP (${appliedRate.toFixed(1)}%)`, `${payroll.toFixed(2)} × ${appliedRate.toFixed(2)}%`, contribution, currency),
    );
  } else if (type === 'ONEM') {
    const eligiblePayroll = d(ctx.inputs.eligiblePayroll as number | string);
    const rate = d(rule?.ratePercent ?? '0.2');
    const contribution = eligiblePayroll.times(rate).div(100);

    taxableBase = eligiblePayroll;
    grossTax = contribution;
    netAmountDue = contribution;

    steps.push(
      makeStep(1, 'Rémunération éligible ONEM', 'Masse salariale mensuelle soumise', eligiblePayroll, currency),
      makeStep(2, `Contribution ONEM (${rate.toFixed(2)}%)`, `${eligiblePayroll.toFixed(2)} × ${rate.toFixed(2)}%`, contribution, currency),
    );
  } else {
    // GENERIC configurable calculator
    const base = d(ctx.inputs.taxableBase as number | string);
    const rate = d(rule?.ratePercent ?? '0');
    const fixedAmt = d(rule?.fixedAmount ?? '0');
    const credits = d(ctx.inputs.credits as number | string);
    const adj = d(ctx.inputs.adjustments as number | string);

    taxableBase = base;
    let computed = base.times(rate).div(100).plus(fixedAmt);
    const minAmt = d(rule?.minimumAmount ?? '0');
    if (base.greaterThan(0) && minAmt.greaterThan(0) && computed.lessThan(minAmt)) {
      computed = minAmt;
    }

    grossTax = computed;
    creditsApplied = credits;
    adjustments = adj;
    const rawNet = computed.minus(credits).plus(adj);
    netAmountDue = Decimal.max(0, rawNet);
    creditCarryForward = rawNet.lessThan(0) ? rawNet.abs() : new Decimal(0);

    steps.push(
      makeStep(1, 'Base imposable / assiette', 'Montant de référence saisi', base, currency),
      makeStep(2, `Montant brut calculé (${rate.toFixed(2)}%)`, `${base.toFixed(2)} × ${rate.toFixed(2)}% + fixe ${fixedAmt.toFixed(2)}`, computed, currency),
      makeStep(3, 'Crédits / acomptes déductibles', 'Imputations', credits, currency),
      makeStep(4, 'Régularisations', 'Ajustements (+/-)', adj, currency),
      makeStep(5, 'Montant net dû', 'Montant brut - Crédits + Régularisations', netAmountDue, currency),
    );
  }

  const controlChecks = runControlChecks(ctx, taxableBase);
  const ruleCheck = controlChecks.find((c) => c.code === 'RULE_VERIFIED');
  const hasBlockingFailure = controlChecks.some((c) => !c.passed && c.severity === 'bloquant');

  return {
    calculatorType: type,
    currency,
    taxableBase: roundMoney(taxableBase, currency),
    grossTax: roundMoney(grossTax, currency),
    creditsApplied: roundMoney(creditsApplied, currency),
    adjustments: roundMoney(adjustments, currency),
    netAmountDue: roundMoney(netAmountDue, currency),
    creditCarryForward: roundMoney(creditCarryForward, currency),
    steps,
    controlChecks,
    validationStatus: hasBlockingFailure ? 'bloque_regle_a_confirmer' : 'valide',
    blockingReason:
      ruleCheck && !ruleCheck.passed
        ? 'Règle réglementaire à confirmer'
        : hasBlockingFailure
          ? controlChecks.find((c) => !c.passed && c.severity === 'bloquant')?.message
          : undefined,
  };
}
