import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AuditLog,
  Authority,
  Company,
  CompanyObligation,
  CompanySite,
  CurrencyRecord,
  Declaration,
  DocumentRecord,
  ExchangeRate,
  NotificationRecord,
  NotificationSettings,
  Obligation,
  ObligationCategory,
  ObligationPeriod,
  Payment,
  Period,
  ReportRecord,
  Task,
  TaskTemplate,
  TaxCalculation,
  TaxRule,
  User,
} from '../src/types/domain.ts';
import {
  SEED_AUTHORITIES,
  SEED_CATEGORIES,
  SEED_CURRENCIES,
  SEED_EXCHANGE_RATES,
  SEED_OBLIGATIONS,
  SEED_PERIODS,
  SEED_TASK_TEMPLATES,
  SEED_TAX_RULES,
  createInitialCompany,
  createInitialCompanyObligations,
} from '../src/engine/seedCatalog.ts';
import { computeDueDateForPeriod } from '../src/engine/deadlines.ts';
import { selectApplicableTaxRule } from '../src/engine/taxEngine.ts';

export interface StoredUser extends User {
  passwordHash: string;
  recoveryCodeHash?: string;
}

export interface DatabaseState {
  version: number;
  users: StoredUser[];
  company: Company;
  companySites: CompanySite[];
  currencies: CurrencyRecord[];
  exchangeRates: ExchangeRate[];
  authorities: Authority[];
  obligationCategories: ObligationCategory[];
  obligations: Obligation[];
  companyObligations: CompanyObligation[];
  taxRules: TaxRule[];
  periods: Period[];
  obligationsPeriods: ObligationPeriod[];
  taxCalculations: TaxCalculation[];
  declarations: Declaration[];
  payments: Payment[];
  documents: DocumentRecord[];
  tasks: Task[];
  taskTemplates: TaskTemplate[];
  notifications: NotificationRecord[];
  notificationSettings: NotificationSettings[];
  reports: ReportRecord[];
  auditLogs: AuditLog[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'store.json');
export const VAULT_DIR = path.join(DATA_DIR, 'vault');

export function ensureDataDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(VAULT_DIR)) {
    fs.mkdirSync(VAULT_DIR, { recursive: true });
  }
}

export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env['SUPABASE_URL']?.trim();
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY']?.trim();
  if (!url || !key) {
    return null;
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function buildObligationPeriodsForState(state: DatabaseState): ObligationPeriod[] {
  const existingMap = new Map(
    state.obligationsPeriods.map((op) => [`${op.companyObligationId}::${op.periodId}`, op]),
  );
  const obMap = new Map(state.obligations.map((o) => [o.id, o]));
  const result: ObligationPeriod[] = [...state.obligationsPeriods];

  for (const co of state.companyObligations) {
    if (!co.isActive) continue;
    const ob = obMap.get(co.obligationId);
    if (!ob) continue;

    for (const period of state.periods) {
      const matchPeriodicity =
        (ob.periodicity === 'mensuelle' && period.periodType === 'mensuelle') ||
        (ob.periodicity === 'annuelle' && period.periodType === 'annuelle') ||
        (ob.periodicity === 'trimestrielle' && period.periodType === 'mensuelle' && [3, 6, 9, 12].includes(period.month ?? 0));

      if (!matchPeriodicity) continue;

      const key = `${co.id}::${period.id}`;
      if (existingMap.has(key)) continue;

      const rule = selectApplicableTaxRule(state.taxRules, ob.id, period.startDate, period.endDate);
      const dueDate = computeDueDateForPeriod(ob, period, co.customDueDay);
      const currency = co.currencyOverride ?? ob.defaultCurrency;

      const created: ObligationPeriod = {
        id: `op-${co.obligationId}-${period.code}`,
        companyObligationId: co.id,
        obligationId: ob.id,
        periodId: period.id,
        taxRuleId: rule?.id ?? null,
        currency,
        dueDate,
        calculatedAmount: '0.00',
        declaredAmount: '0.00',
        paidAmount: '0.00',
        remainingBalance: '0.00',
        creditCarryForward: '0.00',
        status: 'a_calculer',
        isLocked: period.status === 'cloturee',
        updatedAt: new Date().toISOString(),
      };
      result.push(created);
      existingMap.set(key, created);
    }
  }

  return result;
}

export function createInitialDatabaseState(): DatabaseState {
  const nowIso = new Date().toISOString();
  const company = createInitialCompany(nowIso);
  const companyObligations = createInitialCompanyObligations(company, nowIso);

  const initial: DatabaseState = {
    version: 1,
    users: [],
    company,
    companySites: [
      {
        id: 'site-hq',
        companyId: company.id,
        name: 'Siège Social Kinshasa — Gombe',
        province: company.province,
        city: company.city,
        address: company.address,
        isHeadquarters: true,
        createdAt: nowIso,
      },
    ],
    currencies: SEED_CURRENCIES,
    exchangeRates: SEED_EXCHANGE_RATES,
    authorities: SEED_AUTHORITIES,
    obligationCategories: SEED_CATEGORIES,
    obligations: SEED_OBLIGATIONS,
    companyObligations,
    taxRules: SEED_TAX_RULES,
    periods: SEED_PERIODS,
    obligationsPeriods: [],
    taxCalculations: [],
    declarations: [],
    payments: [],
    documents: [],
    tasks: [],
    taskTemplates: SEED_TASK_TEMPLATES,
    notifications: [],
    notificationSettings: [],
    reports: [],
    auditLogs: [],
  };

  initial.obligationsPeriods = buildObligationPeriodsForState(initial);
  return initial;
}

export function loadState(): DatabaseState {
  ensureDataDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const fresh = createInitialDatabaseState();
    saveState(fresh);
    return fresh;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as DatabaseState;
  parsed.obligationsPeriods = buildObligationPeriodsForState(parsed);
  return parsed;
}

export function saveState(state: DatabaseState): void {
  ensureDataDirectories();
  const tmpPath = `${DB_FILE}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_FILE);
}

/**
 * Synchronise l'état critique vers Supabase PostgreSQL lorsqu'il est configuré via les variables serveur.
 */
export async function syncSnapshotToSupabase(state: DatabaseState): Promise<{ synced: boolean; mode: 'supabase' | 'local' }> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { synced: false, mode: 'local' };
  }

  try {
    await supabase.from('currencies').upsert(
      state.currencies.map((c) => ({
        code: c.code,
        name: c.name,
        symbol: c.symbol,
        decimal_places: c.decimalPlaces,
      })),
    );
    await supabase.from('company').upsert({
      id: state.company.id,
      name: state.company.name,
      nif: state.company.nif,
      rccm: state.company.rccm,
      national_number: state.company.nationalNumber,
      cnss_number: state.company.cnssNumber,
      inpp_number: state.company.inppNumber,
      onem_number: state.company.onemNumber,
      address: state.company.address,
      province: state.company.province,
      city: state.company.city,
      activity: state.company.activity,
      tax_regime: state.company.taxRegime,
      vat_regime: state.company.vatRegime,
      logo_data_url: state.company.logoDataUrl ?? null,
      primary_currency: state.company.primaryCurrency,
      is_vat_exempt: state.company.isVatExempt,
      is_public_enterprise: state.company.isPublicEnterprise,
      updated_at: state.company.updatedAt,
    });
    return { synced: true, mode: 'supabase' };
  } catch (err) {
    console.error('Supabase sync warning:', err);
    return { synced: false, mode: 'supabase' };
  }
}

export function resolveVaultFile(storedFilename: string): string {
  ensureDataDirectories();
  const safeName = path.basename(storedFilename);
  const resolved = path.resolve(VAULT_DIR, safeName);
  if (!resolved.startsWith(VAULT_DIR + path.sep)) {
    throw new Error('Chemin de document invalide.');
  }
  return resolved;
}
