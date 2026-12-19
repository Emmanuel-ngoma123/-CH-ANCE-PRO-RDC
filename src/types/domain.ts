export type CurrencyCode = 'CDF' | 'USD';

export type UserRole = 'admin' | 'charge_fiscalite' | 'auditeur' | 'lecteur';

export type Periodicity = 'mensuelle' | 'trimestrielle' | 'annuelle' | 'ponctuelle';

export type CalculatorType = 'TVA' | 'IRPP' | 'IS' | 'CNSS' | 'INPP' | 'ONEM' | 'GENERIC';

export type ApplicabilityStatus = 'applicable' | 'non_applicable' | 'a_verifier';

export type VerificationStatus = 'verifie' | 'a_confirmer';

export type ObligationPeriodStatus =
  | 'a_calculer'
  | 'calculee'
  | 'declaree'
  | 'payee_partiellement'
  | 'payee'
  | 'en_retard'
  | 'bloquee';

export type DeclarationType = 'initiale' | 'rectificative';
export type DeclarationStatus = 'brouillon' | 'deposee' | 'validee' | 'annulee';
export type PaymentMode = 'virement' | 'cheque' | 'especes' | 'mobile_money';
export type DocumentType =
  | 'recepisse'
  | 'preuve_paiement'
  | 'declaration_pdf'
  | 'etat_paie'
  | 'facturier'
  | 'autre';
export type TaskFrequency = 'journaliere' | 'hebdomadaire' | 'mensuelle' | 'annuelle' | 'ponctuelle';
export type TaskStatus = 'a_faire' | 'en_cours' | 'terminee' | 'annulee';
export type TaskPriority = 'haute' | 'normale' | 'basse';
export type ReminderStage = 'J-10' | 'J-5' | 'J-1' | 'Jour J' | 'Retard' | 'Info';
export type ReportType =
  | 'journalier'
  | 'hebdomadaire'
  | 'mensuel'
  | 'annuel'
  | 'paiements'
  | 'impayes'
  | 'obligations'
  | 'retards'
  | 'previsions';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  phone?: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Company {
  id: string;
  name: string;
  nif: string;
  rccm: string;
  nationalNumber: string;
  cnssNumber: string;
  inppNumber: string;
  onemNumber: string;
  address: string;
  province: string;
  city: string;
  activity: string;
  taxRegime: 'DGE' | 'CDI' | 'CIS' | 'Réel' | 'Forfaitaire';
  vatRegime: 'Assujetti' | 'Non assujetti' | 'Exonéré';
  logoDataUrl?: string;
  primaryCurrency: CurrencyCode;
  isVatExempt: boolean;
  isPublicEnterprise: boolean;
  updatedAt: string;
}

export interface CompanySite {
  id: string;
  companyId: string;
  name: string;
  province: string;
  city: string;
  address: string;
  isHeadquarters: boolean;
  createdAt: string;
}

export interface CurrencyRecord {
  code: CurrencyCode;
  name: string;
  symbol: string;
  decimalPlaces: number;
}

export interface ExchangeRate {
  id: string;
  baseCurrency: CurrencyCode;
  targetCurrency: CurrencyCode;
  rate: string; // Decimal string, e.g. "2850.00" (1 USD = 2850.00 CDF)
  effectiveDate: string; // YYYY-MM-DD
  source: string;
  createdByUserId: string;
  createdAt: string;
}

export interface Authority {
  id: string;
  code: string;
  name: string;
  shortName: string;
  jurisdiction: string;
  website?: string;
}

export interface ObligationCategory {
  id: string;
  code: string;
  name: string;
  description: string;
}

export interface Obligation {
  id: string;
  code: string;
  name: string;
  description: string;
  authorityId: string;
  categoryId: string;
  periodicity: Periodicity;
  defaultDueDay: number;
  dueMonthOffset: number; // 1 = mois suivant, 0 = mois courant, 4 = avril N+1 pour annuel
  calculatorType: CalculatorType;
  defaultCurrency: CurrencyCode;
  legalBasis: string;
  requiresVatSubject: boolean;
  isSystemDefault: boolean;
}

export interface CompanyObligation {
  id: string;
  companyId: string;
  obligationId: string;
  siteId?: string;
  isActive: boolean;
  applicabilityStatus: ApplicabilityStatus;
  applicabilityReason: string;
  customDueDay?: number;
  currencyOverride?: CurrencyCode;
  notes?: string;
  updatedAt: string;
}

export interface TaxRuleBracket {
  id: string;
  taxRuleId: string;
  bracketOrder: number;
  label: string;
  minAmount: string; // Decimal string
  maxAmount: string | null; // Decimal string or null for infinity
  ratePercent: string; // Decimal string, e.g. "15"
  fixedDeduction: string;
}

export interface TaxRule {
  id: string;
  obligationId: string;
  versionCode: string;
  title: string;
  legalBasis: string;
  legalReference: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null; // YYYY-MM-DD or null
  applicabilityConditions: string;
  officialSource: string;
  verificationStatus: VerificationStatus;
  ratePercent: string;
  fixedAmount: string;
  minimumAmount: string;
  currency: CurrencyCode;
  parameters: Record<string, string | number | boolean>;
  brackets?: TaxRuleBracket[];
  createdAt: string;
}

export interface Period {
  id: string;
  code: string; // e.g. "2026-12" or "2026"
  label: string; // e.g. "Décembre 2026"
  year: number;
  month: number | null;
  periodType: Periodicity;
  startDate: string;
  endDate: string;
  status: 'ouverte' | 'cloturee';
  closedAt?: string;
  closedByUserId?: string;
}

export interface ObligationPeriod {
  id: string;
  companyObligationId: string;
  obligationId: string;
  periodId: string;
  taxRuleId: string | null;
  currency: CurrencyCode;
  dueDate: string; // YYYY-MM-DD
  calculatedAmount: string;
  declaredAmount: string;
  paidAmount: string;
  remainingBalance: string;
  creditCarryForward: string;
  status: ObligationPeriodStatus;
  isLocked: boolean;
  updatedAt: string;
}

export interface CalculationStep {
  order: number;
  label: string;
  formula: string;
  amount: string;
  currency: CurrencyCode;
}

export interface ControlCheckResult {
  code: string;
  label: string;
  passed: boolean;
  severity: 'bloquant' | 'avertissement' | 'info';
  message: string;
}

export interface TaxCalculation {
  id: string;
  obligationPeriodId: string;
  obligationId: string;
  periodId: string;
  taxRuleId: string | null;
  calculatorType: CalculatorType;
  currency: CurrencyCode;
  inputs: Record<string, string | number | boolean>;
  steps: CalculationStep[];
  taxableBase: string;
  grossTax: string;
  creditsApplied: string;
  adjustments: string;
  netAmountDue: string;
  creditCarryForward: string;
  controlChecks: ControlCheckResult[];
  validationStatus: 'valide' | 'bloque_regle_a_confirmer' | 'brouillon';
  calculatedByUserId: string;
  createdAt: string;
}

export interface Declaration {
  id: string;
  obligationPeriodId: string;
  obligationId: string;
  periodId: string;
  authorityId: string;
  declarationType: DeclarationType;
  parentDeclarationId?: string;
  declaredBase: string;
  declaredAmount: string;
  currency: CurrencyCode;
  declarationDate: string;
  referenceNumber: string;
  status: DeclarationStatus;
  receiptDocumentId?: string;
  notes?: string;
  createdByUserId: string;
  createdAt: string;
}

export interface Payment {
  id: string;
  obligationPeriodId: string;
  obligationId: string;
  periodId: string;
  declarationId?: string;
  paymentDate: string;
  bankName: string;
  referenceNumber: string;
  amount: string;
  currency: CurrencyCode;
  exchangeRateId?: string;
  exchangeRateUsed: string;
  convertedAmountPrimary: string;
  paymentMode: PaymentMode;
  proofDocumentId?: string;
  notes?: string;
  createdByUserId: string;
  createdAt: string;
}

export interface DocumentRecord {
  id: string;
  companyId: string;
  obligationId?: string;
  obligationPeriodId?: string;
  authorityId?: string;
  periodId?: string;
  paymentId?: string;
  declarationId?: string;
  documentType: DocumentType;
  originalName: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  documentDate: string;
  uploadedByUserId: string;
  isArchived: boolean;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  frequency: TaskFrequency;
  dueDate: string;
  status: TaskStatus;
  priority: TaskPriority;
  observations: string;
  templateId?: string;
  assignedToUserId?: string;
  periodId?: string;
  obligationIds: string[];
  completedAt?: string;
  createdAt: string;
}

export interface TaskTemplate {
  id: string;
  title: string;
  description: string;
  frequency: TaskFrequency;
  dayOfMonth: number;
  isActive: boolean;
  obligationId?: string;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  obligationPeriodId?: string;
  taskId?: string;
  reminderStage: ReminderStage;
  title: string;
  message: string;
  isRead: boolean;
  triggerDate: string;
  createdAt: string;
}

export interface NotificationSettings {
  id: string;
  userId: string;
  remindJ10: boolean;
  remindJ5: boolean;
  remindJ1: boolean;
  remindJ0: boolean;
  remindOverdue: boolean;
  emailAlerts: boolean;
  updatedAt: string;
}

export interface ReportRecord {
  id: string;
  reportType: ReportType;
  format: 'PDF' | 'XLSX';
  title: string;
  periodCode: string;
  generatedByUserId: string;
  parameters: Record<string, string>;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeJson?: string;
  afterJson?: string;
  ipAddress?: string;
  createdAt: string;
}

export interface CurrencyTotals {
  CDF: string;
  USD: string;
}
