import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  VAULT_DIR,
  buildObligationPeriodsForState,
  ensureDataDirectories,
  getSupabaseClient,
  loadState,
  resolveVaultFile,
  saveState,
  syncSnapshotToSupabase,
  type DatabaseState,
  type StoredUser,
} from './server/store.ts';
import type {
  AuditLog,
  CompanyObligation,
  Declaration,
  DocumentRecord,
  ExchangeRate,
  Obligation,
  Payment,
  Period,
  ReportRecord,
  Task,
  TaxCalculation,
  TaxRule,
  User,
  UserRole,
} from './src/types/domain.ts';
import { calculateTax, selectApplicableTaxRule } from './src/engine/taxEngine.ts';
import { computeObligationBalance, validateAndComputePayment } from './src/engine/payments.ts';
import { computeDueDateForPeriod, evaluateReminderStage } from './src/engine/deadlines.ts';
import { assertPeriodMutable, hasPermission, type Permission } from './src/engine/auth.ts';
import { d, roundMoney } from './src/engine/money.ts';

dotenv.config();

const PORT = 3000;
const SESSION_SECRET = process.env['SESSION_SECRET'] || crypto.randomBytes(32).toString('hex');
const FILE_SIGN_SECRET = process.env['FILE_SIGN_SECRET'] || crypto.randomBytes(32).toString('hex');

interface AuthedRequest extends Request {
  authUser?: StoredUser;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signSessionToken(user: StoredUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      exp: Date.now() + 12 * 60 * 60 * 1000,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { sub: string; email: string; role: UserRole; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub: string;
      email: string;
      role: UserRole;
      exp: number;
    };
    if (decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

function signDocumentUrl(docId: string, expiresAtMs: number): string {
  const data = `${docId}:${expiresAtMs}`;
  return crypto.createHmac('sha256', FILE_SIGN_SECRET).update(data).digest('hex');
}

function sanitizeUser(u: StoredUser): User {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    isActive: u.isActive,
    phone: u.phone,
    title: u.title,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function appendAudit(
  state: DatabaseState,
  user: { id: string; fullName: string },
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  beforeObj?: unknown,
  afterObj?: unknown,
  ip?: string,
): void {
  const log: AuditLog = {
    id: `aud-${crypto.randomUUID()}`,
    userId: user.id,
    userName: user.fullName,
    action,
    entityType,
    entityId,
    summary,
    beforeJson: beforeObj !== undefined ? JSON.stringify(beforeObj) : undefined,
    afterJson: afterObj !== undefined ? JSON.stringify(afterObj) : undefined,
    ipAddress: ip,
    createdAt: new Date().toISOString(),
  };
  state.auditLogs.unshift(log);
  if (state.auditLogs.length > 2000) {
    state.auditLogs = state.auditLogs.slice(0, 2000);
  }
}

function recomputeObligationPeriod(state: DatabaseState, opId: string): void {
  const op = state.obligationsPeriods.find((o) => o.id === opId);
  if (!op) return;

  const decls = state.declarations
    .filter((dItem) => dItem.obligationPeriodId === opId && dItem.status !== 'annulee')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const activeDecl = decls[0];
  if (activeDecl) {
    op.declaredAmount = activeDecl.declaredAmount;
  }

  const calcs = state.taxCalculations
    .filter((c) => c.obligationPeriodId === opId && c.validationStatus === 'valide')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const latestCalc = calcs[0];
  if (latestCalc) {
    op.calculatedAmount = latestCalc.netAmountDue;
    op.creditCarryForward = latestCalc.creditCarryForward;
  }

  const pays = state.payments.filter((p) => p.obligationPeriodId === opId);
  const blocked = state.taxCalculations.some(
    (c) => c.obligationPeriodId === opId && c.validationStatus === 'bloque_regle_a_confirmer',
  ) && !latestCalc;

  const summary = computeObligationBalance({
    calculatedAmount: op.calculatedAmount,
    declaredAmount: op.declaredAmount,
    payments: pays,
    currency: op.currency,
    dueDate: op.dueDate,
    hasDeclaration: Boolean(activeDecl),
    isBlocked: blocked,
  });

  op.paidAmount = summary.paidAmount;
  op.remainingBalance = summary.remainingBalance;
  op.status = summary.status;
  op.updatedAt = new Date().toISOString();
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

ensureDataDirectories();
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, VAULT_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format de fichier non autorisé. Formats acceptés : PDF, Word, Excel, CSV, PNG, JPG, WEBP.'));
    }
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expirée ou invalide.' });
      return;
    }
    const state = loadState();
    const user = state.users.find((u) => u.id === payload.sub && u.isActive);
    if (!user) {
      res.status(401).json({ error: 'Compte utilisateur introuvable ou désactivé.' });
      return;
    }
    req.authUser = user;
    next();
  };

  const requirePermission =
    (perm: Permission) =>
    (req: AuthedRequest, res: Response, next: NextFunction): void => {
      if (!req.authUser || !hasPermission(req.authUser.role, perm)) {
        res.status(403).json({ error: 'Accès refusé : autorisations insuffisantes pour cette opération.' });
        return;
      }
      next();
    };

  // --- AUTHENTIFICATION & SETUP INITIAL ---
  app.get('/api/auth/status', (_req, res) => {
    const state = loadState();
    const hasAdminPasscode = Boolean(process.env['ADMIN_PASSCODE']?.trim());
    const hasSupabase = Boolean(getSupabaseClient());
    res.json({
      needsInitialSetup: state.users.length === 0,
      hasAdminPasscode,
      storageMode: hasSupabase ? 'supabase' : 'local_secure',
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const state = loadState();
    if (state.users.length > 0) {
      res.status(409).json({ error: 'Le compte administrateur initial est déjà configuré.' });
      return;
    }

    const fullName = String(req.body?.fullName ?? '').trim();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const title = String(req.body?.title ?? 'Chargé de Fiscalité').trim();

    if (!fullName || !email.includes('@') || password.length < 8) {
      res.status(400).json({
        error: 'Veuillez saisir un nom complet, un e-mail valide et un mot de passe d’au moins 8 caractères.',
      });
      return;
    }

    const recoveryCode = `RDC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const newAdmin: StoredUser = {
      id: `usr-${crypto.randomUUID()}`,
      email,
      fullName,
      passwordHash: hashPassword(password),
      recoveryCodeHash: hashPassword(recoveryCode),
      role: 'admin',
      isActive: true,
      title,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    state.users.push(newAdmin);
    state.notificationSettings.push({
      id: `ns-${newAdmin.id}`,
      userId: newAdmin.id,
      remindJ10: true,
      remindJ5: true,
      remindJ1: true,
      remindJ0: true,
      remindOverdue: true,
      emailAlerts: false,
      updatedAt: nowIso,
    });
    appendAudit(
      state,
      { id: newAdmin.id, fullName: newAdmin.fullName },
      'INITIAL_ADMIN_SETUP',
      'users',
      newAdmin.id,
      `Création du compte administrateur initial (${newAdmin.email})`,
      undefined,
      sanitizeUser(newAdmin),
      req.ip,
    );
    saveState(state);
    void syncSnapshotToSupabase(state);

    const token = signSessionToken(newAdmin);
    res.status(201).json({
      token,
      user: sanitizeUser(newAdmin),
      recoveryCode, // Affiché une seule fois à la création pour la récupération hors-ligne
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const state = loadState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const envPasscode = process.env['ADMIN_PASSCODE']?.trim();

    if (!email || !password) {
      res.status(400).json({ error: 'E-mail et mot de passe requis.' });
      return;
    }

    const user = state.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !user.isActive) {
      res.status(401).json({ error: 'Identifiants incorrects ou compte désactivé.' });
      return;
    }

    const envMatchesAdmin = Boolean(envPasscode && user.role === 'admin' && password === envPasscode);
    if (!envMatchesAdmin && !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Identifiants incorrects.' });
      return;
    }

    appendAudit(state, user, 'LOGIN', 'users', user.id, `Connexion de ${user.fullName}`, undefined, undefined, req.ip);
    saveState(state);

    const token = signSessionToken(user);
    res.json({ token, user: sanitizeUser(user) });
  });

  app.post('/api/auth/recover', (req, res) => {
    const state = loadState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const recoveryCode = String(req.body?.recoveryCode ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');

    if (!email || !recoveryCode || newPassword.length < 8) {
      res.status(400).json({
        error: 'E-mail, code de récupération et nouveau mot de passe (8 caractères min.) requis.',
      });
      return;
    }

    const user = state.users.find((u) => u.email.toLowerCase() === email && u.isActive);
    if (!user || !user.recoveryCodeHash || !verifyPassword(recoveryCode, user.recoveryCodeHash)) {
      res.status(401).json({ error: 'Code de récupération invalide.' });
      return;
    }

    const nextRecoveryCode = `RDC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    user.passwordHash = hashPassword(newPassword);
    user.recoveryCodeHash = hashPassword(nextRecoveryCode);
    user.updatedAt = new Date().toISOString();

    appendAudit(state, user, 'PASSWORD_RECOVERY', 'users', user.id, `Réinitialisation mot de passe via code de secours`);
    saveState(state);

    res.json({
      message: 'Mot de passe mis à jour avec succès.',
      newRecoveryCode: nextRecoveryCode,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.authUser!) });
  });

  app.put('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    const state = loadState();
    const user = state.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    const fullName = String(req.body?.fullName ?? user.fullName).trim();
    const phone = String(req.body?.phone ?? user.phone ?? '').trim();
    const title = String(req.body?.title ?? user.title ?? '').trim();

    if (!fullName) {
      res.status(400).json({ error: 'Le nom complet est obligatoire.' });
      return;
    }

    user.fullName = fullName;
    user.phone = phone;
    user.title = title;
    if (req.body?.newPassword) {
      const np = String(req.body.newPassword);
      if (np.length < 8) {
        res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
        return;
      }
      user.passwordHash = hashPassword(np);
    }
    user.updatedAt = new Date().toISOString();
    appendAudit(state, user, 'UPDATE_PROFILE', 'users', user.id, 'Mise à jour du profil utilisateur');
    saveState(state);
    res.json({ user: sanitizeUser(user) });
  });

  // --- GESTION UTILISATEURS & ROLES ---
  app.get('/api/users', requireAuth, requirePermission('users:manage'), (_req, res) => {
    const state = loadState();
    res.json({ users: state.users.map(sanitizeUser) });
  });

  app.post('/api/users', requireAuth, requirePermission('users:manage'), (req: AuthedRequest, res) => {
    const state = loadState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const password = String(req.body?.password ?? '');
    const role = (req.body?.role ?? 'charge_fiscalite') as UserRole;
    const title = String(req.body?.title ?? '').trim();

    if (!email.includes('@') || !fullName || password.length < 8) {
      res.status(400).json({ error: 'Champs utilisateur invalides (mot de passe >= 8 caractères).' });
      return;
    }
    if (state.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'Un utilisateur avec cet e-mail existe déjà.' });
      return;
    }

    const recoveryCode = `RDC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const created: StoredUser = {
      id: `usr-${crypto.randomUUID()}`,
      email,
      fullName,
      passwordHash: hashPassword(password),
      recoveryCodeHash: hashPassword(recoveryCode),
      role,
      isActive: true,
      title,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    state.users.push(created);
    state.notificationSettings.push({
      id: `ns-${created.id}`,
      userId: created.id,
      remindJ10: true,
      remindJ5: true,
      remindJ1: true,
      remindJ0: true,
      remindOverdue: true,
      emailAlerts: false,
      updatedAt: nowIso,
    });
    appendAudit(state, req.authUser!, 'CREATE_USER', 'users', created.id, `Création utilisateur ${created.email} (${role})`);
    saveState(state);
    res.status(201).json({ user: sanitizeUser(created), recoveryCode });
  });

  app.patch('/api/users/:id', requireAuth, requirePermission('users:manage'), (req: AuthedRequest, res) => {
    const state = loadState();
    const target = state.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }
    if (req.body?.role) target.role = req.body.role as UserRole;
    if (typeof req.body?.isActive === 'boolean') target.isActive = req.body.isActive;
    if (typeof req.body?.fullName === 'string' && req.body.fullName.trim()) target.fullName = req.body.fullName.trim();
    target.updatedAt = new Date().toISOString();
    appendAudit(state, req.authUser!, 'UPDATE_USER', 'users', target.id, `Modification rôle/statut de ${target.email}`);
    saveState(state);
    res.json({ user: sanitizeUser(target) });
  });

  // --- BOOTSTRAP COMPLET ---
  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
    const state = loadState();
    const userId = req.authUser!.id;
    const notifSetting = state.notificationSettings.find((s) => s.userId === userId) ?? {
      id: `ns-${userId}`,
      userId,
      remindJ10: true,
      remindJ5: true,
      remindJ1: true,
      remindJ0: true,
      remindOverdue: true,
      emailAlerts: false,
      updatedAt: new Date().toISOString(),
    };

    res.json({
      user: sanitizeUser(req.authUser!),
      users: hasPermission(req.authUser!.role, 'users:manage') ? state.users.map(sanitizeUser) : [],
      company: state.company,
      companySites: state.companySites,
      currencies: state.currencies,
      exchangeRates: state.exchangeRates,
      authorities: state.authorities,
      obligationCategories: state.obligationCategories,
      obligations: state.obligations,
      companyObligations: state.companyObligations,
      taxRules: state.taxRules,
      periods: state.periods,
      obligationsPeriods: state.obligationsPeriods,
      taxCalculations: state.taxCalculations,
      declarations: state.declarations,
      payments: state.payments,
      documents: state.documents,
      tasks: state.tasks,
      taskTemplates: state.taskTemplates,
      notifications: state.notifications.filter((n) => n.userId === userId || n.userId === 'all'),
      notificationSettings: notifSetting,
      reports: state.reports,
      auditLogs: state.auditLogs.slice(0, 250),
      storageMode: getSupabaseClient() ? 'supabase' : 'local_secure',
    });
  });

  // --- ENTREPRISE & SITES ---
  app.put('/api/company', requireAuth, requirePermission('company:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const before = { ...state.company };
    const body = req.body ?? {};
    const requiredFields = ['name', 'nif', 'rccm', 'nationalNumber', 'province', 'city'];
    for (const f of requiredFields) {
      if (!String(body[f] ?? '').trim()) {
        res.status(400).json({ error: `Le champ "${f}" est obligatoire.` });
        return;
      }
    }

    state.company = {
      ...state.company,
      name: String(body.name).trim(),
      nif: String(body.nif).trim(),
      rccm: String(body.rccm).trim(),
      nationalNumber: String(body.nationalNumber).trim(),
      cnssNumber: String(body.cnssNumber ?? state.company.cnssNumber).trim(),
      inppNumber: String(body.inppNumber ?? state.company.inppNumber).trim(),
      onemNumber: String(body.onemNumber ?? state.company.onemNumber).trim(),
      address: String(body.address ?? state.company.address).trim(),
      province: String(body.province).trim(),
      city: String(body.city).trim(),
      activity: String(body.activity ?? state.company.activity).trim(),
      taxRegime: body.taxRegime ?? state.company.taxRegime,
      vatRegime: body.vatRegime ?? state.company.vatRegime,
      logoDataUrl: typeof body.logoDataUrl === 'string' ? body.logoDataUrl : state.company.logoDataUrl,
      primaryCurrency: body.primaryCurrency ?? state.company.primaryCurrency,
      isVatExempt: Boolean(body.isVatExempt),
      isPublicEnterprise: Boolean(body.isPublicEnterprise),
      updatedAt: new Date().toISOString(),
    };

    appendAudit(state, req.authUser!, 'UPDATE_COMPANY', 'company', state.company.id, 'Mise à jour de la fiche entreprise', before, state.company);
    saveState(state);
    void syncSnapshotToSupabase(state);
    res.json({ company: state.company });
  });

  app.post('/api/company/sites', requireAuth, requirePermission('company:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const name = String(req.body?.name ?? '').trim();
    const province = String(req.body?.province ?? '').trim();
    const city = String(req.body?.city ?? '').trim();
    const address = String(req.body?.address ?? '').trim();
    if (!name || !province || !city) {
      res.status(400).json({ error: 'Nom, province et ville du site sont obligatoires.' });
      return;
    }
    const site = {
      id: `site-${crypto.randomUUID()}`,
      companyId: state.company.id,
      name,
      province,
      city,
      address,
      isHeadquarters: Boolean(req.body?.isHeadquarters),
      createdAt: new Date().toISOString(),
    };
    state.companySites.push(site);
    appendAudit(state, req.authUser!, 'CREATE_SITE', 'company_sites', site.id, `Ajout du site ${site.name}`);
    saveState(state);
    res.status(201).json({ site });
  });

  // --- TAUX DE CHANGE ---
  app.post('/api/exchange-rates', requireAuth, requirePermission('company:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const rateNum = d(req.body?.rate);
    if (rateNum.lessThanOrEqualTo(0)) {
      res.status(400).json({ error: 'Le taux de change doit être supérieur à 0.' });
      return;
    }
    const fx: ExchangeRate = {
      id: `fx-${crypto.randomUUID()}`,
      baseCurrency: req.body?.baseCurrency === 'CDF' ? 'CDF' : 'USD',
      targetCurrency: req.body?.targetCurrency === 'USD' ? 'USD' : 'CDF',
      rate: rateNum.toFixed(4),
      effectiveDate: String(req.body?.effectiveDate ?? new Date().toISOString().slice(0, 10)),
      source: String(req.body?.source ?? 'Banque Centrale du Congo (BCC)').trim(),
      createdByUserId: req.authUser!.id,
      createdAt: new Date().toISOString(),
    };
    state.exchangeRates.unshift(fx);
    appendAudit(state, req.authUser!, 'CREATE_EXCHANGE_RATE', 'exchange_rates', fx.id, `Taux ${fx.baseCurrency}/${fx.targetCurrency} = ${fx.rate} (${fx.effectiveDate})`);
    saveState(state);
    res.status(201).json({ exchangeRate: fx });
  });

  // --- OBLIGATIONS & APPLICABILITÉ ---
  app.post('/api/obligations', requireAuth, requirePermission('obligations:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const code = String(req.body?.code ?? '').trim().toUpperCase().replace(/\s+/g, '_');
    const name = String(req.body?.name ?? '').trim();
    if (!code || !name) {
      res.status(400).json({ error: 'Code et intitulé de l’obligation sont requis.' });
      return;
    }
    if (state.obligations.some((o) => o.code === code)) {
      res.status(409).json({ error: `Une obligation avec le code ${code} existe déjà.` });
      return;
    }
    const nowIso = new Date().toISOString();
    const ob: Obligation = {
      id: `ob-${crypto.randomUUID()}`,
      code,
      name,
      description: String(req.body?.description ?? '').trim(),
      authorityId: String(req.body?.authorityId ?? 'auth-dgi'),
      categoryId: String(req.body?.categoryId ?? 'cat-local'),
      periodicity: req.body?.periodicity ?? 'mensuelle',
      defaultDueDay: Math.max(1, Math.min(28, Number(req.body?.defaultDueDay ?? 15))),
      dueMonthOffset: Number(req.body?.dueMonthOffset ?? 1),
      calculatorType: req.body?.calculatorType ?? 'GENERIC',
      defaultCurrency: req.body?.defaultCurrency === 'CDF' ? 'CDF' : 'USD',
      legalBasis: String(req.body?.legalBasis ?? 'À préciser').trim(),
      requiresVatSubject: Boolean(req.body?.requiresVatSubject),
      isSystemDefault: false,
    };
    const co: CompanyObligation = {
      id: `co-${ob.id}`,
      companyId: state.company.id,
      obligationId: ob.id,
      isActive: false, // Jamais activée sans vérification d'applicabilité
      applicabilityStatus: 'a_verifier',
      applicabilityReason: 'Nouvelle obligation ajoutée — applicabilité à vérifier avant activation.',
      updatedAt: nowIso,
    };

    state.obligations.push(ob);
    state.companyObligations.push(co);
    state.obligationsPeriods = buildObligationPeriodsForState(state);
    appendAudit(state, req.authUser!, 'CREATE_OBLIGATION', 'obligations', ob.id, `Création obligation ${ob.code} — ${ob.name}`);
    saveState(state);
    res.status(201).json({ obligation: ob, companyObligation: co, obligationsPeriods: state.obligationsPeriods });
  });

  app.patch('/api/company-obligations/:id', requireAuth, requirePermission('obligations:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const co = state.companyObligations.find((c) => c.id === req.params.id);
    if (!co) {
      res.status(404).json({ error: 'Fiche obligation introuvable.' });
      return;
    }
    const ob = state.obligations.find((o) => o.id === co.obligationId)!;
    const before = { ...co };

    const nextActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : co.isActive;
    const nextStatus = req.body?.applicabilityStatus ?? co.applicabilityStatus;
    const nextReason = String(req.body?.applicabilityReason ?? co.applicabilityReason).trim();

    if (nextActive && nextStatus === 'non_applicable') {
      res.status(400).json({ error: 'Impossible d’activer une obligation marquée comme non applicable à l’entreprise.' });
      return;
    }
    if (nextActive && ob.requiresVatSubject && (state.company.vatRegime !== 'Assujetti' || state.company.isVatExempt)) {
      res.status(400).json({
        error: `Activation bloquée : le régime TVA de l’entreprise (${state.company.vatRegime}) ne permet pas d’activer la TVA.`,
      });
      return;
    }
    if (nextActive && nextStatus === 'a_verifier' && !nextReason) {
      res.status(400).json({ error: 'Veuillez documenter la justification d’applicabilité avant activation.' });
      return;
    }

    co.isActive = nextActive;
    co.applicabilityStatus = nextActive && nextStatus === 'a_verifier' ? 'applicable' : nextStatus;
    co.applicabilityReason = nextReason;
    if (req.body?.customDueDay !== undefined) {
      co.customDueDay = req.body.customDueDay ? Math.max(1, Math.min(28, Number(req.body.customDueDay))) : undefined;
    }
    if (req.body?.currencyOverride) {
      co.currencyOverride = req.body.currencyOverride;
    }
    if (req.body?.notes !== undefined) {
      co.notes = String(req.body.notes);
    }
    co.updatedAt = new Date().toISOString();

    state.obligationsPeriods = buildObligationPeriodsForState(state);
    // Mettre à jour les échéances ouvertes si customDueDay modifié
    for (const op of state.obligationsPeriods) {
      if (op.companyObligationId === co.id && !op.isLocked) {
        const period = state.periods.find((p) => p.id === op.periodId);
        if (period) {
          op.dueDate = computeDueDateForPeriod(ob, period, co.customDueDay);
          if (co.currencyOverride && Number(op.paidAmount) === 0 && Number(op.declaredAmount) === 0) {
            op.currency = co.currencyOverride;
          }
        }
      }
    }

    appendAudit(state, req.authUser!, 'UPDATE_COMPANY_OBLIGATION', 'company_obligations', co.id, `Mise à jour ${ob.code} (actif=${co.isActive})`, before, co);
    saveState(state);
    res.json({ companyObligation: co, obligationsPeriods: state.obligationsPeriods });
  });

  // --- PÉRIODES ---
  app.post('/api/periods', requireAuth, requirePermission('periods:close'), (req: AuthedRequest, res) => {
    const state = loadState();
    const year = Number(req.body?.year);
    const month = req.body?.month ? Number(req.body.month) : null;
    const periodType = req.body?.periodType ?? 'mensuelle';
    if (!year || year < 2020 || year > 2050) {
      res.status(400).json({ error: 'Année de période invalide.' });
      return;
    }
    const code = month ? `${year}-${String(month).padStart(2, '0')}` : String(year);
    if (state.periods.some((p) => p.code === code)) {
      res.status(409).json({ error: `La période ${code} existe déjà.` });
      return;
    }
    const monthNames = [
      'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
      'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
    ];
    const label = month ? `${monthNames[month - 1]} ${year}` : `Exercice ${year}`;
    const lastDay = month ? new Date(year, month, 0).getDate() : 31;
    const startDate = month ? `${year}-${String(month).padStart(2, '0')}-01` : `${year}-01-01`;
    const endDate = month ? `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}` : `${year}-12-31`;

    const period: Period = {
      id: `per-${code}`,
      code,
      label,
      year,
      month,
      periodType,
      startDate,
      endDate,
      status: 'ouverte',
    };
    state.periods.push(period);
    state.obligationsPeriods = buildObligationPeriodsForState(state);
    appendAudit(state, req.authUser!, 'CREATE_PERIOD', 'periods', period.id, `Ouverture période ${period.label}`);
    saveState(state);
    res.status(201).json({ period, obligationsPeriods: state.obligationsPeriods });
  });

  app.post('/api/periods/:id/close', requireAuth, requirePermission('periods:close'), (req: AuthedRequest, res) => {
    const state = loadState();
    const period = state.periods.find((p) => p.id === req.params.id);
    if (!period) {
      res.status(404).json({ error: 'Période introuvable.' });
      return;
    }
    period.status = 'cloturee';
    period.closedAt = new Date().toISOString();
    period.closedByUserId = req.authUser!.id;
    for (const op of state.obligationsPeriods) {
      if (op.periodId === period.id) op.isLocked = true;
    }
    appendAudit(state, req.authUser!, 'CLOSE_PERIOD', 'periods', period.id, `Clôture définitive de la période ${period.label}`);
    saveState(state);
    res.json({ period, obligationsPeriods: state.obligationsPeriods });
  });

  // --- MOTEUR FISCAL & CALCULATEURS ---
  app.post('/api/calculations/preview', requireAuth, (req: AuthedRequest, res) => {
    const state = loadState();
    const { obligationId, periodId, inputs } = req.body ?? {};
    const ob = state.obligations.find((o) => o.id === obligationId);
    const period = state.periods.find((p) => p.id === periodId);
    const co = state.companyObligations.find((c) => c.obligationId === obligationId);
    if (!ob || !period || !co) {
      res.status(404).json({ error: 'Obligation ou période introuvable.' });
      return;
    }
    const op = state.obligationsPeriods.find((o) => o.obligationId === obligationId && o.periodId === periodId);
    const rule = selectApplicableTaxRule(state.taxRules, ob.id, period.startDate, period.endDate);
    const docsCount = state.documents.filter((dItem) => dItem.obligationId === ob.id && dItem.periodId === period.id).length;

    const result = calculateTax({
      company: state.company,
      obligation: ob,
      companyObligation: co,
      period,
      obligationPeriod: op,
      taxRule: rule,
      inputs: inputs ?? {},
      existingDocumentsCount: docsCount,
    });
    res.json({ result, taxRule: rule });
  });

  app.post('/api/calculations', requireAuth, requirePermission('calculations:run'), (req: AuthedRequest, res) => {
    const state = loadState();
    const { obligationId, periodId, inputs } = req.body ?? {};
    const ob = state.obligations.find((o) => o.id === obligationId);
    const period = state.periods.find((p) => p.id === periodId);
    const co = state.companyObligations.find((c) => c.obligationId === obligationId);
    if (!ob || !period || !co) {
      res.status(404).json({ error: 'Obligation ou période introuvable.' });
      return;
    }

    try {
      assertPeriodMutable(period.status, false);
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Période clôturée.' });
      return;
    }

    let op = state.obligationsPeriods.find((o) => o.obligationId === obligationId && o.periodId === periodId);
    if (!op) {
      res.status(400).json({ error: 'Activez cette obligation pour la période avant d’enregistrer un calcul.' });
      return;
    }

    const rule = selectApplicableTaxRule(state.taxRules, ob.id, period.startDate, period.endDate);
    const docsCount = state.documents.filter((dItem) => dItem.obligationId === ob.id && dItem.periodId === period.id).length;

    const result = calculateTax({
      company: state.company,
      obligation: ob,
      companyObligation: co,
      period,
      obligationPeriod: op,
      taxRule: rule,
      inputs: inputs ?? {},
      existingDocumentsCount: docsCount,
    });

    if (result.validationStatus !== 'valide') {
      res.status(422).json({
        error: result.blockingReason || 'Règle réglementaire à confirmer',
        result,
      });
      return;
    }

    const calc: TaxCalculation = {
      id: `calc-${crypto.randomUUID()}`,
      obligationPeriodId: op.id,
      obligationId: ob.id,
      periodId: period.id,
      taxRuleId: rule?.id ?? null,
      calculatorType: result.calculatorType,
      currency: result.currency,
      inputs: inputs ?? {},
      steps: result.steps,
      taxableBase: result.taxableBase,
      grossTax: result.grossTax,
      creditsApplied: result.creditsApplied,
      adjustments: result.adjustments,
      netAmountDue: result.netAmountDue,
      creditCarryForward: result.creditCarryForward,
      controlChecks: result.controlChecks,
      validationStatus: result.validationStatus,
      calculatedByUserId: req.authUser!.id,
      createdAt: new Date().toISOString(),
    };

    state.taxCalculations.unshift(calc);
    recomputeObligationPeriod(state, op.id);
    appendAudit(
      state,
      req.authUser!,
      'SAVE_CALCULATION',
      'tax_calculations',
      calc.id,
      `Calcul ${ob.code} (${period.label}) : ${calc.netAmountDue} ${calc.currency}`,
      undefined,
      calc,
    );
    saveState(state);
    res.status(201).json({ calculation: calc, obligationPeriod: op });
  });

  // --- DÉCLARATIONS ---
  app.post('/api/declarations', requireAuth, requirePermission('declarations:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const {
      obligationPeriodId,
      declarationType = 'initiale',
      parentDeclarationId,
      declaredBase,
      declaredAmount,
      declarationDate,
      referenceNumber,
      status = 'deposee',
      receiptDocumentId,
      notes,
    } = req.body ?? {};

    const op = state.obligationsPeriods.find((o) => o.id === obligationPeriodId);
    if (!op) {
      res.status(404).json({ error: 'Échéance introuvable.' });
      return;
    }
    const ob = state.obligations.find((o) => o.id === op.obligationId)!;
    const period = state.periods.find((p) => p.id === op.periodId)!;

    try {
      assertPeriodMutable(period.status, declarationType === 'rectificative');
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Période clôturée.' });
      return;
    }

    const ref = String(referenceNumber ?? '').trim();
    if (!ref) {
      res.status(400).json({ error: 'Le numéro de référence de la déclaration est obligatoire.' });
      return;
    }

    const decl: Declaration = {
      id: `decl-${crypto.randomUUID()}`,
      obligationPeriodId: op.id,
      obligationId: ob.id,
      periodId: period.id,
      authorityId: ob.authorityId,
      declarationType,
      parentDeclarationId,
      declaredBase: roundMoney(d(declaredBase ?? 0), op.currency),
      declaredAmount: roundMoney(d(declaredAmount ?? 0), op.currency),
      currency: op.currency,
      declarationDate: String(declarationDate ?? new Date().toISOString().slice(0, 10)),
      referenceNumber: ref,
      status,
      receiptDocumentId,
      notes: notes ? String(notes).trim() : undefined,
      createdByUserId: req.authUser!.id,
      createdAt: new Date().toISOString(),
    };

    state.declarations.unshift(decl);
    recomputeObligationPeriod(state, op.id);
    appendAudit(
      state,
      req.authUser!,
      'CREATE_DECLARATION',
      'declarations',
      decl.id,
      `Déclaration ${decl.declarationType} ${ob.code} (${period.label}) — Réf: ${decl.referenceNumber}`,
      undefined,
      decl,
    );
    saveState(state);
    res.status(201).json({ declaration: decl, obligationPeriod: op });
  });

  // --- PAIEMENTS ---
  app.post('/api/payments', requireAuth, requirePermission('payments:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const {
      obligationPeriodId,
      declarationId,
      paymentDate,
      bankName,
      referenceNumber,
      amount,
      currency,
      exchangeRateId,
      paymentMode = 'virement',
      proofDocumentId,
      notes,
    } = req.body ?? {};

    const op = state.obligationsPeriods.find((o) => o.id === obligationPeriodId);
    if (!op) {
      res.status(404).json({ error: 'Échéance introuvable.' });
      return;
    }
    const ob = state.obligations.find((o) => o.id === op.obligationId)!;
    const fx = exchangeRateId
      ? state.exchangeRates.find((r) => r.id === exchangeRateId)
      : state.exchangeRates[0] ?? null;

    let allocation;
    try {
      allocation = validateAndComputePayment({
        obligationPeriod: op,
        existingPayments: state.payments,
        amount,
        currency: currency ?? op.currency,
        referenceNumber: String(referenceNumber ?? ''),
        bankName: String(bankName ?? ''),
        paymentDate: String(paymentDate ?? new Date().toISOString().slice(0, 10)),
        exchangeRate: fx,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Paiement invalide.' });
      return;
    }

    const payment: Payment = {
      id: `pay-${crypto.randomUUID()}`,
      obligationPeriodId: op.id,
      obligationId: op.obligationId,
      periodId: op.periodId,
      declarationId,
      paymentDate: String(paymentDate ?? new Date().toISOString().slice(0, 10)),
      bankName: String(bankName).trim(),
      referenceNumber: String(referenceNumber).trim(),
      amount: roundMoney(d(amount), currency ?? op.currency),
      currency: currency ?? op.currency,
      exchangeRateId: currency !== op.currency ? fx?.id : undefined,
      exchangeRateUsed: allocation.exchangeRateUsed,
      convertedAmountPrimary: allocation.amountInObligationCurrency,
      paymentMode,
      proofDocumentId,
      notes: notes ? String(notes).trim() : undefined,
      createdByUserId: req.authUser!.id,
      createdAt: new Date().toISOString(),
    };

    state.payments.unshift(payment);
    recomputeObligationPeriod(state, op.id);
    appendAudit(
      state,
      req.authUser!,
      'CREATE_PAYMENT',
      'payments',
      payment.id,
      `Paiement ${ob.code} de ${payment.amount} ${payment.currency} (${payment.bankName} / ${payment.referenceNumber})`,
      undefined,
      payment,
    );
    saveState(state);
    res.status(201).json({ payment, obligationPeriod: op });
  });

  // --- DOCUMENTS & STOCKAGE PRIVÉ + URLS TEMPORAIRES ---
  app.post('/api/documents', requireAuth, requirePermission('documents:write'), upload.single('file'), (req: AuthedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Aucun fichier valide reçu.' });
      return;
    }

    const state = loadState();
    const safeFilePath = resolveVaultFile(req.file.filename);
    const fileBuf = fs.readFileSync(safeFilePath);
    const sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');

    const doc: DocumentRecord = {
      id: `doc-${crypto.randomUUID()}`,
      companyId: state.company.id,
      obligationId: req.body?.obligationId || undefined,
      obligationPeriodId: req.body?.obligationPeriodId || undefined,
      authorityId: req.body?.authorityId || undefined,
      periodId: req.body?.periodId || undefined,
      paymentId: req.body?.paymentId || undefined,
      declarationId: req.body?.declarationId || undefined,
      documentType: req.body?.documentType || 'autre',
      originalName: req.file.originalname,
      storedFilename: req.file.filename,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      sha256,
      documentDate: String(req.body?.documentDate || new Date().toISOString().slice(0, 10)),
      uploadedByUserId: req.authUser!.id,
      isArchived: false,
      createdAt: new Date().toISOString(),
    };

    // Important : ne jamais marquer une obligation comme payée uniquement parce qu'un document a été importé !
    state.documents.unshift(doc);
    appendAudit(
      state,
      req.authUser!,
      'UPLOAD_DOCUMENT',
      'documents',
      doc.id,
      `Import pièce "${doc.originalName}" (${doc.documentType})`,
    );
    saveState(state);
    res.status(201).json({ document: doc });
  });

  app.get('/api/documents/:id/signed-url', requireAuth, requirePermission('documents:read'), (req, res) => {
    const state = loadState();
    const doc = state.documents.find((dItem) => dItem.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    const exp = Date.now() + 5 * 60 * 1000; // URL temporaire valide 5 minutes
    const sig = signDocumentUrl(doc.id, exp);
    res.json({
      url: `/api/documents/${doc.id}/file?exp=${exp}&sig=${sig}`,
      expiresAt: new Date(exp).toISOString(),
    });
  });

  app.get('/api/documents/:id/file', (req, res) => {
    const exp = Number(req.query['exp'] ?? 0);
    const sig = String(req.query['sig'] ?? '');
    if (!exp || exp < Date.now()) {
      res.status(403).json({ error: 'URL temporaire expirée.' });
      return;
    }
    const expected = signDocumentUrl(req.params.id, exp);
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(403).json({ error: 'Signature de document invalide.' });
      return;
    }

    const state = loadState();
    const doc = state.documents.find((dItem) => dItem.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }

    const filePath = resolveVaultFile(doc.storedFilename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Fichier physique introuvable dans le coffre.' });
      return;
    }

    res.setHeader('Content-Type', doc.mimeType);
    const disposition = req.query['download'] === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(doc.originalName)}"`);
    fs.createReadStream(filePath).pipe(res);
  });

  app.patch('/api/documents/:id/archive', requireAuth, requirePermission('documents:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const doc = state.documents.find((dItem) => dItem.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    doc.isArchived = Boolean(req.body?.isArchived ?? true);
    appendAudit(state, req.authUser!, 'ARCHIVE_DOCUMENT', 'documents', doc.id, `${doc.isArchived ? 'Archivage' : 'Désarchivage'} du document ${doc.originalName}`);
    saveState(state);
    res.json({ document: doc });
  });

  // --- TÂCHES & RÉCURRENCES ---
  app.post('/api/tasks', requireAuth, requirePermission('tasks:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const title = String(req.body?.title ?? '').trim();
    if (!title) {
      res.status(400).json({ error: 'Le titre de la tâche est obligatoire.' });
      return;
    }
    const task: Task = {
      id: `tsk-${crypto.randomUUID()}`,
      title,
      description: String(req.body?.description ?? '').trim(),
      frequency: req.body?.frequency ?? 'ponctuelle',
      dueDate: String(req.body?.dueDate ?? new Date().toISOString().slice(0, 10)),
      status: req.body?.status ?? 'a_faire',
      priority: req.body?.priority ?? 'normale',
      observations: String(req.body?.observations ?? '').trim(),
      assignedToUserId: req.authUser!.id,
      periodId: req.body?.periodId || undefined,
      obligationIds: Array.isArray(req.body?.obligationIds) ? req.body.obligationIds : [],
      createdAt: new Date().toISOString(),
    };
    state.tasks.unshift(task);
    appendAudit(state, req.authUser!, 'CREATE_TASK', 'tasks', task.id, `Création tâche "${task.title}"`);
    saveState(state);
    res.status(201).json({ task });
  });

  app.patch('/api/tasks/:id', requireAuth, requirePermission('tasks:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const task = state.tasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Tâche introuvable.' });
      return;
    }
    if (req.body?.status) {
      task.status = req.body.status;
      task.completedAt = task.status === 'terminee' ? new Date().toISOString() : undefined;
    }
    if (req.body?.observations !== undefined) {
      task.observations = String(req.body.observations);
    }
    if (req.body?.priority) {
      task.priority = req.body.priority;
    }
    appendAudit(state, req.authUser!, 'UPDATE_TASK', 'tasks', task.id, `Mise à jour tâche "${task.title}" -> ${task.status}`);
    saveState(state);
    res.json({ task });
  });

  app.post('/api/tasks/generate-recurring', requireAuth, requirePermission('tasks:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const periodId = String(req.body?.periodId ?? state.periods.find((p) => p.periodType === 'mensuelle')?.id ?? '');
    const period = state.periods.find((p) => p.id === periodId);
    const baseMonth = period ? period.startDate.slice(0, 7) : new Date().toISOString().slice(0, 7);

    const created: Task[] = [];
    for (const tpl of state.taskTemplates) {
      if (!tpl.isActive) continue;
      const dueDate = `${baseMonth}-${String(Math.min(28, Math.max(1, tpl.dayOfMonth))).padStart(2, '0')}`;
      const alreadyExists = state.tasks.some((t) => t.templateId === tpl.id && t.dueDate === dueDate);
      if (alreadyExists) continue;

      const t: Task = {
        id: `tsk-${crypto.randomUUID()}`,
        title: tpl.title,
        description: tpl.description,
        frequency: tpl.frequency,
        dueDate,
        status: 'a_faire',
        priority: 'haute',
        observations: '',
        templateId: tpl.id,
        assignedToUserId: req.authUser!.id,
        periodId: period?.id,
        obligationIds: tpl.obligationId ? [tpl.obligationId] : [],
        createdAt: new Date().toISOString(),
      };
      state.tasks.unshift(t);
      created.push(t);
    }

    appendAudit(state, req.authUser!, 'GENERATE_RECURRING_TASKS', 'tasks', periodId, `Génération de ${created.length} tâche(s) récurrente(s)`);
    saveState(state);
    res.json({ createdCount: created.length, tasks: state.tasks });
  });

  // --- NOTIFICATIONS & RAPPELS ---
  app.post('/api/notifications/evaluate', requireAuth, (req: AuthedRequest, res) => {
    const state = loadState();
    const today = new Date().toISOString().slice(0, 10);
    const userId = req.authUser!.id;
    const obMap = new Map(state.obligations.map((o) => [o.id, o]));
    let added = 0;

    for (const op of state.obligationsPeriods) {
      const { stage, daysRemaining } = evaluateReminderStage(op.dueDate, op.status, today);
      if (!stage) continue;
      const exists = state.notifications.some(
        (n) => n.userId === userId && n.obligationPeriodId === op.id && n.reminderStage === stage && n.triggerDate === today,
      );
      if (exists) continue;
      const ob = obMap.get(op.obligationId);
      state.notifications.unshift({
        id: `notif-${crypto.randomUUID()}`,
        userId,
        obligationPeriodId: op.id,
        reminderStage: stage,
        title: `${stage} · ${ob?.code ?? 'Obligation'}`,
        message:
          stage === 'Retard'
            ? `Échéance dépassée de ${Math.abs(daysRemaining)} jour(s) (date limite ${op.dueDate}).`
            : `Échéance fixée au ${op.dueDate} (${daysRemaining === 0 ? "aujourd'hui" : `dans ${daysRemaining} jour(s)`}).`,
        isRead: false,
        triggerDate: today,
        createdAt: new Date().toISOString(),
      });
      added++;
    }
    saveState(state);
    res.json({ added, notifications: state.notifications.filter((n) => n.userId === userId) });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const state = loadState();
    const notif = state.notifications.find((n) => n.id === req.params.id && n.userId === req.authUser!.id);
    if (notif) {
      notif.isRead = true;
      saveState(state);
    }
    res.json({ ok: true });
  });

  app.put('/api/notification-settings', requireAuth, (req: AuthedRequest, res) => {
    const state = loadState();
    const userId = req.authUser!.id;
    let setting = state.notificationSettings.find((s) => s.userId === userId);
    if (!setting) {
      setting = {
        id: `ns-${userId}`,
        userId,
        remindJ10: true,
        remindJ5: true,
        remindJ1: true,
        remindJ0: true,
        remindOverdue: true,
        emailAlerts: false,
        updatedAt: new Date().toISOString(),
      };
      state.notificationSettings.push(setting);
    }
    Object.assign(setting, {
      remindJ10: req.body?.remindJ10 ?? setting.remindJ10,
      remindJ5: req.body?.remindJ5 ?? setting.remindJ5,
      remindJ1: req.body?.remindJ1 ?? setting.remindJ1,
      remindJ0: req.body?.remindJ0 ?? setting.remindJ0,
      remindOverdue: req.body?.remindOverdue ?? setting.remindOverdue,
      emailAlerts: req.body?.emailAlerts ?? setting.emailAlerts,
      updatedAt: new Date().toISOString(),
    });
    saveState(state);
    res.json({ notificationSettings: setting });
  });

  // --- MOTEUR DE RÉGLEMENTATION VERSIONNÉ (PARAMÈTRES FISCAUX) ---
  app.post('/api/tax-rules', requireAuth, requirePermission('tax_rules:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const {
      obligationId,
      versionCode,
      title,
      legalBasis,
      legalReference,
      effectiveFrom,
      applicabilityConditions,
      officialSource,
      verificationStatus = 'a_confirmer',
      ratePercent = '0',
      fixedAmount = '0',
      minimumAmount = '0',
      currency = 'USD',
    } = req.body ?? {};

    if (!obligationId || !versionCode || !title || !legalBasis || !officialSource || !effectiveFrom) {
      res.status(400).json({
        error: 'Code version, intitulé, base légale, source officielle et date d’entrée en vigueur sont obligatoires.',
      });
      return;
    }

    if (state.taxRules.some((r) => r.versionCode === versionCode)) {
      res.status(409).json({ error: `Le code version ${versionCode} existe déjà.` });
      return;
    }

    // Ne jamais écraser les anciens barèmes : on borne la date de fin de la règle précédente à J-1
    const prevDate = new Date(`${effectiveFrom}T00:00:00Z`);
    prevDate.setUTCDate(prevDate.getUTCDate() - 1);
    const prevEnd = prevDate.toISOString().slice(0, 10);

    for (const existing of state.taxRules) {
      if (existing.obligationId === obligationId && existing.effectiveTo === null && existing.effectiveFrom < effectiveFrom) {
        existing.effectiveTo = prevEnd;
      }
    }

    const newRule: TaxRule = {
      id: `rule-${crypto.randomUUID()}`,
      obligationId,
      versionCode: String(versionCode).trim(),
      title: String(title).trim(),
      legalBasis: String(legalBasis).trim(),
      legalReference: String(legalReference ?? '').trim(),
      effectiveFrom: String(effectiveFrom),
      effectiveTo: null,
      applicabilityConditions: String(applicabilityConditions ?? '').trim(),
      officialSource: String(officialSource).trim(),
      verificationStatus,
      ratePercent: String(ratePercent),
      fixedAmount: String(fixedAmount),
      minimumAmount: String(minimumAmount),
      currency,
      parameters: req.body?.parameters ?? {},
      brackets: Array.isArray(req.body?.brackets) ? req.body.brackets : undefined,
      createdAt: new Date().toISOString(),
    };

    state.taxRules.unshift(newRule);
    appendAudit(state, req.authUser!, 'CREATE_TAX_RULE', 'tax_rules', newRule.id, `Nouvelle règle versionnée ${newRule.versionCode} (${newRule.verificationStatus})`);
    saveState(state);
    res.status(201).json({ taxRule: newRule, taxRules: state.taxRules });
  });

  app.patch('/api/tax-rules/:id/verify', requireAuth, requirePermission('tax_rules:write'), (req: AuthedRequest, res) => {
    const state = loadState();
    const rule = state.taxRules.find((r) => r.id === req.params.id);
    if (!rule) {
      res.status(404).json({ error: 'Règle fiscale introuvable.' });
      return;
    }
    const nextStatus = req.body?.verificationStatus === 'verifie' ? 'verifie' : 'a_confirmer';
    rule.verificationStatus = nextStatus;
    appendAudit(state, req.authUser!, 'VERIFY_TAX_RULE', 'tax_rules', rule.id, `Statut règle ${rule.versionCode} -> ${nextStatus}`);
    saveState(state);
    res.json({ taxRule: rule });
  });

  // --- RAPPORTS ---
  app.post('/api/reports', requireAuth, requirePermission('reports:generate'), (req: AuthedRequest, res) => {
    const state = loadState();
    const report: ReportRecord = {
      id: `rep-${crypto.randomUUID()}`,
      reportType: req.body?.reportType ?? 'mensuel',
      format: req.body?.format === 'XLSX' ? 'XLSX' : 'PDF',
      title: String(req.body?.title ?? 'Rapport fiscal').trim(),
      periodCode: String(req.body?.periodCode ?? 'Toutes'),
      generatedByUserId: req.authUser!.id,
      parameters: req.body?.parameters ?? {},
      createdAt: new Date().toISOString(),
    };
    state.reports.unshift(report);
    appendAudit(state, req.authUser!, 'GENERATE_REPORT', 'reports', report.id, `Génération rapport ${report.format} : ${report.title}`);
    saveState(state);
    res.status(201).json({ report });
  });

  // --- SAUVEGARDE & RESTAURATION ---
  app.get('/api/backup/export', requireAuth, requirePermission('backup:manage'), (req: AuthedRequest, res) => {
    const state = loadState();
    appendAudit(state, req.authUser!, 'EXPORT_BACKUP', 'system', 'backup', 'Export complet de sauvegarde chiffrée/JSON');
    saveState(state);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="echeance-pro-rdc-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(state, null, 2));
  });

  app.post('/api/backup/restore', requireAuth, requirePermission('backup:manage'), (req: AuthedRequest, res) => {
    const incoming = req.body?.snapshot as DatabaseState | undefined;
    if (!incoming || !incoming.company || !Array.isArray(incoming.obligations) || !Array.isArray(incoming.users)) {
      res.status(400).json({ error: 'Fichier de sauvegarde invalide ou incomplet.' });
      return;
    }
    incoming.obligationsPeriods = buildObligationPeriodsForState(incoming);
    appendAudit(incoming, req.authUser!, 'RESTORE_BACKUP', 'system', 'backup', 'Restauration complète depuis sauvegarde');
    saveState(incoming);
    res.json({ ok: true });
  });

  // Error handler multer/API
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API Error:', err);
    const msg = err instanceof Error ? err.message : 'Erreur interne du serveur.';
    res.status(400).json({ error: msg });
  });

  // Vite dev / static production
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ÉCHÉANCE PRO RDC server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
