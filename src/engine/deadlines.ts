import type {
  Obligation,
  ObligationPeriod,
  Period,
  ReminderStage,
} from '../types/domain';

export function computeDueDateForPeriod(
  obligation: Pick<Obligation, 'defaultDueDay' | 'dueMonthOffset' | 'periodicity'>,
  period: Pick<Period, 'year' | 'month' | 'endDate'>,
  customDueDay?: number,
): string {
  const dueDay = Math.max(1, Math.min(28, customDueDay ?? obligation.defaultDueDay));

  if (obligation.periodicity === 'annuelle') {
    const targetYear = period.year + 1;
    const targetMonth = Math.max(1, Math.min(12, obligation.dueMonthOffset || 4));
    return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;
  }

  const baseMonth = period.month ?? Number(period.endDate.slice(5, 7));
  let targetYear = period.year;
  let targetMonth = baseMonth + obligation.dueMonthOffset;
  while (targetMonth > 12) {
    targetMonth -= 12;
    targetYear += 1;
  }
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;
}

export function diffDays(fromDate: string, toDate: string): number {
  const [y1, m1, d1] = fromDate.split('-').map(Number);
  const [y2, m2, d2] = toDate.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / 86400000);
}

export function evaluateReminderStage(
  dueDate: string,
  status: ObligationPeriod['status'],
  referenceDate: string,
): { stage: ReminderStage | null; daysRemaining: number } {
  if (status === 'payee') {
    return { stage: null, daysRemaining: 0 };
  }

  const daysRemaining = diffDays(referenceDate, dueDate);
  if (daysRemaining < 0) {
    return { stage: 'Retard', daysRemaining };
  }
  if (daysRemaining === 0) {
    return { stage: 'Jour J', daysRemaining };
  }
  if (daysRemaining <= 1) {
    return { stage: 'J-1', daysRemaining };
  }
  if (daysRemaining <= 5) {
    return { stage: 'J-5', daysRemaining };
  }
  if (daysRemaining <= 10) {
    return { stage: 'J-10', daysRemaining };
  }
  return { stage: null, daysRemaining };
}
