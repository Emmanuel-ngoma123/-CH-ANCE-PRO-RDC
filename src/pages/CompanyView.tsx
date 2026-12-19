import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Building2, Plus, RefreshCw, Save } from 'lucide-react';
import { apiRequest, type BootstrapData } from '../lib/api';
import type { Company, CompanySite, ExchangeRate } from '../types/domain';

interface CompanyViewProps {
  data: BootstrapData;
  onRefresh: () => Promise<void>;
}

const DRC_PROVINCES = [
  'Kinshasa',
  'Haut-Katanga',
  'Lualaba',
  'Kongo-Central',
  'Nord-Kivu',
  'Sud-Kivu',
  'Ituri',
  'Tshopo',
  'Kasaï-Central',
  'Kasaï-Oriental',
  'Équateur',
  'Tanganyika',
  'Haut-Lomami',
  'Kwilu',
  'Kwango',
  'Mai-Ndombe',
  'Mongala',
  'Nord-Ubangi',
  'Sud-Ubangi',
  'Tshuapa',
  'Bas-Uele',
  'Haut-Uele',
  'Maniema',
  'Sankuru',
  'Lomami',
  'Kasaï',
];

export function CompanyView({ data, onRefresh }: CompanyViewProps) {
  const [form, setForm] = useState<Company>(data.company);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [siteName, setSiteName] = useState('');
  const [siteProvince, setSiteProvince] = useState('Kinshasa');
  const [siteCity, setSiteCity] = useState('');
  const [siteAddress, setSiteAddress] = useState('');

  const [fxRate, setFxRate] = useState('2850.00');
  const [fxDate, setFxDate] = useState(new Date().toISOString().slice(0, 10));
  const [fxSource, setFxSource] = useState('Banque Centrale du Congo (BCC)');

  async function handleSaveCompany(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest<{ company: Company }>('/api/company', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Fiche entreprise enregistrée avec succès.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur d’enregistrement.' });
    } finally {
      setSaving(false);
    }
  }

  function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setFeedback({ type: 'err', text: 'Le logo doit être inférieur à 1 Mo.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, logoDataUrl: String(reader.result ?? '') }));
    };
    reader.readAsDataURL(file);
  }

  async function handleAddSite(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest<{ site: CompanySite }>('/api/company/sites', {
        method: 'POST',
        body: JSON.stringify({
          name: siteName,
          province: siteProvince,
          city: siteCity,
          address: siteAddress,
          isHeadquarters: false,
        }),
      });
      setSiteName('');
      setSiteCity('');
      setSiteAddress('');
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Site d’exploitation ajouté.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur ajout site.' });
    }
  }

  async function handleAddRate(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest<{ exchangeRate: ExchangeRate }>('/api/exchange-rates', {
        method: 'POST',
        body: JSON.stringify({
          baseCurrency: 'USD',
          targetCurrency: 'CDF',
          rate: fxRate,
          effectiveDate: fxDate,
          source: fxSource,
        }),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Nouveau taux de change enregistré.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur taux de change.' });
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Fiche Entreprise & Taux de Change</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Identité légale congolaise, numéros d’affiliation sociale et cours officiels USD/CDF.
        </p>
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

      <form onSubmit={handleSaveCompany} className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-4">
            {form.logoDataUrl ? (
              <img
                src={form.logoDataUrl}
                alt="Logo de l’entreprise"
                className="h-14 w-14 object-contain border border-slate-200 rounded-md bg-white p-1"
              />
            ) : (
              <div className="h-14 w-14 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500">
                <Building2 className="h-6 w-6" />
              </div>
            )}
            <div>
              <div className="text-sm font-semibold text-slate-900">{form.name}</div>
              <label className="text-xs text-[#1D4ED8] hover:underline cursor-pointer">
                Importer le logo de l’entreprise
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="sr-only" />
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Enregistrement...' : 'Enregistrer la fiche'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="comp-name" className="block text-xs font-medium text-slate-700 mb-1">
              Dénomination sociale
            </label>
            <input
              id="comp-name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="comp-curr" className="block text-xs font-medium text-slate-700 mb-1">
              Devise principale
            </label>
            <select
              id="comp-curr"
              value={form.primaryCurrency}
              onChange={(e) => setForm({ ...form, primaryCurrency: e.target.value as 'USD' | 'CDF' })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="USD">Dollar américain (USD)</option>
              <option value="CDF">Franc congolais (CDF / FC)</option>
            </select>
          </div>

          <div>
            <label htmlFor="comp-nif" className="block text-xs font-medium text-slate-700 mb-1">
              NIF (Numéro Impôt DGI)
            </label>
            <input
              id="comp-nif"
              required
              value={form.nif}
              onChange={(e) => setForm({ ...form, nif: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="comp-rccm" className="block text-xs font-medium text-slate-700 mb-1">
              RCCM
            </label>
            <input
              id="comp-rccm"
              required
              value={form.rccm}
              onChange={(e) => setForm({ ...form, rccm: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="comp-idnat" className="block text-xs font-medium text-slate-700 mb-1">
              Identification Nationale
            </label>
            <input
              id="comp-idnat"
              required
              value={form.nationalNumber}
              onChange={(e) => setForm({ ...form, nationalNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label htmlFor="comp-cnss" className="block text-xs font-medium text-slate-700 mb-1">
              N° Affiliation CNSS
            </label>
            <input
              id="comp-cnss"
              value={form.cnssNumber}
              onChange={(e) => setForm({ ...form, cnssNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="comp-inpp" className="block text-xs font-medium text-slate-700 mb-1">
              N° Affiliation INPP
            </label>
            <input
              id="comp-inpp"
              value={form.inppNumber}
              onChange={(e) => setForm({ ...form, inppNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="comp-onem" className="block text-xs font-medium text-slate-700 mb-1">
              N° Affiliation ONEM
            </label>
            <input
              id="comp-onem"
              value={form.onemNumber}
              onChange={(e) => setForm({ ...form, onemNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label htmlFor="comp-prov" className="block text-xs font-medium text-slate-700 mb-1">
              Province
            </label>
            <select
              id="comp-prov"
              value={form.province}
              onChange={(e) => setForm({ ...form, province: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              {DRC_PROVINCES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="comp-city" className="block text-xs font-medium text-slate-700 mb-1">
              Ville
            </label>
            <input
              id="comp-city"
              required
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="comp-addr" className="block text-xs font-medium text-slate-700 mb-1">
              Adresse physique
            </label>
            <input
              id="comp-addr"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>

          <div>
            <label htmlFor="comp-act" className="block text-xs font-medium text-slate-700 mb-1">
              Activité principale
            </label>
            <input
              id="comp-act"
              value={form.activity}
              onChange={(e) => setForm({ ...form, activity: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label htmlFor="comp-taxreg" className="block text-xs font-medium text-slate-700 mb-1">
              Régime fiscal (DGI)
            </label>
            <select
              id="comp-taxreg"
              value={form.taxRegime}
              onChange={(e) => setForm({ ...form, taxRegime: e.target.value as Company['taxRegime'] })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="DGE">DGE — Direction des Grandes Entreprises</option>
              <option value="CDI">CDI — Centre des Impôts</option>
              <option value="CIS">CIS — Centre d’Impôts Synthétiques</option>
              <option value="Réel">Régime du Bénéfice Réel</option>
              <option value="Forfaitaire">Régime Forfaitaire</option>
            </select>
          </div>
          <div>
            <label htmlFor="comp-vatreg" className="block text-xs font-medium text-slate-700 mb-1">
              Régime TVA
            </label>
            <select
              id="comp-vatreg"
              value={form.vatRegime}
              onChange={(e) => setForm({ ...form, vatRegime: e.target.value as Company['vatRegime'] })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="Assujetti">Assujetti à la TVA</option>
              <option value="Non assujetti">Non assujetti</option>
              <option value="Exonéré">Exonéré</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-2 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isVatExempt}
              onChange={(e) => setForm({ ...form, isVatExempt: e.target.checked })}
              className="rounded border-slate-300"
            />
            <span>Entreprise bénéficiant d’une exonération TVA légale</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isPublicEnterprise}
              onChange={(e) => setForm({ ...form, isPublicEnterprise: e.target.checked })}
              className="rounded border-slate-300"
            />
            <span>Entreprise publique (impact barème INPP)</span>
          </label>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sites */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Sites & Succursales en RDC</h2>
          <div className="divide-y divide-slate-100 text-xs">
            {data.companySites.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-slate-900">
                    {s.name} {s.isHeadquarters ? '· Siège' : ''}
                  </div>
                  <div className="text-slate-500">
                    {s.province} · {s.city} · {s.address}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddSite} className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Nom du site / agence"
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              className="col-span-2 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <select
              value={siteProvince}
              onChange={(e) => setSiteProvince(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              {DRC_PROVINCES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Ville"
              value={siteCity}
              onChange={(e) => setSiteCity(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <input
              placeholder="Adresse"
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
              className="col-span-2 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <button
              type="submit"
              className="col-span-2 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Ajouter un site</span>
            </button>
          </form>
        </div>

        {/* Taux de change */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Taux de change enregistrés (1 USD en CDF)</h2>
          <div className="divide-y divide-slate-100 text-xs max-h-48 overflow-y-auto">
            {data.exchangeRates.map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-semibold text-slate-900 tabular-nums">
                    1 {r.baseCurrency} = {r.rate} {r.targetCurrency}
                  </div>
                  <div className="text-slate-500">{r.source}</div>
                </div>
                <div className="font-mono tabular-nums text-slate-600">{r.effectiveDate}</div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddRate} className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="fx-rate" className="block text-[11px] text-slate-600 mb-1">
                Cours (CDF pour 1 USD)
              </label>
              <input
                id="fx-rate"
                type="number"
                step="0.01"
                required
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label htmlFor="fx-date" className="block text-[11px] text-slate-600 mb-1">
                Date d’effet
              </label>
              <input
                id="fx-date"
                type="date"
                required
                value={fxDate}
                onChange={(e) => setFxDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <input
              placeholder="Source officielle (ex. BCC)"
              value={fxSource}
              onChange={(e) => setFxSource(e.target.value)}
              className="col-span-2 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <button
              type="submit"
              className="col-span-2 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Enregistrer le taux officiel</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
