import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, Info, Save } from 'lucide-react';
import { apiRequest, type BootstrapData } from '../lib/api';
import type { CalculateTaxResult } from '../engine/taxEngine';
import type { TaxRule } from '../types/domain';
import { formatMoney } from '../engine/money';

interface CalculatorsViewProps {
  data: BootstrapData;
  initialObligationId?: string;
  selectedPeriodId: string;
  onRefresh: () => Promise<void>;
}

const DEFAULT_INPUTS: Record<string, Record<string, string | number>> = {
  TVA: {
    taxableSales: '0',
    exemptSales: '0',
    taxablePurchases: '0',
    priorCredit: '0',
    adjustments: '0',
  },
  IRPP: {
    salaryIncome: '0',
    otherIncome: '0',
    exemptAllowances: '0',
    dependentsCount: 0,
    withholdings: '0',
    installments: '0',
    adjustments: '0',
  },
  IS: {
    accountingProfit: '0',
    reintegrations: '0',
    deductions: '0',
    turnover: '0',
    installments: '0',
  },
  CNSS: {
    eligiblePayroll: '0',
  },
  INPP: {
    headcount: 10,
    enterpriseCategory: 'privee',
    payroll: '0',
  },
  ONEM: {
    eligiblePayroll: '0',
  },
  GENERIC: {
    taxableBase: '0',
    credits: '0',
    adjustments: '0',
  },
};

export function CalculatorsView({
  data,
  initialObligationId,
  selectedPeriodId,
  onRefresh,
}: CalculatorsViewProps) {
  const activeObligations = useMemo(() => {
    const activeIds = new Set(data.companyObligations.filter((c) => c.isActive).map((c) => c.obligationId));
    return data.obligations.filter((o) => activeIds.has(o.id) || o.id === initialObligationId);
  }, [data.obligations, data.companyObligations, initialObligationId]);

  const [obligationId, setObligationId] = useState<string>(
    initialObligationId ?? activeObligations[0]?.id ?? data.obligations[0]?.id ?? '',
  );
  const [periodId, setPeriodId] = useState<string>(selectedPeriodId);
  const [inputs, setInputs] = useState<Record<string, string | number>>({});
  const [preview, setPreview] = useState<CalculateTaxResult | null>(null);
  const [appliedRule, setAppliedRule] = useState<TaxRule | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedObligation = data.obligations.find((o) => o.id === obligationId) ?? data.obligations[0];

  useEffect(() => {
    if (initialObligationId) {
      setObligationId(initialObligationId);
    }
  }, [initialObligationId]);

  useEffect(() => {
    if (!selectedObligation) return;
    // Adapter la période automatiquement si annuelle vs mensuelle
    const matchingPeriod = data.periods.find((p) => {
      if (selectedObligation.periodicity === 'annuelle') return p.periodType === 'annuelle';
      return p.id === periodId && p.periodType === 'mensuelle';
    }) ?? data.periods.find((p) => p.periodType === (selectedObligation.periodicity === 'annuelle' ? 'annuelle' : 'mensuelle'));

    if (matchingPeriod && matchingPeriod.id !== periodId) {
      setPeriodId(matchingPeriod.id);
    }

    setInputs({ ...(DEFAULT_INPUTS[selectedObligation.calculatorType] ?? DEFAULT_INPUTS.GENERIC) });
    setPreview(null);
    setFeedback(null);
  }, [obligationId]);

  async function runPreview(e?: FormEvent) {
    if (e) e.preventDefault();
    if (!selectedObligation) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ result: CalculateTaxResult; taxRule: TaxRule | null }>(
        '/api/calculations/preview',
        {
          method: 'POST',
          body: JSON.stringify({ obligationId: selectedObligation.id, periodId, inputs }),
        },
      );
      setPreview(res.result);
      setAppliedRule(res.taxRule);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur de simulation.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveCalculation() {
    if (!selectedObligation) return;
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest('/api/calculations', {
        method: 'POST',
        body: JSON.stringify({ obligationId: selectedObligation.id, periodId, inputs }),
      });
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: 'Calcul fiscal validé et enregistré sur l’échéance de la période.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Validation bloquée.' });
    } finally {
      setSaving(false);
    }
  }

  function updateField(key: string, val: string | number) {
    setInputs((prev) => ({ ...prev, [key]: val }));
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Calculateurs Fiscaux et Sociaux</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Calculs centralisés côté serveur en décimales exactes, avec détails étape par étape et contrôles réglementaires.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3 rounded-md text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
              : 'bg-red-50 border-red-200 text-[#DC2626]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Formulaire */}
        <form onSubmit={runPreview} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-slate-200">
            <div>
              <label htmlFor="calc-ob" className="block text-xs font-medium text-slate-700 mb-1">
                Obligation
              </label>
              <select
                id="calc-ob"
                value={obligationId}
                onChange={(e) => setObligationId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {data.obligations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} — {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="calc-per" className="block text-xs font-medium text-slate-700 mb-1">
                Période
              </label>
              <select
                id="calc-per"
                value={periodId}
                onChange={(e) => setPeriodId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {data.periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedObligation?.calculatorType === 'TVA' && (
            <div className="space-y-3">
              <FieldInput label="Ventes taxables (HT)" id="tva-sales" value={inputs.taxableSales ?? ''} onChange={(v) => updateField('taxableSales', v)} />
              <FieldInput label="Ventes exonérées / Exportations" id="tva-exempt" value={inputs.exemptSales ?? ''} onChange={(v) => updateField('exemptSales', v)} />
              <FieldInput label="Achats & charges déductibles (HT)" id="tva-purch" value={inputs.taxablePurchases ?? ''} onChange={(v) => updateField('taxablePurchases', v)} />
              <FieldInput label="Crédit de TVA antérieur reporté" id="tva-cred" value={inputs.priorCredit ?? ''} onChange={(v) => updateField('priorCredit', v)} />
              <FieldInput label="Régularisations (+/-)" id="tva-adj" value={inputs.adjustments ?? ''} onChange={(v) => updateField('adjustments', v)} />
            </div>
          )}

          {selectedObligation?.calculatorType === 'IRPP' && (
            <div className="space-y-3">
              <FieldInput label="Revenus salariaux bruts imposables" id="ipr-sal" value={inputs.salaryIncome ?? ''} onChange={(v) => updateField('salaryIncome', v)} />
              <FieldInput label="Autres catégories de revenus" id="ipr-other" value={inputs.otherIncome ?? ''} onChange={(v) => updateField('otherIncome', v)} />
              <FieldInput label="Indemnités légales exonérées" id="ipr-ex" value={inputs.exemptAllowances ?? ''} onChange={(v) => updateField('exemptAllowances', v)} />
              <FieldInput label="Personnes à charge (max 9)" id="ipr-dep" value={inputs.dependentsCount ?? 0} onChange={(v) => updateField('dependentsCount', v)} />
              <FieldInput label="Retenues déjà effectuées" id="ipr-ret" value={inputs.withholdings ?? ''} onChange={(v) => updateField('withholdings', v)} />
              <FieldInput label="Acomptes versés" id="ipr-acc" value={inputs.installments ?? ''} onChange={(v) => updateField('installments', v)} />
              <FieldInput label="Régularisation (+/-)" id="ipr-adj" value={inputs.adjustments ?? ''} onChange={(v) => updateField('adjustments', v)} />
            </div>
          )}

          {selectedObligation?.calculatorType === 'IS' && (
            <div className="space-y-3">
              <FieldInput label="Résultat comptable avant impôt" id="is-prof" value={inputs.accountingProfit ?? ''} onChange={(v) => updateField('accountingProfit', v)} />
              <FieldInput label="Réintégrations fiscales" id="is-rein" value={inputs.reintegrations ?? ''} onChange={(v) => updateField('reintegrations', v)} />
              <FieldInput label="Déductions fiscales" id="is-ded" value={inputs.deductions ?? ''} onChange={(v) => updateField('deductions', v)} />
              <FieldInput label="Chiffre d’affaires annuel (pour impôt minimum 1%)" id="is-ca" value={inputs.turnover ?? ''} onChange={(v) => updateField('turnover', v)} />
              <FieldInput label="Acomptes provisionnels versés" id="is-acc" value={inputs.installments ?? ''} onChange={(v) => updateField('installments', v)} />
            </div>
          )}

          {selectedObligation?.calculatorType === 'CNSS' && (
            <div className="space-y-3">
              <FieldInput label="Masse salariale brute soumise (CDF/USD)" id="cnss-pay" value={inputs.eligiblePayroll ?? ''} onChange={(v) => updateField('eligiblePayroll', v)} />
            </div>
          )}

          {selectedObligation?.calculatorType === 'INPP' && (
            <div className="space-y-3">
              <FieldInput label="Effectif salarié actif" id="inpp-hc" value={inputs.headcount ?? 10} onChange={(v) => updateField('headcount', v)} />
              <div>
                <label htmlFor="inpp-cat" className="block text-xs font-medium text-slate-700 mb-1">
                  Catégorie d’entreprise
                </label>
                <select
                  id="inpp-cat"
                  value={String(inputs.enterpriseCategory ?? 'privee')}
                  onChange={(e) => updateField('enterpriseCategory', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="privee">Entreprise privée (3% / 2% / 1%)</option>
                  <option value="publique">Entreprise publique (0%)</option>
                </select>
              </div>
              <FieldInput label="Masse salariale brute" id="inpp-pay" value={inputs.payroll ?? ''} onChange={(v) => updateField('payroll', v)} />
            </div>
          )}

          {selectedObligation?.calculatorType === 'ONEM' && (
            <div className="space-y-3">
              <FieldInput label="Rémunération éligible ONEM" id="onem-pay" value={inputs.eligiblePayroll ?? ''} onChange={(v) => updateField('eligiblePayroll', v)} />
            </div>
          )}

          {selectedObligation?.calculatorType === 'GENERIC' && (
            <div className="space-y-3">
              <FieldInput label="Base imposable / assiette" id="gen-base" value={inputs.taxableBase ?? ''} onChange={(v) => updateField('taxableBase', v)} />
              <FieldInput label="Crédits / acomptes imputables" id="gen-cred" value={inputs.credits ?? ''} onChange={(v) => updateField('credits', v)} />
              <FieldInput label="Régularisations (+/-)" id="gen-adj" value={inputs.adjustments ?? ''} onChange={(v) => updateField('adjustments', v)} />
            </div>
          )}

          <div className="pt-2 flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2.5 px-4 bg-[#0B192C] hover:bg-slate-800 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Calculator className="h-4 w-4 shrink-0" />
              <span>{loading ? 'Calcul en cours...' : 'Calculer et vérifier'}</span>
            </button>

            {preview && preview.validationStatus === 'valide' && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveCalculation}
                className="flex-1 py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="h-4 w-4 shrink-0" />
                <span>{saving ? 'Validation...' : 'Enregistrer le calcul'}</span>
              </button>
            )}
          </div>
        </form>

        {/* Résultats détaillés & contrôles */}
        <div className="lg:col-span-7 space-y-4">
          {!preview ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-xs text-slate-500">
              Saisissez les données de l’assiette à gauche puis cliquez sur <strong>« Calculer et vérifier »</strong> pour afficher la décomposition réglementaire étape par étape.
            </div>
          ) : (
            <>
              {preview.validationStatus !== 'valide' && (
                <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-[#DC2626]">
                      Validation fiscale bloquée : {preview.blockingReason ?? 'Règle réglementaire à confirmer'}
                    </div>
                    <p className="text-xs text-red-800 mt-1">
                      L’enregistrement officiel est interdit tant que la règle applicable et l’applicabilité entreprise ne sont pas vérifiées dans « Paramètres fiscaux ».
                    </p>
                  </div>
                </div>
              )}

              {/* Synthèse du calcul */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">
                      Barème appliqué :{' '}
                      <span className="font-mono text-slate-800">
                        {appliedRule ? `${appliedRule.versionCode} (${appliedRule.legalReference})` : 'Aucun barème actif'}
                      </span>
                    </div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      Net à payer : {formatMoney(preview.netAmountDue, preview.currency)}
                    </div>
                  </div>
                  {Number(preview.creditCarryForward) > 0 && (
                    <div className="text-right">
                      <div className="text-xs text-slate-500">Crédit / Excédent à reporter</div>
                      <div className="text-base font-semibold font-mono tabular-nums text-[#15803D]">
                        {formatMoney(preview.creditCarryForward, preview.currency)}
                      </div>
                    </div>
                  )}
                </div>

                {/* Étapes détaillées */}
                <h3 className="text-xs font-semibold text-slate-700 mt-4 mb-2">
                  Étapes détaillées du calcul ({preview.steps.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3">#</th>
                        <th className="py-2 pr-3">Libellé</th>
                        <th className="py-2 pr-3">Formule / Détail</th>
                        <th className="py-2 text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.steps.map((s) => (
                        <tr key={s.order}>
                          <td className="py-2 pr-3 font-mono text-slate-400">{s.order}</td>
                          <td className="py-2 pr-3 font-medium text-slate-900">{s.label}</td>
                          <td className="py-2 pr-3 text-slate-600">{s.formula}</td>
                          <td className="py-2 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                            {formatMoney(s.amount, s.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Contrôles réglementaires */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="text-xs font-semibold text-slate-900 mb-3">
                  Contrôles automatiques de conformité ({preview.controlChecks.length})
                </h3>
                <div className="space-y-2">
                  {preview.controlChecks.map((chk) => (
                    <div
                      key={chk.code}
                      className="flex items-start gap-2.5 text-xs py-1.5 border-b border-slate-100 last:border-b-0"
                    >
                      {chk.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0 mt-0.5" />
                      ) : chk.severity === 'bloquant' ? (
                        <AlertTriangle className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
                      ) : (
                        <Info className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5" />
                      )}
                      <div>
                        <span className="font-medium text-slate-900">{chk.label} : </span>
                        <span className={chk.passed ? 'text-slate-600' : chk.severity === 'bloquant' ? 'text-[#DC2626] font-medium' : 'text-[#D97706]'}>
                          {chk.message}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function FieldInput({
  label,
  id,
  value,
  onChange,
}: {
  label: string;
  id: string;
  value: string | number;
  onChange: (val: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-700 mb-1">
        {label}
      </label>
      <input
        id={id}
        type="number"
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
      />
    </div>
  );
}
