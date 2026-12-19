import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { User } from '../types/domain';

interface AuthViewProps {
  needsInitialSetup: boolean;
  onAuthenticated: (user: User) => void;
}

export function AuthView({ needsInitialSetup, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'setup' | 'login' | 'recover'>(
    needsInitialSetup ? 'setup' : 'login',
  );
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('Chargé de Fiscalité');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [pendingUser, setPendingUser] = useState<User | null>(null);

  async function handleSetup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User; recoveryCode: string }>(
        '/api/auth/setup',
        {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password, title }),
        },
      );
      setAuthToken(res.token);
      setIssuedRecoveryCode(res.recoveryCode);
      setPendingUser(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du compte.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Identifiants invalides.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRecover(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string; newRecoveryCode: string }>(
        '/api/auth/recover',
        {
          method: 'POST',
          body: JSON.stringify({ email, recoveryCode, newPassword }),
        },
      );
      setIssuedRecoveryCode(res.newRecoveryCode);
      setMode('login');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la récupération.');
    } finally {
      setLoading(false);
    }
  }

  if (issuedRecoveryCode && pendingUser) {
    return (
      <div className="min-h-screen bg-[#0B192C] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8">
          <div className="flex items-center gap-2.5 text-[#15803D] mb-4">
            <ShieldCheck className="h-6 w-6 shrink-0" />
            <h1 className="text-lg font-semibold text-slate-900">Compte administrateur créé</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed mb-4">
            Conservez précieusement ce code de récupération à usage unique. Il permet de réinitialiser votre mot de passe en cas d’oubli.
          </p>
          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 text-center mb-6">
            <div className="text-xs text-slate-500 mb-1">Code de récupération personnel</div>
            <div className="font-mono text-xl font-semibold text-[#0B192C] tracking-wider select-all">
              {issuedRecoveryCode}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onAuthenticated(pendingUser)}
            className="w-full py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-medium rounded-md transition-colors cursor-pointer"
          >
            Accéder au poste de pilotage
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] grid lg:grid-cols-12">
      <div className="lg:col-span-5 bg-[#0B192C] text-white p-8 lg:p-12 flex flex-col justify-between">
        <div>
          <div className="text-xs font-mono tracking-wider text-blue-300 mb-3">
            RÉPUBLIQUE DÉMOCRATIQUE DU CONGO
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">ÉCHÉANCE PRO RDC</h1>
          <p className="text-sm text-slate-300 mt-3 leading-relaxed max-w-md">
            Le pilotage intelligent de vos obligations fiscales et sociales. Centralisation des calculs DGI, CNSS, INPP, ONEM, déclarations, paiements et coffre documentaire.
          </p>
        </div>

        <div className="mt-10 pt-8 border-t border-slate-800 space-y-4 text-sm text-slate-300">
          <div>
            <div className="font-medium text-white">Calculs exacts sans erreur d’arrondi</div>
            <div className="text-xs text-slate-400 mt-0.5">
              Arithmétique décimale stricte et séparation permanente entre Franc congolais (FC) et Dollar américain (USD).
            </div>
          </div>
          <div>
            <div className="font-medium text-white">Réglementation versionnée et traçabilité</div>
            <div className="text-xs text-slate-400 mt-0.5">
              Barèmes datés, contrôle des pièces justificatives et journal d’audit inaltérable.
            </div>
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8">
          <div className="mb-6">
            <h2 className="text-xl font-semibold text-slate-900">
              {mode === 'setup'
                ? 'Configuration du compte administrateur'
                : mode === 'recover'
                  ? 'Récupération du mot de passe'
                  : 'Connexion à votre espace fiscal'}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {mode === 'setup'
                ? 'Premier démarrage : créez l’identifiant principal du chargé de fiscalité ou de l’administrateur.'
                : mode === 'recover'
                  ? 'Renseignez votre e-mail et votre code de récupération personnel.'
                  : 'Saisissez vos identifiants professionnels pour accéder au tableau de bord.'}
            </p>
          </div>

          {issuedRecoveryCode && mode === 'login' && (
            <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-[#15803D]">
              Mot de passe mis à jour. Nouveau code de récupération :{' '}
              <span className="font-mono font-semibold">{issuedRecoveryCode}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-[#DC2626]">
              {error}
            </div>
          )}

          {mode === 'setup' && (
            <form onSubmit={handleSetup} className="space-y-4">
              <div>
                <label htmlFor="setup-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Nom complet
                </label>
                <input
                  id="setup-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex. Jean-Baptiste Mukendi"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="setup-title" className="block text-xs font-medium text-slate-700 mb-1">
                  Fonction
                </label>
                <input
                  id="setup-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="setup-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Adresse e-mail professionnelle
                </label>
                <input
                  id="setup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="fiscalite@entreprise.cd"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="setup-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Mot de passe (8 caractères minimum)
                </label>
                <div className="relative">
                  <input
                    id="setup-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-sm font-medium rounded-md transition-colors cursor-pointer"
              >
                {loading ? 'Initialisation...' : 'Créer le compte administrateur'}
              </button>
            </form>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Adresse e-mail
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Mot de passe
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-sm font-medium rounded-md transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Lock className="h-4 w-4" />
                <span>{loading ? 'Vérification...' : 'Se connecter'}</span>
              </button>
              <div className="pt-2 text-right">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('recover');
                  }}
                  className="text-xs text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Mot de passe oublié ? Utiliser un code de récupération
                </button>
              </div>
            </form>
          )}

          {mode === 'recover' && (
            <form onSubmit={handleRecover} className="space-y-4">
              <div>
                <label htmlFor="rec-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Adresse e-mail
                </label>
                <input
                  id="rec-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="rec-code" className="block text-xs font-medium text-slate-700 mb-1">
                  Code de récupération (RDC-...)
                </label>
                <input
                  id="rec-code"
                  type="text"
                  required
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="rec-pass" className="block text-xs font-medium text-slate-700 mb-1">
                  Nouveau mot de passe
                </label>
                <input
                  id="rec-pass"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-medium rounded-md transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <KeyRound className="h-4 w-4" />
                <span>{loading ? 'Réinitialisation...' : 'Réinitialiser le mot de passe'}</span>
              </button>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className="text-xs text-slate-600 hover:underline cursor-pointer"
                >
                  Retour à la connexion
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
