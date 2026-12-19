import { useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, HelpCircle, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { apiRequest, type BootstrapData } from '../lib/api';
import type { ApplicabilityStatus, CalculatorType, CurrencyCode, Periodicity } from '../types/domain';

interface ObligationsViewProps {
  data: BootstrapData;
  onRefresh: () => Promise<void>;
  onOpenCalculator: (obligationId: string) => void;
}

export function ObligationsView({ data, onRefresh, onOpenCalculator }: ObligationsViewProps) {
  const [search, setSearch] = useState('');
  const [authorityFilter, setAuthorityFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [selectedObId, setSelectedObId] = useState<string | null>(data.obligations[0]?.id ?? null);
  const [showNewModal, setShowNewModal] = useState(false);

  const [reasonDraft, setReasonDraft] = useState('');
  const [customDueDayDraft, setCustomDueDayDraft] = useState('');
  const [currencyDraft, setCurrencyDraft] = useState<CurrencyCode | ''>('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Formulaire nouvelle obligation
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAuth, setNewAuth] = useState(data.authorities[0]?.id ?? 'auth-dgi');
  const [newCat, setNewCat] = useState(data.obligationCategories[0]?.id ?? 'cat-local');
  const [newPer, setNewPer] = useState<Periodicity>('mensuelle');
  const [newDueDay, setNewDueDay] = useState('15');
  const [newCurr, setNewCurr] = useState<CurrencyCode>('USD');
  const [newLegal, setNewLegal] = useState('');

  const authMap = useMemo(() => new Map(data.authorities.map((a) => [a.id, a])), [data.authorities]);
  const catMap = useMemo(() => new Map(data.obligationCategories.map((c) => [c.id, c])), [data.obligationCategories]);
  const coByObId = useMemo(
    () => new Map(data.companyObligations.map((co) => [co.obligationId, co])),
    [data.companyObligations],
  );

  const filtered = useMemo(() => {
    return data.obligations.filter((ob) => {
      const co = coByObId.get(ob.id);
      if (authorityFilter !== 'ALL' && ob.authorityId !== authorityFilter) return false;
      if (statusFilter === 'ACTIVE' && !co?.isActive) return false;
      if (statusFilter === 'INACTIVE' && co?.isActive) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return ob.code.toLowerCase().includes(q) || ob.name.toLowerCase().includes(q);
      }
      return true;
    });
  }, [data.obligations, coByObId, authorityFilter, statusFilter, search]);

  const selectedOb = data.obligations.find((o) => o.id === selectedObId) ?? filtered[0] ?? null;
  const selectedCo = selectedOb ? coByObId.get(selectedOb.id) : undefined;

  function selectObligation(obId: string) {
    setSelectedObId(obId);
    const co = coByObId.get(obId);
    setReasonDraft(co?.applicabilityReason ?? '');
    setCustomDueDayDraft(co?.customDueDay ? String(co.customDueDay) : '');
    setCurrencyDraft(co?.currencyOverride ?? '');
    setFeedback(null);
  }

  async function handleUpdateApplicability(isActive: boolean, applicabilityStatus: ApplicabilityStatus) {
    if (!selectedCo) return;
    setFeedback(null);
    try {
      await apiRequest(`/api/company-obligations/${selectedCo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive,
          applicabilityStatus,
          applicabilityReason: reasonDraft || selectedCo.applicabilityReason,
          customDueDay: customDueDayDraft ? Number(customDueDayDraft) : null,
          currencyOverride: currencyDraft || undefined,
        }),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Statut et paramètres de l’obligation mis à jour.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Modification impossible.' });
    }
  }

  async function handleCreateObligation(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/obligations', {
        method: 'POST',
        body: JSON.stringify({
          code: newCode,
          name: newName,
          description: newDesc,
          authorityId: newAuth,
          categoryId: newCat,
          periodicity: newPer,
          defaultDueDay: Number(newDueDay),
          dueMonthOffset: 1,
          calculatorType: 'GENERIC' as CalculatorType,
          defaultCurrency: newCurr,
          legalBasis: newLegal,
        }),
      });
      setShowNewModal(false);
      setNewCode('');
      setNewName('');
      setNewDesc('');
      setNewLegal('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Obligation ajoutée au registre (en attente de vérification d’applicabilité).' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Création échouée.' });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Registre des Obligations Fiscales & Sociales</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Aucune taxe n’est activée sans vérification explicite de son applicabilité à l’entreprise.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Ajouter une obligation</span>
        </button>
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

      {/* Filtres */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher TVA, IRPP, CNSS, INPP..."
            aria-label="Rechercher une obligation"
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>

        <select
          aria-label="Filtrer par administration"
          value={authorityFilter}
          onChange={(e) => setAuthorityFilter(e.target.value)}
          className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
        >
          <option value="ALL">Toutes administrations</option>
          {data.authorities.map((a) => (
            <option key={a.id} value={a.id}>
              {a.shortName}
            </option>
          ))}
        </select>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {[
            { id: 'ALL', label: 'Toutes' },
            { id: 'ACTIVE', label: 'Actives' },
            { id: 'INACTIVE', label: 'Inactives' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as 'ALL' | 'ACTIVE' | 'INACTIVE')}
              className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                statusFilter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Liste */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Code & Intitulé</th>
                  <th className="py-2.5 px-3">Admin.</th>
                  <th className="py-2.5 px-3">Périodicité</th>
                  <th className="py-2.5 px-3">Applicabilité</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((ob) => {
                  const co = coByObId.get(ob.id);
                  const auth = authMap.get(ob.authorityId);
                  const isSel = selectedOb?.id === ob.id;
                  return (
                    <tr
                      key={ob.id}
                      onClick={() => selectObligation(ob.id)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{ob.code}</div>
                        <div className="text-slate-600 truncate max-w-[260px]">{ob.name}</div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700">{auth?.shortName}</td>
                      <td className="py-2.5 px-3 capitalize text-slate-600">{ob.periodicity}</td>
                      <td className="py-2.5 px-3">
                        {co?.isActive ? (
                          <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Active
                          </span>
                        ) : co?.applicabilityStatus === 'non_applicable' ? (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Non applicable
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#D97706] font-medium">
                            <HelpCircle className="h-3.5 w-3.5" />
                            À vérifier
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Fiche détaillée */}
        {selectedOb && selectedCo && (
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <div className="text-xs font-mono text-[#1D4ED8] font-semibold">{selectedOb.code}</div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">{selectedOb.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenCalculator(selectedOb.id)}
                className="px-3 py-1.5 bg-[#0B192C] hover:bg-slate-800 text-white text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ouvrir calculateur
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">{selectedOb.description}</p>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-md p-3">
              <div>
                <span className="text-slate-500">Administration :</span>{' '}
                <span className="font-medium text-slate-900">{authMap.get(selectedOb.authorityId)?.shortName}</span>
              </div>
              <div>
                <span className="text-slate-500">Catégorie :</span>{' '}
                <span className="font-medium text-slate-900">{catMap.get(selectedOb.categoryId)?.name}</span>
              </div>
              <div>
                <span className="text-slate-500">Échéance légale :</span>{' '}
                <span className="font-mono font-medium text-slate-900">Jour {selectedCo.customDueDay ?? selectedOb.defaultDueDay}</span>
              </div>
              <div>
                <span className="text-slate-500">Devise :</span>{' '}
                <span className="font-mono font-medium text-slate-900">
                  {selectedCo.currencyOverride ?? selectedOb.defaultCurrency}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">Base légale :</span>{' '}
                <span className="text-slate-800">{selectedOb.legalBasis}</span>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <div>
                <label htmlFor="ob-reason" className="block text-xs font-medium text-slate-700 mb-1">
                  Justification d’applicabilité à l’entreprise
                </label>
                <textarea
                  id="ob-reason"
                  rows={2}
                  value={reasonDraft || selectedCo.applicabilityReason}
                  onChange={(e) => setReasonDraft(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ob-dueday" className="block text-xs font-medium text-slate-700 mb-1">
                    Jour d’échéance personnalisé
                  </label>
                  <input
                    id="ob-dueday"
                    type="number"
                    min={1}
                    max={28}
                    placeholder={String(selectedOb.defaultDueDay)}
                    value={customDueDayDraft}
                    onChange={(e) => setCustomDueDayDraft(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor="ob-curr" className="block text-xs font-medium text-slate-700 mb-1">
                    Devise dédiée
                  </label>
                  <select
                    id="ob-curr"
                    value={currencyDraft || selectedCo.currencyOverride || selectedOb.defaultCurrency}
                    onChange={(e) => setCurrencyDraft(e.target.value as CurrencyCode)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="CDF">CDF (FC)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleUpdateApplicability(true, 'applicable')}
                  className="flex-1 py-2 px-3 bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-medium rounded-md cursor-pointer"
                >
                  Valider & Activer
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateApplicability(false, 'non_applicable')}
                  className="flex-1 py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-md cursor-pointer"
                >
                  Marquer Non applicable
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Nouvelle obligation fiscale ou sectorielle</h2>
              <button
                type="button"
                aria-label="Fermer la fenêtre"
                onClick={() => setShowNewModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateObligation} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code unique</label>
                  <input
                    required
                    placeholder="Ex. TAXE_ENVIRON"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Devise</label>
                  <select
                    value={newCurr}
                    onChange={(e) => setNewCurr(e.target.value as CurrencyCode)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="USD">USD</option>
                    <option value="CDF">CDF</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Intitulé complet</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={newAuth}
                  onChange={(e) => setNewAuth(e.target.value)}
                  className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {data.authorities.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.shortName}
                    </option>
                  ))}
                </select>
                <select
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value)}
                  className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {data.obligationCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newPer}
                  onChange={(e) => setNewPer(e.target.value as Periodicity)}
                  className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="mensuelle">Mensuelle</option>
                  <option value="trimestrielle">Trimestrielle</option>
                  <option value="annuelle">Annuelle</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Jour d’échéance</label>
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={newDueDay}
                    onChange={(e) => setNewDueDay(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Base légale</label>
                  <input
                    required
                    value={newLegal}
                    onChange={(e) => setNewLegal(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                placeholder="Description et conditions d’application..."
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-md cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] rounded-md cursor-pointer"
                >
                  Créer l’obligation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
