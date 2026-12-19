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
} from '../types/domain';

export interface BootstrapData {
  user: User;
  users: User[];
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
  notificationSettings: NotificationSettings;
  reports: ReportRecord[];
  auditLogs: AuditLog[];
  storageMode: 'supabase' | 'local_secure';
}

// Jeton conservé exclusivement en mémoire JS/React (jamais dans localStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    throw new Error(String(data.error ?? `Erreur HTTP ${res.status}`));
  }

  return data as T;
}

export async function uploadDocumentFile(formData: FormData): Promise<{ document: DocumentRecord }> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch('/api/documents', {
    method: 'POST',
    headers,
    body: formData,
  });
  const data = (await res.json()) as { document?: DocumentRecord; error?: string };
  if (!res.ok || !data.document) {
    throw new Error(data.error ?? 'Échec de l’importation du document.');
  }
  return { document: data.document };
}
