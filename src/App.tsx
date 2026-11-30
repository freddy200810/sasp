/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Car,
  ClipboardList,
  Clock,
  FileEdit,
  History,
  Info,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Megaphone,
  Menu,
  Settings,
  Shield,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  apiFetch,
  isCommanderOrStaff,
  isManager,
  PERMISSION_LABELS,
  setAuthToken,
} from './lib/api.ts';
import type { NavSection, User } from './types.ts';
import { AuthPortal } from './components/AuthPortal.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { AnnouncementsView, GeneralInfoView } from './components/AnnouncementsAndInfoView.tsx';
import { AgentsView, DutyHoursView } from './components/AgentsAndDutyView.tsx';
import { TrainingsView } from './components/TrainingsView.tsx';
import { InteractiveMapView } from './components/InteractiveMapView.tsx';
import { EquipmentView, UniformsView, VehiclesView } from './components/CatalogsView.tsx';
import { RecruitmentView } from './components/RecruitmentView.tsx';
import {
  AdminAccountsView,
  AdminSettingsView,
  AuditLogsView,
} from './components/AdminStaffAndAuditView.tsx';
import { ImageWithFallback } from './components/TacticalIllustrations.tsx';

interface NavGroup {
  title: string;
  items: Array<{
    id: NavSection;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }>;
}

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOnDuty, setIsOnDuty] = useState(false);

  const checkStatus = async () => {
    try {
      const res = await apiFetch<{ initialized: boolean; user: User | null }>('/api/auth/status');
      setInitialized(res.initialized);
      setUser(res.user);
      if (res.user && !res.user.mustChangePassword) {
        void refreshDutyIndicator();
      }
    } catch {
      setInitialized(true);
      setUser(null);
    } finally {
      setBootLoading(false);
    }
  };

  const refreshDutyIndicator = async () => {
    try {
      const res = await apiFetch<{ myActiveShift: unknown | null }>('/api/dashboard');
      setIsOnDuty(Boolean(res.myActiveShift));
    } catch {
      // ignore if session expired
    }
  };

  useEffect(() => {
    void checkStatus();
  }, []);

  const handleAuthenticated = (loggedUser: User, token?: string) => {
    if (token) setAuthToken(token);
    setInitialized(true);
    setUser(loggedUser);
    if (!loggedUser.mustChangePassword) {
      setActiveSection('dashboard');
      void refreshDutyIndicator();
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
    setIsOnDuty(false);
    setActiveSection('dashboard');
  };

  const navGroups: NavGroup[] = useMemo(() => {
    if (!user) return [];
    const manager = isManager(user.permissionLevel);
    const cmdOrStaff = isCommanderOrStaff(user.permissionLevel);
    const staffOnly = user.permissionLevel === 'staff';

    const groups: NavGroup[] = [
      {
        title: 'ESPACE PRINCIPAL',
        items: [
          { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" />, visible: true },
          { id: 'announcements', label: 'Annonces', icon: <Megaphone className="w-4 h-4" />, visible: true },
          { id: 'general-info', label: 'Informations générales', icon: <Info className="w-4 h-4" />, visible: true },
        ],
      },
      {
        title: 'UNITÉ METRO',
        items: [
          { id: 'agents', label: 'Agents METRO', icon: <Users className="w-4 h-4" />, visible: true },
          { id: 'duty-hours', label: 'Heures de service', icon: <Clock className="w-4 h-4" />, visible: true },
          { id: 'trainings', label: 'Formations', icon: <BookOpen className="w-4 h-4" />, visible: true },
          { id: 'map', label: 'Carte interactive', icon: <MapIcon className="w-4 h-4" />, visible: true },
          { id: 'uniforms', label: 'Tenues', icon: <Shield className="w-4 h-4" />, visible: true },
          { id: 'vehicles', label: 'Véhicules', icon: <Car className="w-4 h-4" />, visible: true },
          { id: 'equipment', label: 'Équipements', icon: <Wrench className="w-4 h-4" />, visible: true },
        ],
      },
      {
        title: 'ADMINISTRATION',
        items: [
          {
            id: 'admin-applications',
            label: 'Gestion des candidatures',
            icon: <ClipboardList className="w-4 h-4" />,
            visible: manager,
          },
          {
            id: 'admin-recruitment-form',
            label: 'Formulaire recrutement',
            icon: <FileEdit className="w-4 h-4" />,
            visible: manager,
          },
          {
            id: 'admin-accounts',
            label: 'Comptes & Permissions',
            icon: <UserPlus className="w-4 h-4" />,
            visible: staffOnly,
          },
          {
            id: 'admin-audit',
            label: 'Historique administratif',
            icon: <History className="w-4 h-4" />,
            visible: cmdOrStaff,
          },
          {
            id: 'admin-settings',
            label: 'Paramètres généraux',
            icon: <Settings className="w-4 h-4" />,
            visible: staffOnly,
          },
        ],
      },
    ];

    return groups
      .map((g) => ({ ...g, items: g.items.filter((i) => i.visible) }))
      .filter((g) => g.items.length > 0);
  }, [user]);

  const activeLabel = useMemo(() => {
    for (const g of navGroups) {
      const found = g.items.find((i) => i.id === activeSection);
      if (found) return { group: g.title, label: found.label };
    }
    return { group: 'ESPACE PRINCIPAL', label: 'Tableau de bord' };
  }, [navGroups, activeSection]);

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Chargement du portail SASP METRO...</div>
      </div>
    );
  }

  if (!user || user.mustChangePassword) {
    return (
      <AuthPortal
        initialized={initialized}
        pendingPasswordUser={user?.mustChangePassword ? user : null}
        onAuthenticated={handleAuthenticated}
        onLogout={handleLogout}
      />
    );
  }

  const navigate = (section: NavSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B192C] text-white">
      <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/assets/aistudio/image_3845719d.png"
            alt="Emblème METRO"
            className="w-9 h-9 rounded-full bg-white object-cover shrink-0"
          />
          <div className="min-w-0">
            <div className="font-[var(--font-display)] text-lg font-bold tracking-wide leading-tight truncate">
              SASP METRO
            </div>
            <div className="text-[11px] text-slate-400 truncate">Unité d’Intervention</div>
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

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen border-r border-slate-200">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[272px] h-full shadow-xl">{renderSidebarContent()}</div>
          <div
            className="flex-1 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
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
              <span className="hidden sm:inline text-slate-500 whitespace-nowrap">{activeLabel.group}</span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeLabel.label}</span>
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
            <span className="hidden md:inline text-xs text-slate-600 whitespace-nowrap">
              {user.saspRank}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeSection === 'dashboard' && (
            <DashboardView
              user={user}
              onNavigate={navigate}
              onDutyStatusChanged={() => void refreshDutyIndicator()}
            />
          )}
          {activeSection === 'announcements' && <AnnouncementsView user={user} />}
          {activeSection === 'general-info' && <GeneralInfoView user={user} />}
          {activeSection === 'agents' && <AgentsView user={user} />}
          {activeSection === 'duty-hours' && (
            <DutyHoursView user={user} onDutyStatusChanged={() => void refreshDutyIndicator()} />
          )}
          {activeSection === 'trainings' && <TrainingsView user={user} />}
          {activeSection === 'map' && <InteractiveMapView user={user} />}
          {activeSection === 'uniforms' && <UniformsView user={user} />}
          {activeSection === 'vehicles' && <VehiclesView user={user} />}
          {activeSection === 'equipment' && <EquipmentView user={user} />}
          {activeSection === 'admin-applications' && isManager(user.permissionLevel) && (
            <RecruitmentView mode="manage-applications" />
          )}
          {activeSection === 'admin-recruitment-form' && isManager(user.permissionLevel) && (
            <RecruitmentView mode="manage-form" />
          )}
          {activeSection === 'admin-accounts' && user.permissionLevel === 'staff' && (
            <AdminAccountsView currentUser={user} />
          )}
          {activeSection === 'admin-audit' && isCommanderOrStaff(user.permissionLevel) && (
            <AuditLogsView />
          )}
          {activeSection === 'admin-settings' && user.permissionLevel === 'staff' && (
            <AdminSettingsView />
          )}
        </main>
      </div>
    </div>
  );
}
