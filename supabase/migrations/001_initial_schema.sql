-- ÉCHÉANCE PRO RDC — Schéma PostgreSQL complet pour Supabase (24 tables)
-- Conforme au cahier des charges : montants financiers en NUMERIC(18,2), taux en NUMERIC(12,4),
-- séparation stricte des devises CDF / USD, traçabilité et sécurité RLS.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  recovery_code_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'charge_fiscalite', 'auditeur', 'lecteur')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  phone TEXT,
  title TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. company
CREATE TABLE IF NOT EXISTS company (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nif TEXT NOT NULL,
  rccm TEXT NOT NULL,
  national_number TEXT NOT NULL,
  cnss_number TEXT NOT NULL,
  inpp_number TEXT NOT NULL,
  onem_number TEXT NOT NULL,
  address TEXT NOT NULL,
  province TEXT NOT NULL,
  city TEXT NOT NULL,
  activity TEXT NOT NULL,
  tax_regime TEXT NOT NULL CHECK (tax_regime IN ('DGE', 'CDI', 'CIS', 'Réel', 'Forfaitaire')),
  vat_regime TEXT NOT NULL CHECK (vat_regime IN ('Assujetti', 'Non assujetti', 'Exonéré')),
  logo_data_url TEXT,
  primary_currency TEXT NOT NULL CHECK (primary_currency IN ('CDF', 'USD')),
  is_vat_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  is_public_enterprise BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. company_sites
CREATE TABLE IF NOT EXISTS company_sites (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES company(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  province TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  is_headquarters BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. currencies
CREATE TABLE IF NOT EXISTS currencies (
  code TEXT PRIMARY KEY CHECK (code IN ('CDF', 'USD')),
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  decimal_places INTEGER NOT NULL DEFAULT 2
);

-- 5. exchange_rates
CREATE TABLE IF NOT EXISTS exchange_rates (
  id TEXT PRIMARY KEY,
  base_currency TEXT NOT NULL REFERENCES currencies(code),
  target_currency TEXT NOT NULL REFERENCES currencies(code),
  rate NUMERIC(14,4) NOT NULL CHECK (rate > 0),
  effective_date DATE NOT NULL,
  source TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_exchange_rates_date ON exchange_rates(effective_date DESC);

-- 6. authorities
CREATE TABLE IF NOT EXISTS authorities (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  website TEXT
);

-- 7. obligation_categories
CREATE TABLE IF NOT EXISTS obligation_categories (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL
);

-- 8. obligations
CREATE TABLE IF NOT EXISTS obligations (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  authority_id TEXT NOT NULL REFERENCES authorities(id),
  category_id TEXT NOT NULL REFERENCES obligation_categories(id),
  periodicity TEXT NOT NULL CHECK (periodicity IN ('mensuelle', 'trimestrielle', 'annuelle', 'ponctuelle')),
  default_due_day INTEGER NOT NULL CHECK (default_due_day BETWEEN 1 AND 31),
  due_month_offset INTEGER NOT NULL DEFAULT 1,
  calculator_type TEXT NOT NULL CHECK (calculator_type IN ('TVA', 'IRPP', 'IS', 'CNSS', 'INPP', 'ONEM', 'GENERIC')),
  default_currency TEXT NOT NULL REFERENCES currencies(code),
  legal_basis TEXT NOT NULL,
  requires_vat_subject BOOLEAN NOT NULL DEFAULT FALSE,
  is_system_default BOOLEAN NOT NULL DEFAULT TRUE
);

-- 9. company_obligations
CREATE TABLE IF NOT EXISTS company_obligations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES company(id) ON DELETE CASCADE,
  obligation_id TEXT NOT NULL REFERENCES obligations(id),
  site_id TEXT REFERENCES company_sites(id),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  applicability_status TEXT NOT NULL CHECK (applicability_status IN ('applicable', 'non_applicable', 'a_verifier')),
  applicability_reason TEXT NOT NULL,
  custom_due_day INTEGER,
  currency_override TEXT REFERENCES currencies(code),
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, obligation_id)
);

-- 10. tax_rules
CREATE TABLE IF NOT EXISTS tax_rules (
  id TEXT PRIMARY KEY,
  obligation_id TEXT NOT NULL REFERENCES obligations(id),
  version_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  legal_basis TEXT NOT NULL,
  legal_reference TEXT NOT NULL,
  effective_from DATE NOT NULL,
  effective_to DATE,
  applicability_conditions TEXT NOT NULL,
  official_source TEXT NOT NULL,
  verification_status TEXT NOT NULL CHECK (verification_status IN ('verifie', 'a_confirmer')),
  rate_percent NUMERIC(8,4) NOT NULL DEFAULT 0,
  fixed_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  minimum_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL REFERENCES currencies(code),
  parameters_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tax_rules_ob_dates ON tax_rules(obligation_id, effective_from, effective_to);

-- 11. tax_rule_brackets
CREATE TABLE IF NOT EXISTS tax_rule_brackets (
  id TEXT PRIMARY KEY,
  tax_rule_id TEXT NOT NULL REFERENCES tax_rules(id) ON DELETE CASCADE,
  bracket_order INTEGER NOT NULL,
  label TEXT NOT NULL,
  min_amount NUMERIC(18,2) NOT NULL,
  max_amount NUMERIC(18,2),
  rate_percent NUMERIC(8,4) NOT NULL,
  fixed_deduction NUMERIC(18,2) NOT NULL DEFAULT 0
);

-- 12. periods
CREATE TABLE IF NOT EXISTS periods (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER,
  period_type TEXT NOT NULL CHECK (period_type IN ('mensuelle', 'trimestrielle', 'annuelle', 'ponctuelle')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ouverte', 'cloturee')) DEFAULT 'ouverte',
  closed_at TIMESTAMPTZ,
  closed_by_user_id TEXT
);

-- 13. obligations_periods
CREATE TABLE IF NOT EXISTS obligations_periods (
  id TEXT PRIMARY KEY,
  company_obligation_id TEXT NOT NULL REFERENCES company_obligations(id),
  obligation_id TEXT NOT NULL REFERENCES obligations(id),
  period_id TEXT NOT NULL REFERENCES periods(id),
  tax_rule_id TEXT REFERENCES tax_rules(id),
  currency TEXT NOT NULL REFERENCES currencies(code),
  due_date DATE NOT NULL,
  calculated_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  declared_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  remaining_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
  credit_carry_forward NUMERIC(18,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('a_calculer', 'calculee', 'declaree', 'payee_partiellement', 'payee', 'en_retard', 'bloquee')),
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_obligation_id, period_id)
);

-- 14. tax_calculations
CREATE TABLE IF NOT EXISTS tax_calculations (
  id TEXT PRIMARY KEY,
  obligation_period_id TEXT NOT NULL REFERENCES obligations_periods(id),
  obligation_id TEXT NOT NULL REFERENCES obligations(id),
  period_id TEXT NOT NULL REFERENCES periods(id),
  tax_rule_id TEXT REFERENCES tax_rules(id),
  calculator_type TEXT NOT NULL,
  currency TEXT NOT NULL REFERENCES currencies(code),
  inputs_json JSONB NOT NULL,
  steps_json JSONB NOT NULL,
  taxable_base NUMERIC(18,2) NOT NULL,
  gross_tax NUMERIC(18,2) NOT NULL,
  credits_applied NUMERIC(18,2) NOT NULL DEFAULT 0,
  adjustments NUMERIC(18,2) NOT NULL DEFAULT 0,
  net_amount_due NUMERIC(18,2) NOT NULL,
  credit_carry_forward NUMERIC(18,2) NOT NULL DEFAULT 0,
  control_checks_json JSONB NOT NULL,
  validation_status TEXT NOT NULL CHECK (validation_status IN ('valide', 'bloque_regle_a_confirmer', 'brouillon')),
  calculated_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. declarations
CREATE TABLE IF NOT EXISTS declarations (
  id TEXT PRIMARY KEY,
  obligation_period_id TEXT NOT NULL REFERENCES obligations_periods(id),
  obligation_id TEXT NOT NULL REFERENCES obligations(id),
  period_id TEXT NOT NULL REFERENCES periods(id),
  authority_id TEXT NOT NULL REFERENCES authorities(id),
  declaration_type TEXT NOT NULL CHECK (declaration_type IN ('initiale', 'rectificative')),
  parent_declaration_id TEXT REFERENCES declarations(id),
  declared_base NUMERIC(18,2) NOT NULL,
  declared_amount NUMERIC(18,2) NOT NULL,
  currency TEXT NOT NULL REFERENCES currencies(code),
  declaration_date DATE NOT NULL,
  reference_number TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('brouillon', 'deposee', 'validee', 'annulee')),
  receipt_document_id TEXT,
  notes TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. payments
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  obligation_period_id TEXT NOT NULL REFERENCES obligations_periods(id),
  obligation_id TEXT NOT NULL REFERENCES obligations(id),
  period_id TEXT NOT NULL REFERENCES periods(id),
  declaration_id TEXT REFERENCES declarations(id),
  payment_date DATE NOT NULL,
  bank_name TEXT NOT NULL,
  reference_number TEXT NOT NULL,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL REFERENCES currencies(code),
  exchange_rate_id TEXT REFERENCES exchange_rates(id),
  exchange_rate_used NUMERIC(14,4) NOT NULL DEFAULT 1,
  converted_amount_primary NUMERIC(18,2) NOT NULL,
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('virement', 'cheque', 'especes', 'mobile_money')),
  proof_document_id TEXT,
  notes TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (obligation_period_id, reference_number)
);

-- 17. documents
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES company(id),
  obligation_id TEXT REFERENCES obligations(id),
  obligation_period_id TEXT REFERENCES obligations_periods(id),
  authority_id TEXT REFERENCES authorities(id),
  period_id TEXT REFERENCES periods(id),
  payment_id TEXT REFERENCES payments(id),
  declaration_id TEXT REFERENCES declarations(id),
  document_type TEXT NOT NULL CHECK (document_type IN ('recepisse', 'preuve_paiement', 'declaration_pdf', 'etat_paie', 'facturier', 'autre')),
  original_name TEXT NOT NULL,
  stored_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  sha256 TEXT NOT NULL,
  document_date DATE NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. task_templates
CREATE TABLE IF NOT EXISTS task_templates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('journaliere', 'hebdomadaire', 'mensuelle', 'annuelle', 'ponctuelle')),
  day_of_month INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  obligation_id TEXT REFERENCES obligations(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. tasks
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('journaliere', 'hebdomadaire', 'mensuelle', 'annuelle', 'ponctuelle')),
  due_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('a_faire', 'en_cours', 'terminee', 'annulee')),
  priority TEXT NOT NULL CHECK (priority IN ('haute', 'normale', 'basse')),
  observations TEXT NOT NULL DEFAULT '',
  template_id TEXT REFERENCES task_templates(id),
  assigned_to_user_id TEXT,
  period_id TEXT REFERENCES periods(id),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. task_obligations
CREATE TABLE IF NOT EXISTS task_obligations (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  obligation_id TEXT NOT NULL REFERENCES obligations(id),
  obligation_period_id TEXT REFERENCES obligations_periods(id),
  PRIMARY KEY (task_id, obligation_id)
);

-- 21. notifications
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  obligation_period_id TEXT REFERENCES obligations_periods(id),
  task_id TEXT REFERENCES tasks(id),
  reminder_stage TEXT NOT NULL CHECK (reminder_stage IN ('J-10', 'J-5', 'J-1', 'Jour J', 'Retard', 'Info')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  trigger_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. notification_settings
CREATE TABLE IF NOT EXISTS notification_settings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  remind_j10 BOOLEAN NOT NULL DEFAULT TRUE,
  remind_j5 BOOLEAN NOT NULL DEFAULT TRUE,
  remind_j1 BOOLEAN NOT NULL DEFAULT TRUE,
  remind_j0 BOOLEAN NOT NULL DEFAULT TRUE,
  remind_overdue BOOLEAN NOT NULL DEFAULT TRUE,
  email_alerts BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. reports
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  report_type TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('PDF', 'XLSX')),
  title TEXT NOT NULL,
  period_code TEXT NOT NULL,
  generated_by_user_id TEXT NOT NULL,
  parameters_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

-- Politiques de sécurité Row-Level Security (RLS)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE company ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE obligations_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_calculations ENABLE ROW LEVEL SECURITY;
ALTER TABLE declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Accès exclusif via le rôle service_role côté serveur API (aucun accès anonyme direct)
CREATE POLICY "service_role_only_users" ON users FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_company" ON company FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_sites" ON company_sites FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_op" ON obligations_periods FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_calc" ON tax_calculations FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_decl" ON declarations FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_pay" ON payments FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_doc" ON documents FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "service_role_only_audit" ON audit_logs FOR ALL USING (auth.role() = 'service_role');
