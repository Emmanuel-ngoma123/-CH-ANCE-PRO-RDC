import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  FileCheck2,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import type { BootstrapData } from '../lib/api';
import type { CurrencyCode } from '../types/domain';
import { formatMoney, sumSeparatedByCurrency } from '../engine/money';
import { ObligationStatusLabel, TaskStatusText } from '../components/StatusText';
import {
  AuthorityDonutChart,
  FiscalEvolutionChart,
  FiscalVsSocialLineChart,
  ObligationStatusRingChart,
  type AuthoritySlice,
  type ChartSeriesPoint,
  type DualLinePoint,
} from '../components/Charts';

interface DashboardViewProps {
  data: BootstrapData;
  selectedPeriodId: string;
  onSelectPeriod: (periodId: string) => void;
  onNavigate: (tab: string, context?: { obligationId?: string; periodId?: string }) => void;
}

const MONTH_SHORT_FR = [
  'Jan',
  'Fév',
  'Mar',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Août',
  'Sep',
  'Oct',
  'Nov',
  'Déc',
];

const KINSHASA_BANNER_URL = '/src/assets/images/kinshasa_skyline_banner_1797703083780.jpg';

function getDaysDiff(targetIso: string, todayIso: string): number {
  const t = new Date(`${targetIso}T00:00:00Z`).getTime();
  const n = new Date(`${todayIso}T00:00:00Z`).getTime();
  return Math.round((t - n) / 86_400_000);
}

function formatCountdownLabel(dueDate: string, todayIso: string): { text: string; tone: 'danger' | 'warn' | 'calm' } {
  const diff = getDaysDiff(dueDate, todayIso);
  if (diff < 0) {
    return { text: `Retard de ${Math.abs(diff)} j`, tone: 'danger' };
  }
  if (diff === 0) {
    return { text: 'Échéance aujourd’hui', tone: 'danger' };
  }
  if (diff <= 5) {
    return { text: `Dans ${diff} jour${diff > 1 ? 's' : ''}`, tone: 'warn' };
  }
  return { text: `Dans ${diff} jours`, tone: 'calm' };
}

export function DashboardView({
  data,
  selectedPeriodId,
  onSelectPeriod,
  onNavigate,
}: DashboardViewProps) {
  const [chartCurrency, setChartCurrency] = useState<CurrencyCode>(data.company.primaryCurrency);
  const [evolutionMode, setEvolutionMode] = useState<'monthly' | 'annual'>('monthly');
  const [feedTab, setFeedTab] = useState<'activities' | 'tasks'>('activities');
  const [bannerError, setBannerError] = useState(false);

  const obMap = useMemo(() => new Map(data.obligations.map((o) => [o.id, o])), [data.obligations]);
  const authMap = useMemo(() => new Map(data.authorities.map((a) => [a.id, a])), [data.authorities]);
  const periodMap = useMemo(() => new Map(data.periods.map((p) => [p.id, p])), [data.periods]);

  const activePeriod = periodMap.get(selectedPeriodId) ?? data.periods[0];
  const periodOps = useMemo(
    () => data.obligationsPeriods.filter((op) => op.periodId === selectedPeriodId),
    [data.obligationsPeriods, selectedPeriodId],
  );

  // Devises strictement séparées : calculé, déclaré, dû effectif, payé, solde
  const dueTotals = useMemo(
    () =>
      sumSeparatedByCurrency(
        periodOps.map((op) => ({
          amount: Number(op.declaredAmount) > 0 ? op.declaredAmount : op.calculatedAmount,
          currency: op.currency,
        })),
      ),
    [periodOps],
  );
  const paidTotals = useMemo(
    () => sumSeparatedByCurrency(periodOps.map((op) => ({ amount: op.paidAmount, currency: op.currency }))),
    [periodOps],
  );
  const balanceTotals = useMemo(
    () => sumSeparatedByCurrency(periodOps.map((op) => ({ amount: op.remainingBalance, currency: op.currency }))),
    [periodOps],
  );

  const overdueOps = useMemo(
    () => data.obligationsPeriods.filter((op) => op.status === 'en_retard'),
    [data.obligationsPeriods],
  );

  // Calcul réel de l'évolution vs période mensuelle précédente (dans la devise sélectionnée)
  const previousMonthlyDelta = useMemo(() => {
    if (!activePeriod || activePeriod.periodType !== 'mensuelle') return null;
    const sortedMonthly = data.periods
      .filter((p) => p.periodType === 'mensuelle')
      .sort((a, b) => a.code.localeCompare(b.code));
    const idx = sortedMonthly.findIndex((p) => p.id === activePeriod.id);
    if (idx <= 0) return null;
    const prev = sortedMonthly[idx - 1];
    const currSum = periodOps
      .filter((op) => op.currency === chartCurrency)
      .reduce((acc, op) => acc + Math.max(Number(op.declaredAmount), Number(op.calculatedAmount)), 0);
    const prevSum = data.obligationsPeriods
      .filter((op) => op.periodId === prev.id && op.currency === chartCurrency)
      .reduce((acc, op) => acc + Math.max(Number(op.declaredAmount), Number(op.calculatedAmount)), 0);
    if (prevSum <= 0) return null;
    const pct = ((currSum - prevSum) / prevSum) * 100;
    return {
      pct,
      prevLabel: prev.label,
    };
  }, [activePeriod, data.periods, data.obligationsPeriods, periodOps, chartCurrency]);

  const primaryCurrencyDue = Number(chartCurrency === 'USD' ? dueTotals.USD : dueTotals.CDF);
  const primaryCurrencyPaid = Number(chartCurrency === 'USD' ? paidTotals.USD : paidTotals.CDF);
  const paidPercent =
    primaryCurrencyDue > 0 ? Math.min(100, Math.round((primaryCurrencyPaid / primaryCurrencyDue) * 100)) : 0;

  const nextUnpaidDueDate = useMemo(() => {
    const unpaid = periodOps
      .filter((op) => Number(op.remainingBalance) > 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return unpaid[0]?.dueDate ?? null;
  }, [periodOps]);

  const todayStr = new Date().toISOString().slice(0, 10);

  // Répartition par administration (DGI, CNSS, INPP, ONEM, Autres) dans chartCurrency
  const authoritySlices: AuthoritySlice[] = useMemo(() => {
    const palette: Record<string, { label: string; color: string }> = {
      DGI: { label: 'DGI', color: '#1D4ED8' },
      CNSS: { label: 'CNSS', color: '#16A34A' },
      INPP: { label: 'INPP', color: '#F59E0B' },
      ONEM: { label: 'ONEM', color: '#7C3AED' },
    };
    const buckets = new Map<string, number>();

    for (const op of periodOps) {
      if (op.currency !== chartCurrency) continue;
      const val = Math.max(Number(op.declaredAmount), Number(op.calculatedAmount));
      if (val <= 0) continue;
      const ob = obMap.get(op.obligationId);
      const auth = ob ? authMap.get(ob.authorityId) : undefined;
      const key = auth && palette[auth.shortName] ? auth.shortName : 'AUTRES';
      buckets.set(key, (buckets.get(key) ?? 0) + val);
    }

    const orderedKeys = ['DGI', 'CNSS', 'INPP', 'ONEM', 'AUTRES'];
    const result: AuthoritySlice[] = [];
    for (const key of orderedKeys) {
      const amt = buckets.get(key) ?? 0;
      if (amt > 0 || key !== 'AUTRES') {
        if (amt > 0) {
          result.push({
            id: key,
            label: key === 'AUTRES' ? 'Autres (DGRAD / Prov.)' : palette[key].label,
            amount: amt,
            color: key === 'AUTRES' ? '#0EA5E9' : palette[key].color,
          });
        }
      }
    }
    return result;
  }, [periodOps, chartCurrency, obMap, authMap]);

  // Séries mensuelles & annuelles
  const monthlySeries: ChartSeriesPoint[] = useMemo(() => {
    const monthlyPeriods = data.periods
      .filter((p) => p.periodType === 'mensuelle')
      .sort((a, b) => a.code.localeCompare(b.code));

    return monthlyPeriods.map((p) => {
      const ops = data.obligationsPeriods.filter((op) => op.periodId === p.id && op.currency === chartCurrency);
      const monthLabel = p.month ? MONTH_SHORT_FR[p.month - 1] ?? p.code : p.code;
      return {
        label: monthLabel,
        calculated: ops.reduce((acc, o) => acc + Number(o.calculatedAmount), 0),
        declared: ops.reduce((acc, o) => acc + Number(o.declaredAmount), 0),
        paid: ops.reduce((acc, o) => acc + Number(o.paidAmount), 0),
      };
    });
  }, [data.periods, data.obligationsPeriods, chartCurrency]);

  const annualSeries: ChartSeriesPoint[] = useMemo(() => {
    const years = Array.from(new Set(data.periods.map((p) => p.year))).sort();
    return years.map((yr) => {
      const periodIds = new Set(data.periods.filter((p) => p.year === yr).map((p) => p.id));
      const ops = data.obligationsPeriods.filter(
        (op) => periodIds.has(op.periodId) && op.currency === chartCurrency,
      );
      return {
        label: String(yr),
        calculated: ops.reduce((acc, o) => acc + Number(o.calculatedAmount), 0),
        declared: ops.reduce((acc, o) => acc + Number(o.declaredAmount), 0),
        paid: ops.reduce((acc, o) => acc + Number(o.paidAmount), 0),
      };
    });
  }, [data.periods, data.obligationsPeriods, chartCurrency]);

  // Série Charges fiscales vs sociales
  const fiscalVsSocialSeries: DualLinePoint[] = useMemo(() => {
    const socialCodes = new Set(['CNSS', 'INPP', 'ONEM']);
    const monthlyPeriods = data.periods
      .filter((p) => p.periodType === 'mensuelle')
      .sort((a, b) => a.code.localeCompare(b.code));

    return monthlyPeriods.map((p) => {
      const ops = data.obligationsPeriods.filter((op) => op.periodId === p.id && op.currency === chartCurrency);
      let fiscal = 0;
      let social = 0;
      for (const op of ops) {
        const amt = Math.max(Number(op.declaredAmount), Number(op.calculatedAmount));
        const ob = obMap.get(op.obligationId);
        const auth = ob ? authMap.get(ob.authorityId) : undefined;
        if (auth && socialCodes.has(auth.shortName)) {
          social += amt;
        } else {
          fiscal += amt;
        }
      }
      const monthLabel = p.month ? MONTH_SHORT_FR[p.month - 1] ?? p.code : p.code;
      return { label: monthLabel, fiscal, social };
    });
  }, [data.periods, data.obligationsPeriods, chartCurrency, obMap, authMap]);

  // Prochaines échéances non soldées
  const upcomingOps = useMemo(() => {
    return [...data.obligationsPeriods]
      .filter((op) => op.status !== 'payee')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 5);
  }, [data.obligationsPeriods]);

  // Compteurs de statut sur la période sélectionnée
  const statusCounts = useMemo(() => {
    let paid = 0;
    let pendingPay = 0;
    let overdue = 0;
    let toCalc = 0;
    for (const op of periodOps) {
      if (op.status === 'payee') paid += 1;
      else if (op.status === 'en_retard') overdue += 1;
      else if (op.status === 'a_calculer' || op.status === 'bloquee') toCalc += 1;
      else pendingPay += 1;
    }
    return { paid, pendingPay, overdue, toCalc };
  }, [periodOps]);

  // Base imposable la plus récente par obligationPeriodId
  const latestCalcMap = useMemo(() => {
    const map = new Map<string, string>();
    const sorted = [...data.taxCalculations].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const calc of sorted) {
      if (!map.has(calc.obligationPeriodId)) {
        map.set(calc.obligationPeriodId, calc.taxableBase);
      }
    }
    return map;
  }, [data.taxCalculations]);

  // Principales obligations de la période triées par montant dû puis échéance
  const detailOps = useMemo(() => {
    return [...periodOps]
      .sort((a, b) => {
        const va = Math.max(Number(a.declaredAmount), Number(a.calculatedAmount));
        const vb = Math.max(Number(b.declaredAmount), Number(b.calculatedAmount));
        if (vb !== va) return vb - va;
        return a.dueDate.localeCompare(b.dueDate);
      })
      .slice(0, 6);
  }, [periodOps]);

  const todaysTasks = useMemo(
    () =>
      data.tasks
        .filter((t) => t.status !== 'terminee' && t.status !== 'annulee')
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .slice(0, 5),
    [data.tasks],
  );

  const periodProgressPct = useMemo(() => {
    if (periodOps.length === 0) return 0;
    return Math.round((statusCounts.paid / periodOps.length) * 100);
  }, [periodOps.length, statusCounts.paid]);

  const secondCurrency: CurrencyCode = chartCurrency === 'USD' ? 'CDF' : 'USD';
  const isPeriodSettled =
    periodOps.length > 0 &&
    overdueOps.length === 0 &&
    Number(balanceTotals.USD) === 0 &&
    Number(balanceTotals.CDF) === 0 &&
    (Number(dueTotals.USD) > 0 || Number(dueTotals.CDF) > 0);

  return (
    <div className="space-y-5">
      {/* En-tête de pilotage */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Tableau de bord fiscal et social
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {data.company.name} · NIF {data.company.nif} · Période : {activePeriod?.label ?? '—'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Devise d'affichage des graphiques"
            className="inline-flex items-center gap-1 p-1 bg-slate-200/80 rounded-lg"
          >
            {(['USD', 'CDF'] as const).map((curr) => (
              <button
                key={curr}
                type="button"
                onClick={() => setChartCurrency(curr)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  chartCurrency === curr
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {curr === 'USD' ? 'USD ($)' : 'FC (CDF)'}
              </button>
            ))}
          </div>

          <select
            id="dash-period"
            aria-label="Période du tableau de bord"
            value={selectedPeriodId}
            onChange={(e) => onSelectPeriod(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          >
            {data.periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.status === 'cloturee' ? 'Clôturée' : 'Ouverte'})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onNavigate('calculators')}
            className="px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Nouveau calcul fiscal
          </button>
        </div>
      </div>

      {/* Ligne 1 : 4 Cartes KPI exécutives */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1 : Total des obligations du mois */}
        <div className="relative overflow-hidden bg-gradient-to-br from-white via-[#F8FBFF] to-[#E8F1FF] border border-blue-200/80 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Calculator className="h-4 w-4" />
              </div>
              <div className="text-xs font-semibold text-slate-700 leading-snug">
                Total des obligations du mois
              </div>
            </div>
            <div className="text-[19px] font-bold font-mono tabular-nums text-slate-900 mt-3 whitespace-nowrap">
              {formatMoney(chartCurrency === 'USD' ? dueTotals.USD : dueTotals.CDF, chartCurrency)}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5 whitespace-nowrap">
              {formatMoney(secondCurrency === 'USD' ? dueTotals.USD : dueTotals.CDF, secondCurrency)}
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-blue-100/80 flex items-center gap-1.5 text-xs">
            <TrendingUp className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
            {previousMonthlyDelta ? (
              <span className="font-medium text-[#1D4ED8]">
                {previousMonthlyDelta.pct >= 0 ? '+' : ''}
                {previousMonthlyDelta.pct.toFixed(1).replace('.', ',')}% vs {previousMonthlyDelta.prevLabel}
              </span>
            ) : (
              <span className="text-slate-600">{periodOps.length} obligation(s) active(s)</span>
            )}
          </div>
        </div>

        {/* KPI 2 : Total payé */}
        <div className="relative overflow-hidden bg-gradient-to-br from-white via-[#F7FCF9] to-[#E3F9EC] border border-emerald-200/80 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#16A34A] text-white flex items-center justify-center shrink-0 shadow-xs">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <div className="text-xs font-semibold text-slate-700">Total payé</div>
            </div>
            <div className="text-[19px] font-bold font-mono tabular-nums text-slate-900 mt-3 whitespace-nowrap">
              {formatMoney(chartCurrency === 'USD' ? paidTotals.USD : paidTotals.CDF, chartCurrency)}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5 whitespace-nowrap">
              {formatMoney(secondCurrency === 'USD' ? paidTotals.USD : paidTotals.CDF, secondCurrency)}
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-emerald-100/80 flex items-center gap-1.5 text-xs text-[#15803D] font-medium">
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            <span>
              {primaryCurrencyDue > 0
                ? `${paidPercent}% du total (${chartCurrency})`
                : `${statusCounts.paid} obligation(s) soldée(s)`}
            </span>
          </div>
        </div>

        {/* KPI 3 : Reste à payer */}
        <div className="relative overflow-hidden bg-gradient-to-br from-white via-[#FFFDF7] to-[#FEF2D6] border border-amber-200/80 rounded-xl p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#F59E0B] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Wallet className="h-4 w-4" />
              </div>
              <div className="text-xs font-semibold text-slate-700">Reste à payer</div>
            </div>
            <div className="text-[19px] font-bold font-mono tabular-nums text-slate-900 mt-3 whitespace-nowrap">
              {formatMoney(
                chartCurrency === 'USD' ? balanceTotals.USD : balanceTotals.CDF,
                chartCurrency,
              )}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5 whitespace-nowrap">
              {formatMoney(
                secondCurrency === 'USD' ? balanceTotals.USD : balanceTotals.CDF,
                secondCurrency,
              )}
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-amber-100/80 flex items-center gap-1.5 text-xs text-[#B45309] font-medium">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>
              {nextUnpaidDueDate
                ? `À régler avant le ${nextUnpaidDueDate}`
                : 'Aucun solde en attente'}
            </span>
          </div>
        </div>

        {/* KPI 4 : Obligations en retard */}
        <button
          type="button"
          onClick={() => onNavigate('declarations')}
          className={`text-left relative overflow-hidden rounded-xl p-4 shadow-xs transition-colors flex flex-col justify-between cursor-pointer ${
            overdueOps.length > 0
              ? 'bg-gradient-to-br from-white via-[#FFF9F9] to-[#FEE2E2] border border-red-200 hover:border-red-300'
              : 'bg-gradient-to-br from-white via-[#F8FAFC] to-[#EEF2F7] border border-slate-200 hover:border-slate-300'
          }`}
        >
          <div>
            <div className="flex items-center gap-2.5">
              <div
                className={`w-9 h-9 rounded-lg text-white flex items-center justify-center shrink-0 shadow-xs ${
                  overdueOps.length > 0 ? 'bg-[#DC2626]' : 'bg-[#0B192C]'
                }`}
              >
                {overdueOps.length > 0 ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
              </div>
              <div className="text-xs font-semibold text-slate-700">Obligations en retard</div>
            </div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums mt-2.5 ${
                overdueOps.length > 0 ? 'text-[#DC2626]' : 'text-slate-900'
              }`}
            >
              {overdueOps.length}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">Toutes périodes ouvertes</div>
          </div>
          <div
            className={`mt-3 pt-2.5 border-t flex items-center justify-between text-xs font-medium ${
              overdueOps.length > 0
                ? 'border-red-100 text-[#DC2626]'
                : 'border-slate-200/70 text-slate-600'
            }`}
          >
            <span>
              {overdueOps.length > 0
                ? `${overdueOps.length} échéance(s) dépassée(s)`
                : 'Aucune échéance dépassée'}
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          </div>
        </button>
      </div>

      {/* Ligne 2 : Répartition Donut + Évolution Paiements + Prochaines Échéances (Dark Navy) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Répartition des charges par administration */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Répartition des charges par administration
            </h2>
            <span className="text-[11px] font-mono text-slate-500">{chartCurrency}</span>
          </div>
          <AuthorityDonutChart
            slices={authoritySlices}
            currency={chartCurrency}
            onEmptyAction={() => onNavigate('calculators')}
          />
        </div>

        {/* Évolution des paiements */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setEvolutionMode('monthly')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  evolutionMode === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mensuel
              </button>
              <button
                type="button"
                onClick={() => setEvolutionMode('annual')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  evolutionMode === 'annual'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Annuel
              </button>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md ${
                isPeriodSettled
                  ? 'bg-emerald-50 text-[#15803D]'
                  : overdueOps.length > 0
                    ? 'bg-red-50 text-[#DC2626]'
                    : 'bg-slate-100 text-slate-700'
              }`}
            >
              {isPeriodSettled ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Clock className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {isPeriodSettled
                  ? 'Paiements à jour ce mois-ci'
                  : overdueOps.length > 0
                    ? 'Régularisation requise'
                    : `${statusCounts.pendingPay + statusCounts.toCalc} échéance(s) ouverte(s)`}
              </span>
            </div>
          </div>

          <div className="flex-1">
            <FiscalEvolutionChart
              title={
                evolutionMode === 'monthly'
                  ? `Évolution des paiements (${chartCurrency})`
                  : `Cumul annuel (${chartCurrency})`
              }
              subtitle={
                evolutionMode === 'monthly'
                  ? 'Comparatif Calculé / Déclaré / Payé par mois'
                  : 'Total annuel des obligations enregistrées'
              }
              data={evolutionMode === 'monthly' ? monthlySeries : annualSeries}
              currency={chartCurrency}
            />
          </div>
        </div>

        {/* Prochaines Échéances — Panneau Dark Navy */}
        <div className="lg:col-span-3 bg-gradient-to-b from-[#0B192C] to-[#102642] text-white rounded-xl p-5 flex flex-col justify-between shadow-sm">
          <div>
            <div className="flex items-center gap-2.5 pb-3 border-b border-white/10">
              <div className="w-8 h-8 rounded-lg bg-[#1D4ED8] flex items-center justify-center shrink-0">
                <CalendarClock className="h-4 w-4 text-white" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">Prochaines Échéances</h2>
                <p className="text-[11px] text-slate-300">Suivi prioritaire</p>
              </div>
            </div>

            {upcomingOps.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-300">
                Toutes les échéances actives sont soldées.
              </div>
            ) : (
              <div className="divide-y divide-white/10 mt-1">
                {upcomingOps.map((op) => {
                  const ob = obMap.get(op.obligationId);
                  const per = periodMap.get(op.periodId);
                  const countdown = formatCountdownLabel(op.dueDate, todayStr);
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => onNavigate('declarations', { periodId: op.periodId })}
                      className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/5 rounded-md px-1.5 -mx-1.5 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-semibold ${
                            countdown.tone === 'danger'
                              ? 'text-red-300'
                              : countdown.tone === 'warn'
                                ? 'text-amber-300'
                                : 'text-sky-300'
                          }`}
                        >
                          {countdown.text}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-300">
                          {op.dueDate}
                        </div>
                        <div className="text-xs font-medium text-white truncate mt-0.5">
                          {ob?.code} — {per?.label ?? ''}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('calendar')}
            className="mt-4 w-full py-2 px-3 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>Voir tout le calendrier</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Ligne 3 : Statut des obligations + Détail des principales obligations + Activités & Tâches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Statut des obligations ce mois */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Statut des obligations</h2>
            <span className="text-[11px] text-slate-500">{periodOps.length} total</span>
          </div>
          <ObligationStatusRingChart
            paidCount={statusCounts.paid}
            pendingPaymentCount={statusCounts.pendingPay}
            overdueCount={statusCounts.overdue}
            toCalculateCount={statusCounts.toCalc}
          />
          <button
            type="button"
            onClick={() => onNavigate('obligations')}
            className="mt-4 text-xs font-medium text-[#1D4ED8] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Gérer le registre</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        {/* Détail des principales obligations */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Détail des principales obligations
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('declarations')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Tout traiter</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {detailOps.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Aucune obligation générée pour cette période.
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {detailOps.map((op) => {
                  const ob = obMap.get(op.obligationId);
                  const baseVal = latestCalcMap.get(op.id);
                  const dueAmt =
                    Number(op.declaredAmount) > 0 ? op.declaredAmount : op.calculatedAmount;
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() =>
                        onNavigate(op.status === 'a_calculer' ? 'calculators' : 'declarations', {
                          obligationId: op.obligationId,
                          periodId: op.periodId,
                        })
                      }
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {ob?.code} · {activePeriod?.label}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                          {baseVal ? `Base : ${formatMoney(baseVal, op.currency)} · ` : ''}
                          Dû : {formatMoney(dueAmt, op.currency)}
                        </div>
                      </div>
                      <ObligationStatusLabel status={op.status} />
                    </button>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 pr-2">Obligation</th>
                      <th className="py-2 px-2 text-right">Base</th>
                      <th className="py-2 px-2 text-right">Montant</th>
                      <th className="py-2 pl-2 text-right">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {detailOps.map((op) => {
                      const ob = obMap.get(op.obligationId);
                      const auth = ob ? authMap.get(ob.authorityId) : undefined;
                      const baseVal = latestCalcMap.get(op.id);
                      const dueAmt =
                        Number(op.declaredAmount) > 0 ? op.declaredAmount : op.calculatedAmount;
                      return (
                        <tr
                          key={op.id}
                          onClick={() =>
                            onNavigate(op.status === 'a_calculer' ? 'calculators' : 'declarations', {
                              obligationId: op.obligationId,
                              periodId: op.periodId,
                            })
                          }
                          className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 pr-2">
                            <div className="font-semibold text-slate-900 whitespace-nowrap">
                              {ob?.code}
                            </div>
                            <div className="text-[11px] text-slate-500 whitespace-nowrap">
                              {auth?.shortName}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                            {baseVal ? formatMoney(baseVal, op.currency) : '—'}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatMoney(dueAmt, op.currency)}
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            <ObligationStatusLabel status={op.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Activités Récentes & Tâches */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setFeedTab('activities')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  feedTab === 'activities'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Activités
              </button>
              <button
                type="button"
                onClick={() => setFeedTab('tasks')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  feedTab === 'tasks'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tâches ({todaysTasks.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(feedTab === 'activities' ? 'history' : 'tasks')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap cursor-pointer"
            >
              Voir tout
            </button>
          </div>

          {feedTab === 'activities' ? (
            data.auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Aucune activité enregistrée.</p>
            ) : (
              <div className="space-y-3">
                {data.auditLogs.slice(0, 4).map((log) => {
                  const isPay = log.action.includes('PAYMENT');
                  const isDecl = log.action.includes('DECLARATION');
                  const isCalc = log.action.includes('CALCULATION');
                  return (
                    <div key={log.id} className="flex items-start gap-2.5">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          isPay
                            ? 'bg-emerald-100 text-[#15803D]'
                            : isDecl
                              ? 'bg-blue-100 text-[#1D4ED8]'
                              : isCalc
                                ? 'bg-violet-100 text-violet-700'
                                : 'bg-amber-100 text-[#B45309]'
                        }`}
                      >
                        {isPay ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : isDecl ? (
                          <FileCheck2 className="h-3.5 w-3.5" />
                        ) : isCalc ? (
                          <Calculator className="h-3.5 w-3.5" />
                        ) : (
                          <Zap className="h-3.5 w-3.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-800 line-clamp-2">
                          {log.summary}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          {log.userName} · {log.createdAt.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : todaysTasks.length === 0 ? (
            <div className="py-6 text-center space-y-2">
              <p className="text-xs text-slate-500">Aucune tâche en attente.</p>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Planifier les tâches
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {todaysTasks.map((t) => (
                <div key={t.id} className="py-2 space-y-1">
                  <div className="text-xs font-medium text-slate-900 line-clamp-2 flex items-start gap-1.5">
                    <CheckSquare className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0 mt-0.5" />
                    <span>{t.title}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pl-5">
                    <span className="font-mono tabular-nums">{t.dueDate}</span>
                    <TaskStatusText status={t.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Ligne 4 : Charges fiscales & sociales + Bannière de synthèse RDC */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <FiscalVsSocialLineChart data={fiscalVsSocialSeries} currency={chartCurrency} />
        </div>

        <div className="lg:col-span-7 relative overflow-hidden bg-gradient-to-r from-white via-[#F8FAFC] to-[#EFF6FF] border border-slate-200 rounded-xl p-6 flex flex-col justify-between min-h-[210px]">
          {!bannerError && (
            <img
              src={KINSHASA_BANNER_URL}
              alt="Panorama de Kinshasa et Tour de l'Échangeur"
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="hidden sm:block absolute inset-y-0 right-0 w-1/2 h-full object-cover object-right opacity-85 pointer-events-none select-none"
            />
          )}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute inset-0 bg-gradient-to-r from-white via-white/95 to-white/35 pointer-events-none"
          />

          <div className="relative z-10 max-w-md space-y-3">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs ${
                  overdueOps.length > 0
                    ? 'bg-[#DC2626]'
                    : isPeriodSettled
                      ? 'bg-[#16A34A]'
                      : 'bg-[#1D4ED8]'
                }`}
              >
                {overdueOps.length > 0 ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {overdueOps.length > 0
                    ? `${overdueOps.length} obligation(s) nécessitent votre attention`
                    : isPeriodSettled
                      ? 'Votre situation fiscale est maîtrisée'
                      : `Pilotage de la période : ${activePeriod?.label ?? 'En cours'}`}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {overdueOps.length > 0
                    ? 'Traitez les échéances dépassées et importez les quittances bancaires pour sécuriser la conformité.'
                    : `${statusCounts.paid} obligation(s) soldée(s) sur ${periodOps.length} pour la période sélectionnée.`}
                </p>
              </div>
            </div>

            {/* Barre de progression réelle */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span>Avancement des règlements de la période</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {periodProgressPct}%
                </span>
              </div>
              <div className="h-2.5 w-full bg-slate-200/90 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    overdueOps.length > 0
                      ? 'bg-[#D97706]'
                      : periodProgressPct === 100
                        ? 'bg-[#16A34A]'
                        : 'bg-[#1D4ED8]'
                  }`}
                  style={{ width: `${Math.max(periodProgressPct, periodOps.length > 0 ? 4 : 0)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-5 pt-4 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-lg">
            <button
              type="button"
              onClick={() => onNavigate('calculators')}
              className="flex items-center gap-2 text-left hover:text-[#1D4ED8] transition-colors cursor-pointer"
            >
              <Clock className="h-4 w-4 text-[#1D4ED8] shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900">Gain de temps</div>
                <div className="text-[11px] text-slate-500">Calculs exacts DGI & sociaux</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="flex items-center gap-2 text-left hover:text-[#15803D] transition-colors cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 text-[#16A34A] shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900">Traçabilité</div>
                <div className="text-[11px] text-slate-500">Coffre privé & audit complet</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="flex items-center gap-2 text-left hover:text-[#1D4ED8] transition-colors cursor-pointer"
            >
              <TrendingUp className="h-4 w-4 text-[#1D4ED8] shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900">Reporting</div>
                <div className="text-[11px] text-slate-500">Exports PDF & Excel officiels</div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
