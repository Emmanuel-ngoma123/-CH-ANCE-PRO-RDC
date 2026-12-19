import { AlertTriangle, CheckCircle2, Clock, FileCheck, Lock, XCircle } from 'lucide-react';
import type { CurrencyCode, ObligationPeriodStatus, ReminderStage, TaskStatus } from '../types/domain';
import { formatMoney } from '../engine/money';

export function ObligationStatusLabel({ status }: { status: ObligationPeriodStatus }) {
  switch (status) {
    case 'payee':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Payée</span>
        </span>
      );
    case 'payee_partiellement':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D97706]">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Payée partiellement</span>
        </span>
      );
    case 'declaree':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
          <FileCheck className="h-3.5 w-3.5 shrink-0" />
          <span>Déclarée</span>
        </span>
      );
    case 'calculee':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Calculée</span>
        </span>
      );
    case 'en_retard':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DC2626]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>En retard</span>
        </span>
      );
    case 'bloquee':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DC2626]">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>Règle à confirmer</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>À calculer</span>
        </span>
      );
  }
}

export function ReminderStageText({ stage }: { stage: ReminderStage | null }) {
  if (!stage) return <span className="text-xs text-slate-400">—</span>;
  const color =
    stage === 'Retard' || stage === 'Jour J'
      ? 'text-[#DC2626] font-semibold'
      : stage === 'J-1' || stage === 'J-5'
        ? 'text-[#D97706] font-medium'
        : 'text-slate-700 font-medium';
  return <span className={`text-xs font-mono tabular-nums ${color}`}>{stage}</span>;
}

export function TaskStatusText({ status }: { status: TaskStatus }) {
  switch (status) {
    case 'terminee':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#15803D]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Terminée</span>
        </span>
      );
    case 'en_cours':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8]">
          <Clock className="h-3.5 w-3.5" />
          <span>En cours</span>
        </span>
      );
    case 'annulee':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
          <XCircle className="h-3.5 w-3.5" />
          <span>Annulée</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#D97706]">
          <Clock className="h-3.5 w-3.5" />
          <span>À faire</span>
        </span>
      );
  }
}

export function SeparatedCurrencyTotals({
  cdf,
  usd,
  size = 'md',
}: {
  cdf: string;
  usd: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const cls =
    size === 'lg'
      ? 'text-xl font-semibold'
      : size === 'sm'
        ? 'text-xs font-medium'
        : 'text-sm font-semibold';

  return (
    <div className="space-y-0.5 font-mono tabular-nums">
      <div className={`${cls} text-slate-900`}>{formatMoney(usd, 'USD' as CurrencyCode)}</div>
      <div className="text-xs font-medium text-slate-600">{formatMoney(cdf, 'CDF' as CurrencyCode)}</div>
    </div>
  );
}
