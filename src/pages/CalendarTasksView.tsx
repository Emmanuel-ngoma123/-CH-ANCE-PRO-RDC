import { useMemo, useState, type FormEvent } from 'react';
import { BellRing, Calendar, CheckSquare, Plus, RefreshCw } from 'lucide-react';
import { apiRequest, type BootstrapData } from '../lib/api';
import { evaluateReminderStage } from '../engine/deadlines';
import { ObligationStatusLabel, ReminderStageText, TaskStatusText } from '../components/StatusText';
import type { TaskFrequency, TaskPriority, TaskStatus } from '../types/domain';

interface CalendarTasksViewProps {
  data: BootstrapData;
  selectedPeriodId: string;
  onRefresh: () => Promise<void>;
  initialSection?: 'calendar' | 'tasks';
}

export function CalendarTasksView({
  data,
  selectedPeriodId,
  onRefresh,
  initialSection = 'calendar',
}: CalendarTasksViewProps) {
  const [section, setSection] = useState<'calendar' | 'tasks'>(initialSection);
  const [calendarView, setCalendarView] = useState<'mensuel' | 'annuel'>('mensuel');
  const [taskFreqFilter, setTaskFreqFilter] = useState<string>('ALL');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [frequency, setFrequency] = useState<TaskFrequency>('journaliere');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [priority, setPriority] = useState<TaskPriority>('normale');
  const [observations, setObservations] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const obMap = useMemo(() => new Map(data.obligations.map((o) => [o.id, o])), [data.obligations]);
  const authMap = useMemo(() => new Map(data.authorities.map((a) => [a.id, a])), [data.authorities]);
  const periodMap = useMemo(() => new Map(data.periods.map((p) => [p.id, p])), [data.periods]);

  const today = new Date().toISOString().slice(0, 10);

  const calendarItems = useMemo(() => {
    const list =
      calendarView === 'mensuel'
        ? data.obligationsPeriods.filter((op) => op.periodId === selectedPeriodId)
        : data.obligationsPeriods;
    return [...list].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [data.obligationsPeriods, calendarView, selectedPeriodId]);

  const filteredTasks = useMemo(() => {
    return data.tasks.filter((t) => (taskFreqFilter === 'ALL' ? true : t.frequency === taskFreqFilter));
  }, [data.tasks, taskFreqFilter]);

  async function handleEvaluateReminders() {
    const res = await apiRequest<{ added: number }>('/api/notifications/evaluate', { method: 'POST' });
    await onRefresh();
    setFeedback(`${res.added} nouveau(x) rappel(s) J-10 / J-5 / J-1 / Jour J / Retard généré(s).`);
  }

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    await apiRequest('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        title,
        description,
        frequency,
        dueDate,
        priority,
        observations,
        periodId: selectedPeriodId,
      }),
    });
    setTitle('');
    setDescription('');
    setObservations('');
    await onRefresh();
    setFeedback('Tâche ajoutée.');
  }

  async function handleGenerateRecurring() {
    const res = await apiRequest<{ createdCount: number }>('/api/tasks/generate-recurring', {
      method: 'POST',
      body: JSON.stringify({ periodId: selectedPeriodId }),
    });
    await onRefresh();
    setFeedback(`${res.createdCount} tâche(s) récurrente(s) générée(s) depuis les modèles mensuels/hebdomadaires.`);
  }

  async function handleTaskUpdate(id: string, status: TaskStatus, obs?: string) {
    await apiRequest(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, observations: obs }),
    });
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Calendrier Fiscal & Gestionnaire de Tâches</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Suivi des échéances réglementaires (J-10, J-5, J-1, Jour J, Retard) et activités récurrentes.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          <button
            type="button"
            onClick={() => setSection('calendar')}
            className={`px-3 py-1.5 text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer ${
              section === 'calendar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Calendrier fiscal</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('tasks')}
            className={`px-3 py-1.5 text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer ${
              section === 'tasks' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <CheckSquare className="h-3.5 w-3.5" />
            <span>Tâches ({data.tasks.length})</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-[#15803D]">
          {feedback}
        </div>
      )}

      {section === 'calendar' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-md">
              <button
                type="button"
                onClick={() => setCalendarView('mensuel')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  calendarView === 'mensuel' ? 'bg-[#0B192C] text-white' : 'text-slate-600'
                }`}
              >
                Vue mensuelle ({periodMap.get(selectedPeriodId)?.label})
              </button>
              <button
                type="button"
                onClick={() => setCalendarView('annuel')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  calendarView === 'annuel' ? 'bg-[#0B192C] text-white' : 'text-slate-600'
                }`}
              >
                Calendrier annuel complet
              </button>
            </div>

            <button
              type="button"
              onClick={handleEvaluateReminders}
              className="px-3 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>Actualiser les rappels (J-10 / J-5 / J-1 / Retard)</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="py-2.5 px-4">Date limite</th>
                    <th className="py-2.5 px-3">Rappel</th>
                    <th className="py-2.5 px-3">Obligation</th>
                    <th className="py-2.5 px-3">Administration</th>
                    <th className="py-2.5 px-3">Période</th>
                    <th className="py-2.5 px-4">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calendarItems.map((op) => {
                    const ob = obMap.get(op.obligationId);
                    const auth = ob ? authMap.get(ob.authorityId) : undefined;
                    const rem = evaluateReminderStage(op.dueDate, op.status, today);
                    return (
                      <tr key={op.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-900">
                          {op.dueDate}
                        </td>
                        <td className="py-2.5 px-3">
                          <ReminderStageText stage={rem.stage} />
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          {ob?.code} — {ob?.name}
                        </td>
                        <td className="py-2.5 px-3">{auth?.shortName}</td>
                        <td className="py-2.5 px-3">{periodMap.get(op.periodId)?.label}</td>
                        <td className="py-2.5 px-4">
                          <ObligationStatusLabel status={op.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {section === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleCreateTask} className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Nouvelle tâche fiscale</h2>
            <input
              required
              placeholder="Intitulé de la tâche..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <textarea
              rows={2}
              placeholder="Description..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as TaskFrequency)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="journaliere">Journalière</option>
                <option value="hebdomadaire">Hebdomadaire</option>
                <option value="mensuelle">Mensuelle</option>
                <option value="annuelle">Annuelle</option>
                <option value="ponctuelle">Ponctuelle</option>
              </select>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-md"
              />
            </div>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="haute">Priorité haute</option>
              <option value="normale">Priorité normale</option>
              <option value="basse">Priorité basse</option>
            </select>
            <input
              placeholder="Observations initiales..."
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            />
            <button
              type="submit"
              className="w-full py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Ajouter la tâche</span>
            </button>
            <button
              type="button"
              onClick={handleGenerateRecurring}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Générer les tâches récurrentes du mois</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Plan d’activités</h2>
              <select
                aria-label="Filtrer par fréquence"
                value={taskFreqFilter}
                onChange={(e) => setTaskFreqFilter(e.target.value)}
                className="px-3 py-1 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="ALL">Toutes fréquences</option>
                <option value="journaliere">Journalières</option>
                <option value="hebdomadaire">Hebdomadaires</option>
                <option value="mensuelle">Mensuelles</option>
                <option value="annuelle">Annuelles</option>
                <option value="ponctuelle">Ponctuelles</option>
              </select>
            </div>

            {filteredTasks.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Aucune tâche créée. Utilisez le formulaire ou « Générer les tâches récurrentes du mois ».
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredTasks.map((t) => (
                  <div key={t.id} className="py-3 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-slate-900">{t.title}</div>
                        <div className="text-xs text-slate-500">
                          <span className="capitalize">{t.frequency}</span> · Échéance{' '}
                          <span className="font-mono tabular-nums">{t.dueDate}</span> · Priorité {t.priority}
                        </div>
                      </div>
                      <TaskStatusText status={t.status} />
                    </div>
                    {t.description && <p className="text-xs text-slate-600">{t.description}</p>}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        aria-label={`Statut de ${t.title}`}
                        value={t.status}
                        onChange={(e) => handleTaskUpdate(t.id, e.target.value as TaskStatus, t.observations)}
                        className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                      >
                        <option value="a_faire">À faire</option>
                        <option value="en_cours">En cours</option>
                        <option value="terminee">Terminée</option>
                        <option value="annulee">Annulée</option>
                      </select>
                      <input
                        placeholder="Ajouter une observation..."
                        defaultValue={t.observations}
                        onBlur={(e) => {
                          if (e.target.value !== t.observations) {
                            void handleTaskUpdate(t.id, t.status, e.target.value);
                          }
                        }}
                        className="flex-1 min-w-[180px] px-2.5 py-1 text-xs border border-slate-200 rounded"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
