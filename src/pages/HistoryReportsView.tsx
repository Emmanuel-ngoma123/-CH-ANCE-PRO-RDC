import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, FileSpreadsheet, FileText, History, Lock, Plus, RotateCcw } from 'lucide-react';
import { apiRequest, type BootstrapData } from '../lib/api';
import { generateReportExcel, generateReportPDF } from '../engine/reports';
import type { ReportType } from '../types/domain';
import { formatMoney } from '../engine/money';

interface HistoryReportsViewProps {
  data: BootstrapData;
  onRefresh: () => Promise<void>;
}

const REPORT_TYPES: Array<{ id: ReportType; label: string }> = [
  { id: 'journalier', label: 'Rapport journalier' },
  { id: 'hebdomadaire', label: 'Rapport hebdomadaire' },
  { id: 'mensuel', label: 'État mensuel des obligations' },
  { id: 'annuel', label: 'Synthèse fiscale annuelle' },
  { id: 'paiements', label: 'État des paiements effectués' },
  { id: 'impayes', label: 'État des impayés et soldes' },
  { id: 'obligations', label: 'Inventaire complet des obligations' },
  { id: 'retards', label: 'État des retards et alertes' },
  { id: 'previsions', label: 'Prévisions fiscales & trésorerie' },
];

export function HistoryReportsView({ data, onRefresh }: HistoryReportsViewProps) {
  const [subTab, setSubTab] = useState<'reports' | 'history' | 'periods'>('reports');
  const [reportType, setReportType] = useState<ReportType>('mensuel');
  const [periodFilter, setPeriodFilter] = useState<string>('ALL');
  const [newYear, setNewYear] = useState('2027');
  const [newMonth, setNewMonth] = useState('1');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const periodMap = useMemo(() => new Map(data.periods.map((p) => [p.id, p])), [data.periods]);

  async function handleExport(format: 'PDF' | 'XLSX') {
    setFeedback(null);
    const title = REPORT_TYPES.find((r) => r.id === reportType)?.label ?? 'Rapport fiscal';
    const filteredOps =
      periodFilter === 'ALL'
        ? data.obligationsPeriods
        : data.obligationsPeriods.filter((op) => op.periodId === periodFilter);
    const filteredPayments =
      periodFilter === 'ALL'
        ? data.payments
        : data.payments.filter((p) => p.periodId === periodFilter);

    const periodLabel =
      periodFilter === 'ALL' ? 'Toutes les périodes' : periodMap.get(periodFilter)?.label ?? periodFilter;

    const dataset = {
      company: data.company,
      reportType,
      title,
      periodLabel,
      generatedAt: new Date().toISOString().slice(0, 10),
      generatedBy: data.user.fullName,
      obligations: data.obligations,
      authorities: data.authorities,
      periods: data.periods,
      obligationPeriods: filteredOps,
      payments: filteredPayments,
    };

    const bytes = format === 'PDF' ? generateReportPDF(dataset) : generateReportExcel(dataset);
    const mime =
      format === 'PDF'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `echeance-pro-rdc-${reportType}-${new Date().toISOString().slice(0, 10)}.${format.toLowerCase()}`;
    a.click();
    URL.revokeObjectURL(url);

    await apiRequest('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        reportType,
        format,
        title,
        periodCode: periodLabel,
      }),
    });
    await onRefresh();
    setFeedback({ type: 'ok', text: `Rapport ${format} généré et journalisé.` });
  }

  async function handleCreatePeriod(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/periods', {
        method: 'POST',
        body: JSON.stringify({
          year: Number(newYear),
          month: newMonth ? Number(newMonth) : null,
          periodType: newMonth ? 'mensuelle' : 'annuelle',
        }),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Nouvelle période ouverte.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur création période.' });
    }
  }

  async function handleClosePeriod(periodId: string) {
    setFeedback(null);
    try {
      await apiRequest(`/api/periods/${periodId}/close`, { method: 'POST' });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Période clôturée et verrouillée (données protégées).' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur de clôture.' });
    }
  }

  async function handleBackupDownload() {
    const res = await fetch('/api/backup/export', {
      headers: {
        // Relies on apiRequest or manual download — let's use apiRequest for JSON snapshot
      },
    });
    void res;
    const snap = await apiRequest<Record<string, unknown>>('/api/backup/export');
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `echeance-pro-rdc-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ type: 'ok', text: 'Sauvegarde JSON complète téléchargée.' });
  }

  async function handleBackupRestore(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      const snapshot = JSON.parse(text);
      await apiRequest('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify({ snapshot }),
      });
      await onRefresh();
      setFeedback({ type: 'ok', text: 'Restauration complète effectuée avec succès.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Restauration échouée.' });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Rapports, Historique & Clôtures</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Exports PDF/Excel, journal d’audit inaltérable, gestion des périodes clôturées et sauvegardes.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {[
            { id: 'reports', label: 'Rapports PDF & Excel' },
            { id: 'history', label: 'Historique & Audit' },
            { id: 'periods', label: 'Périodes & Sauvegardes' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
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

      {subTab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Générer un rapport officiel</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type de rapport</label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value as ReportType)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                {REPORT_TYPES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Périmètre / Période</label>
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="ALL">Toutes les périodes</option>
                {data.periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => handleExport('PDF')}
                className="py-2.5 px-4 bg-[#0B192C] hover:bg-slate-800 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileText className="h-4 w-4" />
                <span>Exporter PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('XLSX')}
                className="py-2.5 px-4 bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Exporter Excel</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Rapports générés récemment</h2>
            {data.reports.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">Aucun rapport généré pour le moment.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {data.reports.map((rep) => (
                  <div key={rep.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-slate-900">{rep.title}</div>
                      <div className="text-slate-500">
                        {rep.format} · Période : {rep.periodCode}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums text-slate-500">
                      {rep.createdAt.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center gap-2 mb-4">
              <History className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-semibold text-slate-900">Historique consolidé des calculs fiscaux</h2>
            </div>
            {data.taxCalculations.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun calcul validé enregistré.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Calculateur</th>
                      <th className="py-2 pr-3 text-right">Base imposable</th>
                      <th className="py-2 text-right">Net dû</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.taxCalculations.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 pr-3 font-mono tabular-nums">{c.createdAt.slice(0, 10)}</td>
                        <td className="py-2 pr-3 font-medium">{c.calculatorType}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">
                          {formatMoney(c.taxableBase, c.currency)}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums font-semibold">
                          {formatMoney(c.netAmountDue, c.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Journal d’audit et traçabilité complète</h2>
            <div className="divide-y divide-slate-100 text-xs max-h-96 overflow-y-auto">
              {data.auditLogs.map((log) => (
                <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] text-[#1D4ED8] mr-2">{log.action}</span>
                    <span className="text-slate-800">{log.summary}</span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    {log.userName} · {log.createdAt.slice(0, 19).replace('T', ' ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'periods' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Périodes fiscales & Clôture</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {data.periods.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-900">{p.label}</div>
                    <div className="font-mono text-slate-500">
                      {p.startDate} → {p.endDate}
                    </div>
                  </div>
                  {p.status === 'cloturee' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                      <Lock className="h-3.5 w-3.5" />
                      Clôturée
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleClosePeriod(p.id)}
                      className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded cursor-pointer"
                    >
                      Clôturer la période
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleCreatePeriod} className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
              <input
                type="number"
                min={2020}
                max={2050}
                value={newYear}
                onChange={(e) => setNewYear(e.target.value)}
                className="w-24 px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
              <select
                value={newMonth}
                onChange={(e) => setNewMonth(e.target.value)}
                className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="">Exercice annuel complet</option>
                {[...Array(12)].map((_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    Mois {String(i + 1).padStart(2, '0')}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-3 py-1.5 bg-[#1D4ED8] text-white text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Ouvrir</span>
              </button>
            </form>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Sauvegarde et Restauration</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Exportez l’intégralité de la base fiscale (obligations, calculs, déclarations, paiements, paramètres versionnés et journaux) ou restaurez une sauvegarde certifiée.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleBackupDownload}
                className="px-4 py-2 bg-[#0B192C] hover:bg-slate-800 text-white text-xs font-medium rounded-md inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>Télécharger une sauvegarde</span>
              </button>

              {data.user.role === 'admin' && (
                <label className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-md inline-flex items-center gap-2 cursor-pointer">
                  <RotateCcw className="h-4 w-4" />
                  <span>Restaurer depuis fichier JSON</span>
                  <input type="file" accept=".json" onChange={handleBackupRestore} className="sr-only" />
                </label>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
