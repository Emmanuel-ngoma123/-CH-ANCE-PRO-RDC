import { useState, type FormEvent } from 'react';
import { BookOpen, CheckCircle2, Plus, Shield, Users } from 'lucide-react';
import { apiRequest, type BootstrapData } from '../lib/api';
import { getRoleLabel } from '../engine/auth';
import type { CurrencyCode, UserRole, VerificationStatus } from '../types/domain';

interface TaxRulesSettingsViewProps {
  data: BootstrapData;
  onRefresh: () => Promise<void>;
  initialSection?: 'rules' | 'users' | 'profile' | 'docs';
}

export function TaxRulesSettingsView({
  data,
  onRefresh,
  initialSection = 'rules',
}: TaxRulesSettingsViewProps) {
  const [section, setSection] = useState<'rules' | 'users' | 'profile' | 'docs'>(initialSection);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Nouvelle règle versionnée
  const [obligationId, setObligationId] = useState(data.obligations[0]?.id ?? '');
  const [versionCode, setVersionCode] = useState('');
  const [title, setTitle] = useState('');
  const [legalBasis, setLegalBasis] = useState('');
  const [legalReference, setLegalReference] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('2027-01-01');
  const [officialSource, setOfficialSource] = useState('');
  const [ratePercent, setRatePercent] = useState('0');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>('a_confirmer');

  // Nouvel utilisateur
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uRole, setURole] = useState<UserRole>('charge_fiscalite');
  const [uTitle, setUTitle] = useState('Chargé de Fiscalité');
  const [createdRecovery, setCreatedRecovery] = useState<string | null>(null);

  // Profil
  const [pName, setPName] = useState(data.user.fullName);
  const [pTitle, setPTitle] = useState(data.user.title ?? '');
  const [pPhone, setPPhone] = useState(data.user.phone ?? '');
  const [pNewPass, setPNewPass] = useState('');

  async function handleCreateRule(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/tax-rules', {
        method: 'POST',
        body: JSON.stringify({
          obligationId,
          versionCode,
          title,
          legalBasis,
          legalReference,
          effectiveFrom,
          officialSource,
          ratePercent,
          currency,
          verificationStatus,
        }),
      });
      setVersionCode('');
      setTitle('');
      setLegalBasis('');
      setLegalReference('');
      setOfficialSource('');
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: 'Nouveau barème versionné enregistré sans écraser les anciennes périodes.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur création barème.' });
    }
  }

  async function handleVerifyRule(ruleId: string, nextStatus: VerificationStatus) {
    setFeedback(null);
    try {
      await apiRequest(`/api/tax-rules/${ruleId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ verificationStatus: nextStatus }),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: `Statut du barème mis à jour (${nextStatus}).` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur.' });
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setCreatedRecovery(null);
    try {
      const res = await apiRequest<{ recoveryCode: string }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: uName,
          email: uEmail,
          password: uPass,
          role: uRole,
          title: uTitle,
        }),
      });
      setCreatedRecovery(res.recoveryCode);
      setUName('');
      setUEmail('');
      setUPass('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Utilisateur créé.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Création échouée.' });
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: pName,
          title: pTitle,
          phone: pPhone,
          newPassword: pNewPass || undefined,
        }),
      });
      setPNewPass('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Profil personnel mis à jour.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur profil.' });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Paramètres Fiscaux, Sécurité & Documentation</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Barèmes réglementaires versionnés sans rétroactivité, rôles d’accès et documentation complète.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {[
            { id: 'rules', label: 'Barèmes versionnés' },
            ...(data.user.role === 'admin' ? [{ id: 'users', label: 'Utilisateurs & Rôles' }] : []),
            { id: 'profile', label: 'Mon profil' },
            { id: 'docs', label: 'Guide & Architecture' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id as typeof section)}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                section === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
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

      {section === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-4">Version & Source</th>
                    <th className="py-2.5 px-3">Période d’effet</th>
                    <th className="py-2.5 px-3 text-right">Taux</th>
                    <th className="py-2.5 px-3">Statut</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.taxRules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <div className="font-mono font-semibold text-slate-900">{rule.versionCode}</div>
                        <div className="text-slate-700 font-medium">{rule.title}</div>
                        <div className="text-slate-500 text-[11px]">
                          {rule.legalBasis} · {rule.officialSource}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {rule.effectiveFrom} → {rule.effectiveTo ?? 'En vigueur'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {rule.brackets ? 'Barème' : `${rule.ratePercent}%`}
                      </td>
                      <td className="py-2.5 px-3">
                        {rule.verificationStatus === 'verifie' ? (
                          <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Vérifié
                          </span>
                        ) : (
                          <span className="text-[#DC2626] font-semibold">À confirmer</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            handleVerifyRule(
                              rule.id,
                              rule.verificationStatus === 'verifie' ? 'a_confirmer' : 'verifie',
                            )
                          }
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded text-[11px] font-medium cursor-pointer"
                        >
                          {rule.verificationStatus === 'verifie' ? 'Marquer à confirmer' : 'Confirmer'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleCreateRule} className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Nouvelle version de barème</h2>
            <p className="text-[11px] text-slate-500">
              Clôture automatiquement le barème précédent à J-1 sans jamais modifier les calculs passés.
            </p>
            <select
              value={obligationId}
              onChange={(e) => setObligationId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              {data.obligations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} — {o.name}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Code version (ex. TVA-LF2027)"
              value={versionCode}
              onChange={(e) => setVersionCode(e.target.value)}
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
            />
            <input
              required
              placeholder="Intitulé de la règle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              required
              placeholder="Base légale (ex. Loi de Finances 2027)"
              value={legalBasis}
              onChange={(e) => setLegalBasis(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              placeholder="Référence article"
              value={legalReference}
              onChange={(e) => setLegalReference(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              required
              placeholder="Source officielle (ex. Journal Officiel RDC)"
              value={officialSource}
              onChange={(e) => setOfficialSource(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="col-span-2 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Taux %"
                value={ratePercent}
                onChange={(e) => setRatePercent(e.target.value)}
                className="px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="USD">USD</option>
                <option value="CDF">CDF</option>
              </select>
              <select
                value={verificationStatus}
                onChange={(e) => setVerificationStatus(e.target.value as VerificationStatus)}
                className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="a_confirmer">À confirmer</option>
                <option value="verifie">Vérifié</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full py-2 bg-[#1D4ED8] text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Publier la version</span>
            </button>
          </form>
        </div>
      )}

      {section === 'users' && data.user.role === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center gap-2 mb-4">
              <Users className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-semibold text-slate-900">Comptes utilisateurs & Rôles</h2>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {data.users.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">{u.fullName}</div>
                    <div className="text-slate-500">
                      {u.email} · {u.title || getRoleLabel(u.role)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Rôle de ${u.fullName}`}
                      value={u.role}
                      onChange={async (e) => {
                        await apiRequest(`/api/users/${u.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ role: e.target.value }),
                        });
                        await onRefresh();
                      }}
                      className="px-2 py-1 border border-slate-200 rounded bg-white"
                    >
                      <option value="admin">Administrateur</option>
                      <option value="charge_fiscalite">Chargé de fiscalité</option>
                      <option value="auditeur">Auditeur</option>
                      <option value="lecteur">Lecteur</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleCreateUser} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Créer un collaborateur</h2>
            {createdRecovery && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-[#15803D]">
                Code de récupération à transmettre : <span className="font-mono font-semibold">{createdRecovery}</span>
              </div>
            )}
            <input
              required
              placeholder="Nom complet"
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              type="email"
              required
              placeholder="Adresse e-mail"
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Mot de passe initial (min 8 car.)"
              value={uPass}
              onChange={(e) => setUPass(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              placeholder="Fonction"
              value={uTitle}
              onChange={(e) => setUTitle(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value as UserRole)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="charge_fiscalite">Chargé de fiscalité</option>
              <option value="auditeur">Auditeur (lecture & rapports)</option>
              <option value="lecteur">Lecteur (consultation)</option>
              <option value="admin">Administrateur</option>
            </select>
            <button
              type="submit"
              className="w-full py-2 bg-[#1D4ED8] text-white text-xs font-medium rounded-md cursor-pointer"
            >
              Créer le compte
            </button>
          </form>
        </div>
      )}

      {section === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-lg p-6 max-w-lg space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#1D4ED8]" />
            <h2 className="text-sm font-semibold text-slate-900">Mon profil ({getRoleLabel(data.user.role)})</h2>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nom complet</label>
            <input
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Fonction</label>
            <input
              value={pTitle}
              onChange={(e) => setPTitle(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
            <input
              value={pPhone}
              onChange={(e) => setPPhone(e.target.value)}
              className="w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nouveau mot de passe (laisser vide pour conserver l’actuel)
            </label>
            <input
              type="password"
              minLength={8}
              value={pNewPass}
              onChange={(e) => setPNewPass(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-[#1D4ED8] text-white text-xs font-medium rounded-md cursor-pointer"
          >
            Mettre à jour mon profil
          </button>
        </form>
      )}

      {section === 'docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3 text-xs text-slate-700 leading-relaxed">
            <div className="flex items-center gap-2 text-slate-900">
              <BookOpen className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-semibold">Guide Utilisateur — Chargé de Fiscalité RDC</h2>
            </div>
            <p>
              <strong>1. Configuration de l’entreprise :</strong> Renseignez votre NIF, RCCM, Identification Nationale, numéros CNSS/INPP/ONEM et votre régime fiscal (DGE, CDI, CIS) et TVA dans l’onglet <em>Entreprise</em>.
            </p>
            <p>
              <strong>2. Activation des obligations :</strong> Vérifiez chaque taxe dans <em>Obligations</em> avant de l’activer. Les obligations non vérifiées ou incompatibles avec votre régime TVA sont bloquées automatiquement.
            </p>
            <p>
              <strong>3. Calculs et contrôles :</strong> Utilisez les <em>Calculateurs</em> (TVA 16%, IPR progressif, IBP 30% / min 1% CA, CNSS 18%, INPP 3/2/1%, ONEM 0,2%). Toute règle non vérifiée affiche <em>« Règle réglementaire à confirmer »</em> et empêche la validation.
            </p>
            <p>
              <strong>4. Déclarations et paiements :</strong> Enregistrez vos déclarations initiales ou rectificatives, puis saisissez vos paiements intégraux ou partiels. L’import d’un récépissé ne marque jamais une obligation comme payée sans enregistrement bancaire explicite.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3 text-xs text-slate-700 leading-relaxed">
            <div className="flex items-center gap-2 text-slate-900">
              <Shield className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-semibold">Documentation Technique & Connexion Supabase</h2>
            </div>
            <p>
              <strong>Moteur décimal centralisé :</strong> Tous les montants sont calculés via <code>decimal.js</code> en précision fixe côté serveur. Les devises <strong>CDF (FC)</strong> et <strong>USD ($)</strong> ne sont jamais additionnées directement sans taux BCC enregistré.
            </p>
            <p>
              <strong>Schéma PostgreSQL Supabase (24 tables) :</strong> Le script complet incluant clés étrangères, contraintes d’unicité anti-doublon et politiques RLS est disponible dans <code>/supabase/migrations/001_initial_schema.sql</code>.
            </p>
            <p>
              <strong>Mode de stockage actif :</strong>{' '}
              <span className="font-mono font-semibold text-slate-900">
                {data.storageMode === 'supabase'
                  ? 'Supabase PostgreSQL connecté'
                  : 'Stockage serveur local sécurisé (configurez SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans vos secrets serveur pour activer la synchronisation Supabase)'}
              </span>
            </p>
            <p>
              <strong>Sécurité des fichiers & sessions :</strong> Les pièces justificatives sont stockées hors répertoire public et servies par URLs temporaires signées HMAC valides 5 minutes. Les sessions utilisent des jetons Bearer signés et conservés uniquement en mémoire.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
