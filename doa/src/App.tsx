import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Car,
  ClipboardList,
  Clock,
  Database,
  FileEdit,
  FileText,
  FolderSearch,
  GraduationCap,
  History,
  Layers,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Megaphone,
  Menu,
  PackageCheck,
  Shirt,
  Sliders,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  apiFetch,
  isDirectorOrStaff,
  isStaff,
  isSupervision,
  PERMISSION_LABELS,
  resolveAssetUrl,
  setAuthToken,
} from './lib/api.ts';
import type { CustomPage, NavItemConfig, SiteConfig, User } from './types.ts';
import { AuthPortal } from './components/AuthPortal.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { AnnouncementsView, CustomPageView } from './components/AnnouncementsAndPagesView.tsx';
import { AgentsView, DutyHoursView, type OnboardCandidatePrefill } from './components/AgentsAndDutyView.tsx';
import { RegulationsView } from './components/RegulationsView.tsx';
import { InteractiveMapView } from './components/InteractiveMapView.tsx';
import { InformantsView } from './components/InformantsView.tsx';
import { WantedView } from './components/WantedView.tsx';
import { SeizuresView } from './components/SeizuresView.tsx';
import { CasesView } from './components/CasesView.tsx';
import { UniformsView, VehiclesView } from './components/CatalogsView.tsx';
import { TrainingsView } from './components/TrainingsView.tsx';
import { RecruitmentView } from './components/RecruitmentView.tsx';
import { PdfCenterView } from './components/PdfCenterView.tsx';
import { SiteStudioView } from './components/SiteStudioView.tsx';
import { AdminAccountsView, AuditLogsView, BackupsView } from './components/AdminAndBackupsView.tsx';
import { ImageWithFallback } from './components/TacticalIllustrations.tsx';

function getNavIcon(id: string): React.ReactNode {
  switch (id) {
    case 'dashboard':
      return <LayoutDashboard className="w-4 h-4" />;
    case 'announcements':
      return <Megaphone className="w-4 h-4" />;
    case 'regulations':
      return <BookOpen className="w-4 h-4" />;
    case 'trainings':
      return <GraduationCap className="w-4 h-4" />;
    case 'uniforms':
      return <Shirt className="w-4 h-4" />;
    case 'vehicles':
      return <Car className="w-4 h-4" />;
    case 'agents':
      return <Users className="w-4 h-4" />;
    case 'duty-hours':
      return <Clock className="w-4 h-4" />;
    case 'map':
      return <MapIcon className="w-4 h-4" />;
    case 'informants':
      return <UserCheck className="w-4 h-4" />;
    case 'wanted':
      return <FolderSearch className="w-4 h-4" />;
    case 'seizures':
      return <PackageCheck className="w-4 h-4" />;
    case 'cases':
      return <Briefcase className="w-4 h-4" />;
    case 'pdf-center':
      return <FileText className="w-4 h-4" />;
    case 'admin-applications':
      return <ClipboardList className="w-4 h-4" />;
    case 'admin-recruitment-form':
      return <FileEdit className="w-4 h-4" />;
    case 'admin-studio':
      return <Sliders className="w-4 h-4" />;
    case 'admin-accounts':
      return <UserPlus className="w-4 h-4" />;
    case 'admin-audit':
      return <History className="w-4 h-4" />;
    case 'admin-backups':
      return <Database className="w-4 h-4" />;
    default:
      return <Layers className="w-4 h-4" />;
  }
}

interface SidebarGroup {
  title: string;
  items: Array<{
    id: string;
    label: string;
    group: string;
    pageTitle: string;
    pageSubtitle: string;
    icon: React.ReactNode;
  }>;
}

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [customPages, setCustomPages] = useState<CustomPage[]>([]);
  const [activeSection, setActiveSection] = useState<string>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOnDuty, setIsOnDuty] = useState(false);
  const [pendingOnboardCandidate, setPendingOnboardCandidate] = useState<OnboardCandidatePrefill | null>(null);

  const loadWorkspaceData = async () => {
    try {
      const [cfg, pages, dash] = await Promise.all([
        apiFetch<SiteConfig>('/api/config'),
        apiFetch<CustomPage[]>('/api/custom-pages'),
        apiFetch<{ myActiveShift: unknown | null }>('/api/dashboard'),
      ]);
      setSiteConfig(cfg);
      setCustomPages(pages);
      setIsOnDuty(Boolean(dash.myActiveShift));
    } catch {
      // ignore if session expired
    }
  };

  const refreshDutyIndicator = async () => {
    try {
      const res = await apiFetch<{ myActiveShift: unknown | null }>('/api/dashboard');
      setIsOnDuty(Boolean(res.myActiveShift));
    } catch {
      // ignore
    }
  };

  const refreshCustomPages = async () => {
    try {
      const pages = await apiFetch<CustomPage[]>('/api/custom-pages');
      setCustomPages(pages);
    } catch {
      // ignore
    }
  };

  const checkStatus = async () => {
    try {
      const res = await apiFetch<{ initialized: boolean; user: User | null }>('/api/auth/status');
      setInitialized(res.initialized);
      setUser(res.user);
      if (res.user && !res.user.mustChangePassword) {
        await loadWorkspaceData();
      }
    } catch {
      setInitialized(true);
      setUser(null);
    } finally {
      setBootLoading(false);
    }
  };

  useEffect(() => {
    void checkStatus();
  }, []);

  const handleAuthenticated = async (loggedUser: User, token?: string) => {
    if (token) setAuthToken(token);
    setInitialized(true);
    setUser(loggedUser);
    if (!loggedUser.mustChangePassword) {
      setActiveSection('dashboard');
      await loadWorkspaceData();
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setSiteConfig(null);
    setCustomPages([]);
    setIsOnDuty(false);
    setActiveSection('dashboard');
  };

  const canSeeNavItem = (id: string, currentUser: User): boolean => {
    if (
      id === 'admin-studio' ||
      id === 'admin-audit' ||
      id === 'admin-applications' ||
      id === 'admin-recruitment-form'
    ) {
      return isSupervision(currentUser.permissionLevel);
    }
    if (id === 'admin-backups') return isDirectorOrStaff(currentUser.permissionLevel);
    if (id === 'admin-accounts') return isStaff(currentUser.permissionLevel);
    return true;
  };

  const navGroups: SidebarGroup[] = useMemo(() => {
    if (!user || !siteConfig) return [];
    const sortedNav = [...siteConfig.navigation].sort((a, b) => a.order - b.order);

    const groupOrder: string[] = [];
    const byGroup = new Map<string, SidebarGroup['items']>();

    for (const item of sortedNav) {
      const allowed = canSeeNavItem(item.id, user);
      if (!allowed) continue;
      // Keep admin-studio accessible to supervision even if toggled off accidentally
      if (!item.visible && item.id !== 'admin-studio') continue;

      if (!byGroup.has(item.group)) {
        byGroup.set(item.group, []);
        groupOrder.push(item.group);
      }
      byGroup.get(item.group)!.push({
        id: item.id,
        label: item.label,
        group: item.group,
        pageTitle: item.pageTitle,
        pageSubtitle: item.pageSubtitle,
        icon: getNavIcon(item.id),
      });
    }

    const visiblePages = customPages.filter((p) => p.is_visible);
    if (visiblePages.length > 0) {
      const customGroupTitle = 'RUBRIQUES PERSONNALISÉES';
      if (!byGroup.has(customGroupTitle)) {
        byGroup.set(customGroupTitle, []);
        groupOrder.push(customGroupTitle);
      }
      visiblePages.forEach((p) => {
        byGroup.get(customGroupTitle)!.push({
          id: `custom:${p.id}`,
          label: p.title,
          group: customGroupTitle,
          pageTitle: p.title,
          pageSubtitle: p.subtitle,
          icon: <Layers className="w-4 h-4" />,
        });
      });
    }

    return groupOrder
      .map((title) => ({ title, items: byGroup.get(title) || [] }))
      .filter((g) => g.items.length > 0);
  }, [user, siteConfig, customPages]);

  const navConfigMap = useMemo(() => {
    const map = new Map<string, NavItemConfig>();
    siteConfig?.navigation.forEach((n) => map.set(n.id, n));
    return map;
  }, [siteConfig]);

  const activeMeta = useMemo(() => {
    for (const g of navGroups) {
      const found = g.items.find((i) => i.id === activeSection);
      if (found) return { group: g.title, label: found.label };
    }
    return { group: 'ESPACE PRINCIPAL', label: 'Tableau de bord' };
  }, [navGroups, activeSection]);

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Chargement du portail SASP DOA...</div>
      </div>
    );
  }

  if (!user || user.mustChangePassword) {
    return (
      <AuthPortal
        initialized={initialized}
        pendingPasswordUser={user?.mustChangePassword ? user : null}
        onAuthenticated={(u, tok) => void handleAuthenticated(u, tok)}
        onLogout={handleLogout}
      />
    );
  }

  if (!siteConfig) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Initialisation de l’espace DOA...</div>
      </div>
    );
  }

  const navigate = (section: string) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B192C] text-white">
      <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={resolveAssetUrl(siteConfig.unitInfo.logoUrl || '/assets/aistudio/DOA_logo_GTA_V_419bb349.webp')}
            alt="Emblème DOA"
            className="w-9 h-9 rounded-full bg-white object-cover shrink-0"
          />
          <div className="min-w-0">
            <div className="font-[var(--font-display)] text-lg font-bold tracking-wide leading-tight truncate">
              {siteConfig.unitInfo.shortName || 'SASP DOA'}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {siteConfig.unitInfo.sidebarSubtitle || 'Lutte Antidrogue'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-300 hover:text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-slate-400">
              {group.title}
            </div>
            {group.items.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors text-left cursor-pointer ${
                    active
                      ? 'bg-white text-[#0B192C] font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white font-medium'
                  }`}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-3">
        <div className="flex items-center gap-3 px-2">
          <ImageWithFallback
            src={user.avatarUrl}
            alt={user.fullName}
            kind="avatar"
            className="w-9 h-9 rounded-full object-cover shrink-0 text-xs border border-white/20"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-300 font-mono truncate">
              Nom de code : {user.username}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              #{user.badgeNumber} · {PERMISSION_LABELS[user.permissionLevel]}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Déconnexion
        </button>
      </div>
    </div>
  );

  const activeCustomPage = activeSection.startsWith('custom:')
    ? customPages.find((p) => `custom:${p.id}` === activeSection) || null
    : null;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen border-r border-slate-200">
        {renderSidebarContent()}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[272px] h-full shadow-xl">{renderSidebarContent()}</div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-4 lg:px-8 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 whitespace-nowrap">{activeMeta.group}</span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeMeta.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('duty-hours')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isOnDuty
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isOnDuty ? 'En service' : 'Hors service'}
            </button>
            <span className="hidden md:inline text-xs text-slate-600 whitespace-nowrap">{user.saspRank}</span>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeSection === 'dashboard' && (
            <DashboardView
              user={user}
              siteConfig={siteConfig}
              onConfigUpdated={setSiteConfig}
              onNavigate={navigate}
              onDutyStatusChanged={() => void refreshDutyIndicator()}
            />
          )}

          {activeSection === 'announcements' && (
            <AnnouncementsView
              user={user}
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('announcements')?.pageTitle}
              pageSubtitle={navConfigMap.get('announcements')?.pageSubtitle}
            />
          )}

          {activeSection === 'regulations' && (
            <RegulationsView
              user={user}
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('regulations')?.pageTitle}
              pageSubtitle={navConfigMap.get('regulations')?.pageSubtitle}
            />
          )}

          {activeSection === 'trainings' && (
            <TrainingsView
              user={user}
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('trainings')?.pageTitle}
              pageSubtitle={navConfigMap.get('trainings')?.pageSubtitle}
            />
          )}

          {activeSection === 'uniforms' && (
            <UniformsView
              user={user}
              pageTitle={navConfigMap.get('uniforms')?.pageTitle}
              pageSubtitle={navConfigMap.get('uniforms')?.pageSubtitle}
            />
          )}

          {activeSection === 'vehicles' && (
            <VehiclesView
              user={user}
              pageTitle={navConfigMap.get('vehicles')?.pageTitle}
              pageSubtitle={navConfigMap.get('vehicles')?.pageSubtitle}
            />
          )}

          {activeSection === 'agents' && (
            <AgentsView
              user={user}
              pageTitle={navConfigMap.get('agents')?.pageTitle}
              pageSubtitle={navConfigMap.get('agents')?.pageSubtitle}
              pendingOnboardCandidate={pendingOnboardCandidate}
              onClearPendingOnboard={() => setPendingOnboardCandidate(null)}
            />
          )}

          {activeSection === 'duty-hours' && (
            <DutyHoursView
              user={user}
              onDutyStatusChanged={() => void refreshDutyIndicator()}
              pageTitle={navConfigMap.get('duty-hours')?.pageTitle}
              pageSubtitle={navConfigMap.get('duty-hours')?.pageSubtitle}
            />
          )}

          {activeSection === 'map' && (
            <InteractiveMapView
              user={user}
              siteConfig={siteConfig}
              onConfigUpdated={setSiteConfig}
              pageTitle={navConfigMap.get('map')?.pageTitle}
              pageSubtitle={navConfigMap.get('map')?.pageSubtitle}
            />
          )}

          {activeSection === 'informants' && (
            <InformantsView
              user={user}
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('informants')?.pageTitle}
              pageSubtitle={navConfigMap.get('informants')?.pageSubtitle}
            />
          )}

          {activeSection === 'wanted' && (
            <WantedView
              user={user}
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('wanted')?.pageTitle}
              pageSubtitle={navConfigMap.get('wanted')?.pageSubtitle}
            />
          )}

          {activeSection === 'seizures' && (
            <SeizuresView
              user={user}
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('seizures')?.pageTitle}
              pageSubtitle={navConfigMap.get('seizures')?.pageSubtitle}
            />
          )}

          {activeSection === 'cases' && (
            <CasesView
              user={user}
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('cases')?.pageTitle}
              pageSubtitle={navConfigMap.get('cases')?.pageSubtitle}
            />
          )}

          {activeSection === 'pdf-center' && (
            <PdfCenterView
              user={user}
              siteConfig={siteConfig}
              onConfigUpdated={setSiteConfig}
              pageTitle={navConfigMap.get('pdf-center')?.pageTitle}
              pageSubtitle={navConfigMap.get('pdf-center')?.pageSubtitle}
            />
          )}

          {activeSection === 'admin-applications' && isSupervision(user.permissionLevel) && (
            <RecruitmentView
              mode="manage-applications"
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('admin-applications')?.pageTitle}
              pageSubtitle={navConfigMap.get('admin-applications')?.pageSubtitle}
              onOnboardCandidate={(candidate) => {
                setPendingOnboardCandidate(candidate);
                navigate('agents');
              }}
            />
          )}

          {activeSection === 'admin-recruitment-form' && isSupervision(user.permissionLevel) && (
            <RecruitmentView
              mode="manage-form"
              siteConfig={siteConfig}
              pageTitle={navConfigMap.get('admin-recruitment-form')?.pageTitle}
              pageSubtitle={navConfigMap.get('admin-recruitment-form')?.pageSubtitle}
            />
          )}

          {activeSection === 'admin-studio' && isSupervision(user.permissionLevel) && (
            <SiteStudioView
              siteConfig={siteConfig}
              customPages={customPages}
              onConfigUpdated={setSiteConfig}
              onCustomPagesChanged={() => void refreshCustomPages()}
              pageTitle={navConfigMap.get('admin-studio')?.pageTitle}
              pageSubtitle={navConfigMap.get('admin-studio')?.pageSubtitle}
            />
          )}

          {activeSection === 'admin-accounts' && isStaff(user.permissionLevel) && (
            <AdminAccountsView
              currentUser={user}
              pageTitle={navConfigMap.get('admin-accounts')?.pageTitle}
              pageSubtitle={navConfigMap.get('admin-accounts')?.pageSubtitle}
            />
          )}

          {activeSection === 'admin-audit' && isSupervision(user.permissionLevel) && (
            <AuditLogsView
              pageTitle={navConfigMap.get('admin-audit')?.pageTitle}
              pageSubtitle={navConfigMap.get('admin-audit')?.pageSubtitle}
            />
          )}

          {activeSection === 'admin-backups' && isDirectorOrStaff(user.permissionLevel) && (
            <BackupsView
              currentUser={user}
              pageTitle={navConfigMap.get('admin-backups')?.pageTitle}
              pageSubtitle={navConfigMap.get('admin-backups')?.pageSubtitle}
            />
          )}

          {activeCustomPage && (
            <CustomPageView
              page={activeCustomPage}
              user={user}
              onUpdated={() => void refreshCustomPages()}
            />
          )}
        </main>
      </div>
    </div>
  );
}
