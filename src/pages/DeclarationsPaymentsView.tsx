import { useMemo, useState, type FormEvent } from 'react';
import { CreditCard, FileCheck, Plus, Upload } from 'lucide-react';
import { apiRequest, uploadDocumentFile, type BootstrapData } from '../lib/api';
import type { CurrencyCode, DeclarationStatus, DeclarationType, PaymentMode } from '../types/domain';
import { formatMoney, sumSeparatedByCurrency } from '../engine/money';
import { ObligationStatusLabel, SeparatedCurrencyTotals } from '../components/StatusText';

interface DeclarationsPaymentsViewProps {
  data: BootstrapData;
  selectedPeriodId: string;
  onRefresh: () => Promise<void>;
}

export function DeclarationsPaymentsView({
  data,
  selectedPeriodId,
  onRefresh,
}: DeclarationsPaymentsViewProps) {
  const [subTab, setSubTab] = useState<'echeances' | 'declarations' | 'paiements'>('echeances');
  const [filterPeriod, setFilterPeriod] = useState<string>(selectedPeriodId);

  // Modal Déclaration
  const [declOpId, setDeclOpId] = useState<string | null>(null);
  const [declType, setDeclType] = useState<DeclarationType>('initiale');
  const [declParentId, setDeclParentId] = useState<string>('');
  const [declBase, setDeclBase] = useState('');
  const [declAmount, setDeclAmount] = useState('');
  const [declDate, setDeclDate] = useState(new Date().toISOString().slice(0, 10));
  const [declRef, setDeclRef] = useState('');
  const [declStatus, setDeclStatus] = useState<DeclarationStatus>('deposee');
  const [declReceiptFile, setDeclReceiptFile] = useState<File | null>(null);
  const [declNotes, setDeclNotes] = useState('');

  // Modal Paiement
  const [payOpId, setPayOpId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payCurrency, setPayCurrency] = useState<CurrencyCode>('USD');
  const [payBank, setPayBank] = useState('Rawbank');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payMode, setPayMode] = useState<PaymentMode>('virement');
  const [payRateId, setPayRateId] = useState<string>(data.exchangeRates[0]?.id ?? '');
  const [payProofFile, setPayProofFile] = useState<File | null>(null);
  const [payNotes, setPayNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const obMap = useMemo(() => new Map(data.obligations.map((o) => [o.id, o])), [data.obligations]);
  const authMap = useMemo(() => new Map(data.authorities.map((a) => [a.id, a])), [data.authorities]);
  const periodMap = useMemo(() => new Map(data.periods.map((p) => [p.id, p])), [data.periods]);

  const ops = useMemo(
    () =>
      data.obligationsPeriods.filter((op) =>
        filterPeriod === 'ALL' ? true : op.periodId === filterPeriod,
      ),
    [data.obligationsPeriods, filterPeriod],
  );

  const totalsDue = sumSeparatedByCurrency(
    ops.map((o) => ({
      amount: Number(o.declaredAmount) > 0 ? o.declaredAmount : o.calculatedAmount,
      currency: o.currency,
    })),
  );
  const totalsPaid = sumSeparatedByCurrency(ops.map((o) => ({ amount: o.paidAmount, currency: o.currency })));
  const totalsBalance = sumSeparatedByCurrency(ops.map((o) => ({ amount: o.remainingBalance, currency: o.currency })));

  function openDeclarationModal(opId: string) {
    const op = data.obligationsPeriods.find((o) => o.id === opId);
    if (!op) return;
    setDeclOpId(opId);
    setDeclAmount(op.calculatedAmount !== '0.00' ? op.calculatedAmount : '');
    const latestCalc = data.taxCalculations.find((c) => c.obligationPeriodId === opId);
    setDeclBase(latestCalc?.taxableBase ?? '0.00');
    const existingDecl = data.declarations.find((d) => d.obligationPeriodId === opId);
    setDeclType(existingDecl ? 'rectificative' : 'initiale');
    setDeclParentId(existingDecl?.id ?? '');
    setDeclRef('');
    setDeclReceiptFile(null);
    setFeedback(null);
  }

  function openPaymentModal(opId: string) {
    const op = data.obligationsPeriods.find((o) => o.id === opId);
    if (!op) return;
    setPayOpId(opId);
    setPayCurrency(op.currency);
    setPayAmount(op.remainingBalance !== '0.00' ? op.remainingBalance : op.declaredAmount);
    setPayRef('');
    setPayProofFile(null);
    setFeedback(null);
  }

  async function handleSubmitDeclaration(e: FormEvent) {
    e.preventDefault();
    if (!declOpId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const op = data.obligationsPeriods.find((o) => o.id === declOpId)!;
      const ob = obMap.get(op.obligationId)!;
      let receiptDocumentId: string | undefined;

      if (declReceiptFile) {
        const fd = new FormData();
        fd.append('file', declReceiptFile);
        fd.append('documentType', 'recepisse');
        fd.append('obligationId', op.obligationId);
        fd.append('obligationPeriodId', op.id);
        fd.append('authorityId', ob.authorityId);
        fd.append('periodId', op.periodId);
        fd.append('documentDate', declDate);
        const uploaded = await uploadDocumentFile(fd);
        receiptDocumentId = uploaded.document.id;
      }

      await apiRequest('/api/declarations', {
        method: 'POST',
        body: JSON.stringify({
          obligationPeriodId: declOpId,
          declarationType: declType,
          parentDeclarationId: declType === 'rectificative' ? declParentId || undefined : undefined,
          declaredBase: declBase,
          declaredAmount: declAmount,
          declarationDate: declDate,
          referenceNumber: declRef,
          status: declStatus,
          receiptDocumentId,
          notes: declNotes,
        }),
      });
      setDeclOpId(null);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Déclaration enregistrée avec succès.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur lors de la déclaration.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitPayment(e: FormEvent) {
    e.preventDefault();
    if (!payOpId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const op = data.obligationsPeriods.find((o) => o.id === payOpId)!;
      const ob = obMap.get(op.obligationId)!;
      let proofDocumentId: string | undefined;

      if (payProofFile) {
        const fd = new FormData();
        fd.append('file', payProofFile);
        fd.append('documentType', 'preuve_paiement');
        fd.append('obligationId', op.obligationId);
        fd.append('obligationPeriodId', op.id);
        fd.append('authorityId', ob.authorityId);
        fd.append('periodId', op.periodId);
        fd.append('documentDate', payDate);
        const uploaded = await uploadDocumentFile(fd);
        proofDocumentId = uploaded.document.id;
      }

      await apiRequest('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          obligationPeriodId: payOpId,
          paymentDate: payDate,
          bankName: payBank,
          referenceNumber: payRef,
          amount: payAmount,
          currency: payCurrency,
          exchangeRateId: payRateId || undefined,
          paymentMode: payMode,
          proofDocumentId,
          notes: payNotes,
        }),
      });
      setPayOpId(null);
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Paiement enregistré et solde recalculé automatiquement.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur de paiement.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Déclarations & Paiements</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Suivi des déclarations initiales/rectificatives, paiements intégraux ou partiels, et calcul automatique des soldes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filtrer par période"
            value={filterPeriod}
            onChange={(e) => setFilterPeriod(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="ALL">Toutes les périodes</option>
            {data.periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            {[
              { id: 'echeances', label: 'Échéances' },
              { id: 'declarations', label: 'Déclarations' },
              { id: 'paiements', label: 'Paiements' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as typeof subTab)}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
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

      {/* Totaux séparés CDF / USD */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500 mb-1">Montants déclarés / dus</div>
          <SeparatedCurrencyTotals cdf={totalsDue.CDF} usd={totalsDue.USD} />
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-[#15803D] mb-1">Total payé</div>
          <SeparatedCurrencyTotals cdf={totalsPaid.CDF} usd={totalsPaid.USD} />
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-[#D97706] mb-1">Solde restant</div>
          <SeparatedCurrencyTotals cdf={totalsBalance.CDF} usd={totalsBalance.USD} />
        </div>
      </div>

      {subTab === 'echeances' && (
        <>
          {/* Cartes synthétiques sur mobile */}
          <div className="md:hidden space-y-3">
            {ops.map((op) => {
              const ob = obMap.get(op.obligationId);
              const auth = ob ? authMap.get(ob.authorityId) : undefined;
              const per = periodMap.get(op.periodId);
              return (
                <div key={op.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {ob?.code} — {per?.label}
                      </div>
                      <div className="text-xs text-slate-500">
                        {auth?.shortName} · Échéance <span className="font-mono tabular-nums">{op.dueDate}</span>
                      </div>
                    </div>
                    <ObligationStatusLabel status={op.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100">
                    <div>
                      <div className="text-slate-500">Calculé / Déclaré</div>
                      <div className="font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatMoney(
                          Number(op.declaredAmount) > 0 ? op.declaredAmount : op.calculatedAmount,
                          op.currency,
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-500">Solde restant</div>
                      <div className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatMoney(op.remainingBalance, op.currency)}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openDeclarationModal(op.id)}
                      className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileCheck className="h-3.5 w-3.5" />
                      <span>Déclarer</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openPaymentModal(op.id)}
                      className="py-2 px-3 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>Payer</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tableau professionnel Desktop */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-4">Obligation · Période</th>
                    <th className="py-2.5 px-3">Échéance</th>
                    <th className="py-2.5 px-3 text-right">Calculé</th>
                    <th className="py-2.5 px-3 text-right">Déclaré</th>
                    <th className="py-2.5 px-3 text-right">Payé</th>
                    <th className="py-2.5 px-3 text-right">Solde</th>
                    <th className="py-2.5 px-3">Statut</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ops.map((op) => {
                    const ob = obMap.get(op.obligationId);
                    const auth = ob ? authMap.get(ob.authorityId) : undefined;
                    const per = periodMap.get(op.periodId);
                    return (
                      <tr key={op.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{ob?.code} — {per?.label}</div>
                          <div className="text-slate-500">{auth?.shortName} · {ob?.name}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">{op.dueDate}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatMoney(op.calculatedAmount, op.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatMoney(op.declaredAmount, op.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#15803D] whitespace-nowrap">
                          {formatMoney(op.paidAmount, op.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                          {formatMoney(op.remainingBalance, op.currency)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <ObligationStatusLabel status={op.status} />
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openDeclarationModal(op.id)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded text-[11px] font-medium cursor-pointer inline-flex items-center gap-1"
                            >
                              <FileCheck className="h-3 w-3" />
                              <span>Déclarer</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openPaymentModal(op.id)}
                              className="px-2.5 py-1 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded text-[11px] font-medium cursor-pointer inline-flex items-center gap-1"
                            >
                              <CreditCard className="h-3 w-3" />
                              <span>Payer</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {subTab === 'declarations' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {data.declarations.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Aucune déclaration enregistrée pour le moment.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-4">Référence</th>
                    <th className="py-2.5 px-3">Obligation · Période</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Date dépôt</th>
                    <th className="py-2.5 px-3 text-right">Base déclarée</th>
                    <th className="py-2.5 px-3 text-right">Montant déclaré</th>
                    <th className="py-2.5 px-4">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.declarations.map((dItem) => (
                    <tr key={dItem.id}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{dItem.referenceNumber}</td>
                      <td className="py-2.5 px-3">
                        {obMap.get(dItem.obligationId)?.code} · {periodMap.get(dItem.periodId)?.label}
                      </td>
                      <td className="py-2.5 px-3 capitalize">{dItem.declarationType}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">{dItem.declarationDate}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatMoney(dItem.declaredBase, dItem.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {formatMoney(dItem.declaredAmount, dItem.currency)}
                      </td>
                      <td className="py-2.5 px-4 capitalize text-[#1D4ED8] font-medium">{dItem.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'paiements' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {data.payments.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Aucun paiement enregistré. Note : importer un document ne marque jamais une obligation comme payée.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-3">Obligation · Période</th>
                    <th className="py-2.5 px-3">Banque & Référence</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 px-3 text-right">Montant payé</th>
                    <th className="py-2.5 px-4 text-right">Imputé (devise échéance)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.payments.map((p) => {
                    const op = data.obligationsPeriods.find((o) => o.id === p.obligationPeriodId);
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums">{p.paymentDate}</td>
                        <td className="py-2.5 px-3">
                          {obMap.get(p.obligationId)?.code} · {periodMap.get(p.periodId)?.label}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-medium text-slate-900">{p.bankName}</span> ·{' '}
                          <span className="font-mono text-slate-600">{p.referenceNumber}</span>
                        </td>
                        <td className="py-2.5 px-3 capitalize">{p.paymentMode.replace('_', ' ')}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#15803D]">
                          {formatMoney(p.amount, p.currency)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(p.convertedAmountPrimary, op?.currency ?? p.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Déclaration */}
      {declOpId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitDeclaration} className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Enregistrer une déclaration</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                <select
                  value={declType}
                  onChange={(e) => setDeclType(e.target.value as DeclarationType)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="initiale">Initiale</option>
                  <option value="rectificative">Rectificative</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                <select
                  value={declStatus}
                  onChange={(e) => setDeclStatus(e.target.value as DeclarationStatus)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="deposee">Déposée</option>
                  <option value="validee">Validée</option>
                  <option value="brouillon">Brouillon</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Base déclarée</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={declBase}
                  onChange={(e) => setDeclBase(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Montant déclaré</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={declAmount}
                  onChange={(e) => setDeclAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date de dépôt</label>
                <input
                  type="date"
                  required
                  value={declDate}
                  onChange={(e) => setDeclDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Référence officielle</label>
                <input
                  required
                  placeholder="Ex. DGI-2026-8841"
                  value={declRef}
                  onChange={(e) => setDeclRef(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Récépissé de dépôt (PDF, Image)
              </label>
              <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-md text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
                <Upload className="h-4 w-4 text-slate-400" />
                <span>{declReceiptFile ? declReceiptFile.name : 'Joindre le récépissé...'}</span>
                <input
                  type="file"
                  accept=".pdf,image/*"
                  onChange={(e) => setDeclReceiptFile(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>
            </div>
            <textarea
              rows={2}
              placeholder="Observations..."
              value={declNotes}
              onChange={(e) => setDeclNotes(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeclOpId(null)}
                className="px-4 py-2 text-xs bg-slate-100 text-slate-700 rounded-md cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs bg-[#1D4ED8] text-white font-medium rounded-md cursor-pointer inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{saving ? 'Enregistrement...' : 'Enregistrer'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Paiement */}
      {payOpId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitPayment} className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6 space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Enregistrer un paiement (intégral ou partiel)</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Montant payé</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Devise du paiement</label>
                <select
                  value={payCurrency}
                  onChange={(e) => setPayCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="USD">USD ($)</option>
                  <option value="CDF">CDF (FC)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Banque / Canal</label>
                <input
                  required
                  value={payBank}
                  onChange={(e) => setPayBank(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Référence virement / quittance</label>
                <input
                  required
                  placeholder="Ex. VIR-2026-0091"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date de paiement</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mode</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="virement">Virement bancaire</option>
                  <option value="cheque">Chèque certifié</option>
                  <option value="especes">Versement espèces</option>
                  <option value="mobile_money">Mobile Money</option>
                </select>
              </div>
            </div>
            {data.exchangeRates.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Taux de change (si conversion)</label>
                <select
                  value={payRateId}
                  onChange={(e) => setPayRateId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                >
                  {data.exchangeRates.map((r) => (
                    <option key={r.id} value={r.id}>
                      1 {r.baseCurrency} = {r.rate} {r.targetCurrency} ({r.effectiveDate})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Preuve de paiement (PDF, Photo bordereau)
              </label>
              <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-md text-xs text-slate-600 cursor-pointer hover:bg-slate-50">
                <Upload className="h-4 w-4 text-slate-400" />
                <span>{payProofFile ? payProofFile.name : 'Joindre la preuve ou capturer...'}</span>
                <input
                  type="file"
                  accept=".pdf,image/*"
                  capture="environment"
                  onChange={(e) => setPayProofFile(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>
            </div>
            <textarea
              rows={2}
              placeholder="Notes paiement..."
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayOpId(null)}
                className="px-4 py-2 text-xs bg-slate-100 text-slate-700 rounded-md cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs bg-[#15803D] text-white font-medium rounded-md cursor-pointer"
              >
                {saving ? 'Validation...' : 'Valider le paiement'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
