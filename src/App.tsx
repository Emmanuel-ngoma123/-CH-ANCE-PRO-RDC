import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  Calculator,
  CalendarClock,
  FileCheck2,
  FolderArchive,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import { apiRequest, getAuthToken, setAuthToken, type BootstrapData } from './lib/api';
import { AuthView } from './pages/AuthView';
import { DashboardView } from './pages/DashboardView';
import { CompanyView } from './pages/CompanyView';
import { ObligationsView } from './pages/ObligationsView';
import { CalculatorsView } from './pages/CalculatorsView';
import { DeclarationsPaymentsView } from './pages/DeclarationsPaymentsView';
import { DocumentsView } from './pages/DocumentsView';
import { CalendarTasksView } from './pages/CalendarTasksView';
import { HistoryReportsView } from './pages/HistoryReportsView';
import { TaxRulesSettingsView } from './pages/TaxRulesSettingsView';
import { getRoleLabel } from './engine/auth';
import type { User } from './types/domain';

type NavTabId =
  | 'dashboard'
  | 'company'
  | 'obligations'
  | 'calculators'
  | 'declarations'
  | 'documents'
  | 'calendar'
  | 'tasks'
  | 'history'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavTabId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'company', label: 'Entreprise', icon: Building2 },
  { id: 'obligations', label: 'Obligations', icon: ListChecks },
  { id: 'calculators', label: 'Calculateurs', icon: Calculator },
  { id: 'declarations', label: 'Déclarations & Paiements', icon: FileCheck2 },
  { id: 'documents', label: 'Documents', icon: FolderArchive },
  { id: 'calendar', label: 'Calendrier', icon: CalendarClock },
  { id: 'tasks', label: 'Tâches', icon: ListChecks },
  { id: 'history', label: 'Historique & Rapports', icon: History },
  { id: 'settings', label: 'Paramètres & Règles', icon: Settings },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<{
    checked: boolean;
    needsInitialSetup: boolean;
  }>({ checked: false, needsInitialSetup: false });
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTabId>('dashboard');
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('per-2026-12');
  const [calcObligationId, setCalcObligationId] = useState<string | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const checkStatus = useCallback(async () => {
    try {
      const res = await apiRequest<{ needsInitialSetup: boolean }>('/api/auth/status');
      setAuthStatus({ checked: true, needsInitialSetup: res.needsInitialSetup });
    } catch {
      setAuthStatus({ checked: true, needsInitialSetup: false });
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    if (!getAuthToken()) return;
    setLoadingData(true);
    setLoadError(null);
    try {
      const boot = await apiRequest<BootstrapData>('/api/bootstrap');
      setData(boot);
      setCurrentUser(boot.user);
      if (boot.periods.length > 0 && !boot.periods.some((p) => p.id === selectedPeriodId)) {
        const monthly = boot.periods.find((p) => p.periodType === 'mensuelle');
        setSelectedPeriodId(monthly?.id ?? boot.periods[0].id);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Impossible de charger les données.');
    } finally {
      setLoadingData(false);
    }
  }, [selectedPeriodId]);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    if (currentUser) {
      void loadBootstrap();
    }
  }, [currentUser, loadBootstrap]);

  function handleLogout() {
    setAuthToken(null);
    setCurrentUser(null);
    setData(null);
    void checkStatus();
  }

  function handleNavigate(tab: string, ctx?: { obligationId?: string; periodId?: string }) {
    if (ctx?.obligationId) setCalcObligationId(ctx.obligationId);
    if (ctx?.periodId) setSelectedPeriodId(ctx.periodId);
    setActiveTab(tab as NavTabId);
    setMobileMenuOpen(false);
  }

  if (!authStatus.checked) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center text-sm text-slate-600">
        Initialisation d’ÉCHÉANCE PRO RDC...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthView
        needsInitialSetup={authStatus.needsInitialSetup}
        onAuthenticated={(user) => {
          setCurrentUser(user);
        }}
      />
    );
  }

  if (!data && loadingData) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center text-sm text-slate-600">
        Chargement de l’espace fiscal...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-md space-y-3 text-center">
          <p className="text-sm text-[#DC2626]">{loadError ?? 'Session expirée.'}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="px-4 py-2 bg-[#1D4ED8] text-white text-xs font-medium rounded-md cursor-pointer"
          >
            Revenir à la connexion
          </button>
        </div>
      </div>
    );
  }

  const unreadNotifs = data.notifications.filter((n) => !n.isRead);
  const currentTitle = NAV_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Tableau de bord';

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col lg:flex-row">
      {/* Sidebar Desktop fixe */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0B192C] text-slate-200 border-r border-slate-800 z-30">
        <div className="px-5 py-5 border-b border-slate-800">
          <div className="text-base font-bold tracking-tight text-white whitespace-nowrap">
            ÉCHÉANCE PRO RDC
          </div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">{data.company.name}</div>
        </div>

        <nav aria-label="Navigation principale" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors text-left cursor-pointer ${
                  active
                    ? 'bg-[#1D4ED8] text-white'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2">
          <div className="text-xs">
            <div className="font-medium text-white truncate">{data.user.fullName}</div>
            <div className="text-[11px] text-slate-400">{getRoleLabel(data.user.role)}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 rounded-md cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Barre supérieure */}
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Ouvrir le menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-700 hover:bg-slate-100 rounded-md cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm font-semibold text-slate-900 truncate">{currentTitle}</div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              aria-label={`Notifications (${unreadNotifs.length} non lues)`}
              onClick={() => setNotifOpen(!notifOpen)}
              className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifs.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 px-1 bg-[#DC2626] text-white text-[10px] font-mono rounded">
                  {unreadNotifs.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('declarations')}
              className="hidden sm:inline-flex px-3 py-1.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium rounded-md whitespace-nowrap cursor-pointer"
            >
              Déclarer / Payer
            </button>
          </div>
        </header>

        {/* Panneau Notifications */}
        {notifOpen && (
          <div className="fixed right-4 top-16 z-40 w-80 bg-white border border-slate-200 rounded-lg shadow-lg p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-semibold text-slate-900">Alertes & Échéances</span>
              <button
                type="button"
                aria-label="Fermer les alertes"
                onClick={() => setNotifOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {data.notifications.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center space-y-2">
                <p>Aucune alerte générée.</p>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest('/api/notifications/evaluate', { method: 'POST' });
                    await loadBootstrap();
                  }}
                  className="text-[#1D4ED8] font-medium hover:underline cursor-pointer"
                >
                  Évaluer les échéances maintenant
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
                {data.notifications.slice(0, 12).map((n) => (
                  <div key={n.id} className={`py-2 ${n.isRead ? 'opacity-60' : ''}`}>
                    <div className="font-semibold text-slate-900">{n.title}</div>
                    <div className="text-slate-600 mt-0.5">{n.message}</div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/notifications/${n.id}/read`, { method: 'PATCH' });
                          await loadBootstrap();
                        }}
                        className="text-[11px] text-[#1D4ED8] mt-1 hover:underline cursor-pointer"
                      >
                        Marquer comme lu
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Contenu principal */}
        <main className="flex-1 p-4 lg:p-8 pb-20 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              data={data}
              selectedPeriodId={selectedPeriodId}
              onSelectPeriod={setSelectedPeriodId}
              onNavigate={handleNavigate}
            />
          )}
          {activeTab === 'company' && <CompanyView data={data} onRefresh={loadBootstrap} />}
          {activeTab === 'obligations' && (
            <ObligationsView
              data={data}
              onRefresh={loadBootstrap}
              onOpenCalculator={(obId) => handleNavigate('calculators', { obligationId: obId })}
            />
          )}
          {activeTab === 'calculators' && (
            <CalculatorsView
              data={data}
              initialObligationId={calcObligationId}
              selectedPeriodId={selectedPeriodId}
              onRefresh={loadBootstrap}
            />
          )}
          {activeTab === 'declarations' && (
            <DeclarationsPaymentsView
              data={data}
              selectedPeriodId={selectedPeriodId}
              onRefresh={loadBootstrap}
            />
          )}
          {activeTab === 'documents' && <DocumentsView data={data} onRefresh={loadBootstrap} />}
          {activeTab === 'calendar' && (
            <CalendarTasksView
              data={data}
              selectedPeriodId={selectedPeriodId}
              onRefresh={loadBootstrap}
              initialSection="calendar"
            />
          )}
          {activeTab === 'tasks' && (
            <CalendarTasksView
              data={data}
              selectedPeriodId={selectedPeriodId}
              onRefresh={loadBootstrap}
              initialSection="tasks"
            />
          )}
          {activeTab === 'history' && <HistoryReportsView data={data} onRefresh={loadBootstrap} />}
          {activeTab === 'settings' && <TaxRulesSettingsView data={data} onRefresh={loadBootstrap} />}
        </main>
      </div>

      {/* Navigation mobile inférieure (<= 15% hauteur) */}
      <nav
        aria-label="Navigation mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 h-14 bg-white border-t border-slate-200 grid grid-cols-5 z-30"
      >
        {[
          { id: 'dashboard' as const, label: 'Accueil', icon: LayoutDashboard },
          { id: 'calculators' as const, label: 'Calculs', icon: Calculator },
          { id: 'declarations' as const, label: 'Paiements', icon: FileCheck2 },
          { id: 'documents' as const, label: 'Pièces', icon: FolderArchive },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                active ? 'text-[#1D4ED8]' : 'text-slate-600'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-600 cursor-pointer"
        >
          <Menu className="h-4 w-4" />
          <span>Modules</span>
        </button>
      </nav>

      {/* Tiroir mobile complet */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-900/60 flex">
          <div className="w-72 max-w-[85vw] bg-[#0B192C] text-slate-200 h-full flex flex-col">
            <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="font-bold text-white text-sm">ÉCHÉANCE PRO RDC</span>
              <button
                type="button"
                aria-label="Fermer le menu"
                onClick={() => setMobileMenuOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium rounded-md text-left cursor-pointer ${
                      active ? 'bg-[#1D4ED8] text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 text-xs text-slate-200 bg-slate-800 rounded-md flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Déconnexion</span>
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}
    </div>
  );
}
