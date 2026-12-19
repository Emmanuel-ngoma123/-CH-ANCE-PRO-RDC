import { useMemo, useState, type FormEvent } from 'react';
import { Archive, Camera, Download, Eye, FileText, Upload, X } from 'lucide-react';
import { apiRequest, uploadDocumentFile, type BootstrapData } from '../lib/api';
import type { DocumentRecord, DocumentType } from '../types/domain';

interface DocumentsViewProps {
  data: BootstrapData;
  onRefresh: () => Promise<void>;
}

const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  recepisse: 'Récépissé',
  preuve_paiement: 'Preuve de paiement',
  declaration_pdf: 'Déclaration PDF',
  etat_paie: 'État de paie / CNSS',
  facturier: 'Facturier TVA',
  autre: 'Autre justificatif',
};

export function DocumentsView({ data, onRefresh }: DocumentsViewProps) {
  const [filterType, setFilterType] = useState<string>('ALL');
  const [filterAuthority, setFilterAuthority] = useState<string>('ALL');
  const [filterPeriod, setFilterPeriod] = useState<string>('ALL');
  const [showArchived, setShowArchived] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<DocumentType>('recepisse');
  const [obligationId, setObligationId] = useState<string>(data.obligations[0]?.id ?? '');
  const [periodId, setPeriodId] = useState<string>(data.periods[0]?.id ?? '');
  const [docDate, setDocDate] = useState(new Date().toISOString().slice(0, 10));
  const [uploading, setUploading] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{ doc: DocumentRecord; url: string } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const obMap = useMemo(() => new Map(data.obligations.map((o) => [o.id, o])), [data.obligations]);
  const authMap = useMemo(() => new Map(data.authorities.map((a) => [a.id, a])), [data.authorities]);
  const periodMap = useMemo(() => new Map(data.periods.map((p) => [p.id, p])), [data.periods]);

  const filteredDocs = useMemo(() => {
    return data.documents.filter((d) => {
      if (!showArchived && d.isArchived) return false;
      if (filterType !== 'ALL' && d.documentType !== filterType) return false;
      if (filterAuthority !== 'ALL' && d.authorityId !== filterAuthority) return false;
      if (filterPeriod !== 'ALL' && d.periodId !== filterPeriod) return false;
      return true;
    });
  }, [data.documents, filterType, filterAuthority, filterPeriod, showArchived]);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setFeedback({ type: 'err', text: 'Veuillez sélectionner un fichier ou prendre une photo.' });
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      const ob = obMap.get(obligationId);
      const fd = new FormData();
      fd.append('file', file);
      fd.append('documentType', docType);
      if (obligationId) fd.append('obligationId', obligationId);
      if (ob?.authorityId) fd.append('authorityId', ob.authorityId);
      if (periodId) fd.append('periodId', periodId);
      fd.append('documentDate', docDate);

      await uploadDocumentFile(fd);
      setFile(null);
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: 'Pièce classée dans le coffre documentaire privé (empreinte SHA-256 vérifiée).',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur d’importation.' });
    } finally {
      setUploading(false);
    }
  }

  async function handleOpenSignedPreview(doc: DocumentRecord, download = false) {
    setFeedback(null);
    try {
      const res = await apiRequest<{ url: string }>(`/api/documents/${doc.id}/signed-url`);
      if (download) {
        const a = document.createElement('a');
        a.href = `${res.url}&download=1`;
        a.download = doc.originalName;
        a.click();
      } else {
        setPreviewDoc({ doc, url: res.url });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Accès document impossible.' });
    }
  }

  async function handleToggleArchive(doc: DocumentRecord) {
    await apiRequest(`/api/documents/${doc.id}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({ isArchived: !doc.isArchived }),
    });
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Bibliothèque Documentaire Sécurisée</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Stockage privé hors accès public avec URLs temporaires signées. Formats : PDF, Excel, Word, CSV et images.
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

      {/* Formulaire d'importation */}
      <form onSubmit={handleUpload} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Type de pièce</label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as DocumentType)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Obligation</label>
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
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Période</label>
            <select
              value={periodId}
              onChange={(e) => setPeriodId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              {data.periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Date du document</label>
            <input
              type="date"
              value={docDate}
              onChange={(e) => setDocDate(e.target.value)}
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
            <Upload className="h-4 w-4 text-[#1D4ED8]" />
            <span>{file ? file.name : 'Choisir fichier (PDF, Word, Excel, Image)'}</span>
            <input
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,image/*"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>

          <label className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer md:hidden">
            <Camera className="h-4 w-4 text-[#1D4ED8]" />
            <span>Photo appareil</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>

          <button
            type="submit"
            disabled={uploading}
            className="px-5 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md cursor-pointer"
          >
            {uploading ? 'Importation...' : 'Importer et classer'}
          </button>
        </div>
      </form>

      {/* Filtres */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-3 text-xs">
        <select
          aria-label="Filtrer par type"
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-3 py-1.5 border border-slate-200 rounded-md bg-white"
        >
          <option value="ALL">Tous les types</option>
          {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrer par administration"
          value={filterAuthority}
          onChange={(e) => setFilterAuthority(e.target.value)}
          className="px-3 py-1.5 border border-slate-200 rounded-md bg-white"
        >
          <option value="ALL">Toutes administrations</option>
          {data.authorities.map((a) => (
            <option key={a.id} value={a.id}>
              {a.shortName}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrer par période"
          value={filterPeriod}
          onChange={(e) => setFilterPeriod(e.target.value)}
          className="px-3 py-1.5 border border-slate-200 rounded-md bg-white"
        >
          <option value="ALL">Toutes périodes</option>
          {data.periods.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <label className="inline-flex items-center gap-2 ml-auto cursor-pointer text-slate-600">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          <span>Afficher les archives</span>
        </label>
      </div>

      {/* Liste documents */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredDocs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Aucun document classé correspondant aux filtres sélectionnés.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-4">Document</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Obligation · Admin.</th>
                  <th className="py-2.5 px-3">Période</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDocs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2 font-medium text-slate-900">
                        <FileText className="h-4 w-4 text-[#1D4ED8] shrink-0" />
                        <span className="truncate max-w-[240px]">{doc.originalName}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {(doc.sizeBytes / 1024).toFixed(1)} Ko · SHA256: {doc.sha256.slice(0, 12)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">{DOC_TYPE_LABELS[doc.documentType]}</td>
                    <td className="py-2.5 px-3">
                      {doc.obligationId ? obMap.get(doc.obligationId)?.code : '—'} ·{' '}
                      {doc.authorityId ? authMap.get(doc.authorityId)?.shortName : '—'}
                    </td>
                    <td className="py-2.5 px-3">{doc.periodId ? periodMap.get(doc.periodId)?.label : '—'}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">{doc.documentDate}</td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenSignedPreview(doc, false)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Aperçu</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenSignedPreview(doc, true)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Télécharger</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleArchive(doc)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          <span>{doc.isArchived ? 'Restaurer' : 'Archiver'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal prévisualisation sécurisée */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">{previewDoc.doc.originalName}</div>
                <div className="text-[11px] text-slate-500">URL temporaire signée valide 5 minutes</div>
              </div>
              <button
                type="button"
                aria-label="Fermer l’aperçu"
                onClick={() => setPreviewDoc(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 bg-slate-100 p-4 overflow-auto flex items-center justify-center min-h-[420px]">
              {previewDoc.doc.mimeType.startsWith('image/') ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.doc.originalName}
                  className="max-w-full max-h-[70vh] object-contain rounded"
                />
              ) : previewDoc.doc.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.doc.originalName}
                  className="w-full h-[70vh] border-0 bg-white rounded"
                />
              ) : (
                <div className="text-center space-y-3">
                  <p className="text-xs text-slate-600">
                    Ce format ({previewDoc.doc.mimeType}) s’ouvre via téléchargement sécurisé.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleOpenSignedPreview(previewDoc.doc, true)}
                    className="px-4 py-2 bg-[#1D4ED8] text-white text-xs font-medium rounded-md cursor-pointer"
                  >
                    Télécharger le fichier
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
