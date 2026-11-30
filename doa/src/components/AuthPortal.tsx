import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Shield, ShieldCheck, UserPlus } from 'lucide-react';
import { apiFetch, resolveAssetUrl, SASP_RANKS, setAuthToken } from '../lib/api.ts';
import type { SiteConfig, User } from '../types.ts';
import { RecruitmentView } from './RecruitmentView.tsx';

interface AuthPortalProps {
  initialized: boolean;
  pendingPasswordUser: User | null;
  onAuthenticated: (user: User, token?: string) => void;
  onLogout: () => void;
}

export const AuthPortal: React.FC<AuthPortalProps> = ({
  initialized,
  pendingPasswordUser,
  onAuthenticated,
  onLogout,
}) => {
  const [publicTab, setPublicTab] = useState<'login' | 'unit-info' | 'recruitment' | 'apply'>('login');
  const [allowPublicRecruitment, setAllowPublicRecruitment] = useState(true);
  const [unitInfo, setUnitInfo] = useState<SiteConfig['unitInfo']>({
    unitName: 'Drug Observation Agency (DOA)',
    shortName: 'SASP DOA',
    sidebarSubtitle: 'Lutte Antidrogue',
    department: 'San Andreas State Police (SASP)',
    motto: 'Vigilance · Enquête · Interdiction',
    logoUrl: '/assets/aistudio/DOA_logo_GTA_V_419bb349.webp',
    loginHeadline: 'Drug Observation Agency',
    loginDescription:
      'Portail opérationnel centralisé de la division DOA : gestion des indicateurs, avis de recherche, saisies, dossiers d’enquête confidentiels, cartographie tactique et génération de rapports PDF.',
    missionStatement:
      'La Drug Observation Agency (DOA) est l’unité spécialisée du San Andreas State Police dédiée au renseignement criminel, au démantèlement des réseaux de stupéfiants, aux saisies d’avoirs illicites et à la conduite d’enquêtes judiciaires complexes.',
    footerNote: 'Accès restreint aux membres accrédités SASP DOA',
  });

  useEffect(() => {
    apiFetch<{ unitInfo: SiteConfig['unitInfo']; allowPublicRecruitment?: boolean }>('/api/config/public')
      .then((res) => {
        if (res?.unitInfo) setUnitInfo(res.unitInfo);
        if (typeof res?.allowPublicRecruitment === 'boolean') {
          setAllowPublicRecruitment(res.allowPublicRecruitment);
        }
      })
      .catch(() => {});
  }, []);

  // Login state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Bootstrap state (first-run État-major SASP account)
  const [bootForm, setBootForm] = useState({
    fullName: '',
    badgeNumber: '',
    saspRank: 'Commandant',
    doaRole: 'État-major SASP',
    username: '',
    password: '',
    confirmPassword: '',
  });
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootLoading, setBootLoading] = useState(false);

  // Mandatory password change state
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdLoading, setPwdLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Identifiants invalides.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setBootError(null);
    if (bootForm.password !== bootForm.confirmPassword) {
      setBootError('Les mots de passe ne correspondent pas.');
      return;
    }
    setBootLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          fullName: bootForm.fullName,
          badgeNumber: bootForm.badgeNumber,
          saspRank: bootForm.saspRank,
          doaRole: bootForm.doaRole,
          username: bootForm.username,
          password: bootForm.password,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Erreur lors de la création du compte.');
    } finally {
      setBootLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setPwdError('La confirmation du nouveau mot de passe ne correspond pas.');
      return;
    }
    setPwdLoading(true);
    try {
      const res = await apiFetch<{ user: User }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword,
        }),
      });
      onAuthenticated(res.user);
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Erreur lors du changement de mot de passe.');
    } finally {
      setPwdLoading(false);
    }
  };

  if (pendingPasswordUser) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 md:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-[#0B192C] text-white flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Changement de mot de passe requis</h1>
              <p className="text-xs text-slate-500">
                {pendingPasswordUser.fullName} · Matricule {pendingPasswordUser.badgeNumber}
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            Vous utilisez un mot de passe temporaire généré par l’état-major SASP. Veuillez définir votre mot de passe
            personnel (8 caractères minimum) pour accéder au portail DOA.
          </p>

          {pwdError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">{pwdError}</div>
          )}

          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mot de passe temporaire actuel</label>
              <input
                type="password"
                required
                value={pwdForm.currentPassword}
                onChange={(e) => setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nouveau mot de passe</label>
              <input
                type="password"
                required
                minLength={8}
                value={pwdForm.newPassword}
                onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Confirmer le nouveau mot de passe</label>
              <input
                type="password"
                required
                minLength={8}
                value={pwdForm.confirmPassword}
                onChange={(e) => setPwdForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={onLogout}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Se déconnecter
              </button>
              <button
                type="submit"
                disabled={pwdLoading}
                className="px-5 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {pwdLoading ? 'Validation...' : 'Valider et accéder au portail'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-[#0B192C] text-white border-b border-slate-800 px-6 py-3.5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img
            src={resolveAssetUrl(unitInfo.logoUrl)}
            alt="Emblème DOA"
            className="w-9 h-9 rounded-full object-cover bg-white p-0.5"
          />
          <span className="font-[var(--font-display)] text-xl font-bold tracking-wide">
            {unitInfo.shortName}
          </span>
        </div>

        <nav className="flex items-center gap-5 overflow-x-auto text-sm font-medium text-slate-300">
          <button
            type="button"
            onClick={() => setPublicTab('login')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              publicTab === 'login' ? 'text-white border-b-2 border-white' : 'hover:text-white'
            }`}
          >
            Portail Agents
          </button>
          <button
            type="button"
            onClick={() => setPublicTab('unit-info')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              publicTab === 'unit-info' ? 'text-white border-b-2 border-white' : 'hover:text-white'
            }`}
          >
            Présentation DOA
          </button>
          <button
            type="button"
            onClick={() => setPublicTab('recruitment')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              publicTab === 'recruitment' ? 'text-white border-b-2 border-white' : 'hover:text-white'
            }`}
          >
            Recrutement DOA
          </button>
          {allowPublicRecruitment && (
            <button
              type="button"
              onClick={() => setPublicTab('apply')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                publicTab === 'apply' ? 'text-white border-b-2 border-white' : 'hover:text-white'
              }`}
            >
              Déposer ma candidature
            </button>
          )}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setPublicTab(publicTab === 'login' ? 'recruitment' : 'login')}
            className="px-4 py-2 text-xs font-semibold bg-white text-[#0B192C] rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {publicTab === 'login' ? 'Rejoindre la DOA' : 'Connexion Agent'}
          </button>
        </div>
      </header>

      <main
        className={`flex-1 flex flex-col items-center p-4 md:p-8 ${
          publicTab === 'login' || publicTab === 'unit-info' ? 'justify-center' : 'justify-start pt-8 md:pt-12'
        }`}
      >
        {publicTab === 'login' && !initialized && (
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg p-6 md:p-8 space-y-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-lg bg-[#0B192C] text-white flex items-center justify-center shrink-0">
                <UserPlus className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-medium text-blue-700">Premier démarrage · Configuration requise</div>
                <h1 className="text-xl font-bold text-slate-900 mt-0.5">
                  Initialisation de l’État-major SASP (Portail DOA)
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Créez le premier compte État-major SASP pour administrer la plateforme DOA et générer les comptes des
                  agents, superviseurs et directeurs. Cette étape se verrouille automatiquement après validation.
                </p>
              </div>
            </div>

            {bootError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg">{bootError}</div>
            )}

            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom et prénom</label>
                  <input
                    type="text"
                    required
                    value={bootForm.fullName}
                    onChange={(e) => setBootForm((p) => ({ ...p, fullName: e.target.value }))}
                    placeholder="Ex: Helena Mercer"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Matricule SASP</label>
                  <input
                    type="text"
                    required
                    value={bootForm.badgeNumber}
                    onChange={(e) => setBootForm((p) => ({ ...p, badgeNumber: e.target.value }))}
                    placeholder="Ex: DOA-01"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Grade au sein du SASP</label>
                  <select
                    value={bootForm.saspRank}
                    onChange={(e) => setBootForm((p) => ({ ...p, saspRank: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {SASP_RANKS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom de code</label>
                  <input
                    type="text"
                    required
                    value={bootForm.username}
                    onChange={(e) => setBootForm((p) => ({ ...p, username: e.target.value }))}
                    placeholder="Ex: staff-01"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mot de passe (8 car. min.)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={bootForm.password}
                    onChange={(e) => setBootForm((p) => ({ ...p, password: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Confirmer le mot de passe</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={bootForm.confirmPassword}
                    onChange={(e) => setBootForm((p) => ({ ...p, confirmPassword: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={bootLoading}
                className="w-full py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {bootLoading ? 'Initialisation...' : 'Créer le compte État-major SASP'}
              </button>
            </form>
          </div>
        )}

        {publicTab === 'login' && initialized && (
          <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="bg-[#0B192C] text-white p-8 flex flex-col justify-between gap-8">
              <div className="space-y-4">
                <img
                  src={resolveAssetUrl(unitInfo.logoUrl)}
                  alt="Emblème DOA"
                  className="w-20 h-20 rounded-full object-cover bg-white p-0.5"
                />
                <div className="space-y-2">
                  <div className="text-xs text-slate-300 font-medium">{unitInfo.department}</div>
                  <h1 className="font-[var(--font-display)] text-3xl font-bold tracking-tight">
                    {unitInfo.loginHeadline}
                  </h1>
                  <p className="text-sm text-slate-300 leading-relaxed">{unitInfo.loginDescription}</p>
                </div>
              </div>

              <div className="pt-4 border-t border-white/15 flex items-center justify-between text-xs text-slate-300">
                <span>{unitInfo.footerNote}</span>
                <button
                  type="button"
                  onClick={() => setPublicTab('unit-info')}
                  className="text-white font-medium underline underline-offset-4 hover:text-slate-200 cursor-pointer"
                >
                  Mission DOA
                </button>
              </div>
            </div>

            <div className="p-8 flex flex-col justify-center space-y-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-slate-900">
                  <Lock className="w-4 h-4 text-[#0B192C]" />
                  <h2 className="text-lg font-bold">Connexion sécurisée DOA</h2>
                </div>
                <p className="text-xs text-slate-500">
                  Aucune inscription publique. Utilisez le nom de code et le mot de passe remis par l’état-major SASP.
                </p>
              </div>

              {loginError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg">
                  {loginError}
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom de code</label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Ex: agent.doa"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mot de passe</label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loginLoading}
                  className="w-full py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {loginLoading ? 'Vérification...' : 'Se connecter'}
                </button>
              </form>

              <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
                <Shield className="w-4 h-4 text-slate-400 shrink-0" />
                <span>Les droits du site sont indépendants du grade SASP.</span>
              </div>
            </div>
          </div>
        )}

        {publicTab === 'unit-info' && (
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-lg p-8 space-y-6">
            <div className="flex items-center gap-4 border-b border-slate-200 pb-5">
              <img
                src={resolveAssetUrl(unitInfo.logoUrl)}
                alt="Emblème DOA"
                className="w-16 h-16 rounded-full object-cover border border-slate-200"
              />
              <div>
                <div className="text-xs font-semibold text-blue-700">{unitInfo.department}</div>
                <h1 className="text-2xl font-bold text-slate-900">{unitInfo.unitName}</h1>
                <div className="text-xs text-slate-500 mt-0.5">{unitInfo.motto}</div>
              </div>
            </div>

            <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
              <p>{unitInfo.missionStatement}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-[#0B192C]" />
                  Renseignement & Enquêtes
                </div>
                <p className="text-xs text-slate-600">
                  Suivi des indicateurs, avis de recherche, saisies de stupéfiants et dossiers d’enquête classifiés.
                </p>
              </div>
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Shield className="w-4 h-4 text-[#0B192C]" />
                  Traçabilité & Rapports PDF
                </div>
                <p className="text-xs text-slate-600">
                  Génération de fiches PDF prêtes pour diffusion interne Discord et historique complet des actions.
                </p>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setPublicTab('login')}
                className="px-5 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Accéder à l’espace de connexion
              </button>
              <button
                type="button"
                onClick={() => setPublicTab('recruitment')}
                className="px-5 py-2.5 border border-slate-300 text-slate-700 text-sm font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Recrutement DOA
              </button>
            </div>
          </div>
        )}

        {publicTab === 'recruitment' && (
          <RecruitmentView mode="presentation" onNavigate={(next) => setPublicTab(next)} />
        )}

        {publicTab === 'apply' && (
          <RecruitmentView mode="apply" onNavigate={(next) => setPublicTab(next)} />
        )}
      </main>
    </div>
  );
};
