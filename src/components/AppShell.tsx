import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Crown,
  FileCheck2,
  FolderOpen,
  GraduationCap,
  HardDrive,
  Home,
  Layers,
  Link2,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  Trash2,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { AdminNavKey, StudentNavKey, TeacherNavKey, UserRole } from '../types/lms';
import { AvatarBadge } from './AvatarBadge';
import { markNotificationRead } from '../services/firestoreService';

export type AnyNavKey = TeacherNavKey | AdminNavKey | StudentNavKey;

interface Props {
  activeNav: AnyNavKey;
  onSelectNav: (nav: AnyNavKey) => void;
  globalSearch: string;
  onGlobalSearchChange: (q: string) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

interface NavItem {
  key: AnyNavKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export const AppShell: React.FC<Props> = ({
  activeNav,
  onSelectNav,
  globalSearch,
  onGlobalSearchChange,
  darkMode,
  onToggleTheme,
  children,
}) => {
  const {
    profile,
    firebaseUser,
    activePortal,
    setActivePortal,
    isSuperAdmin,
    previewStudentEmail,
    setPreviewStudentEmail,
    logout,
  } = useAuth();
  const { students, classes, materials, submissions, messages, notifications } = useData();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);

  const pendingCorrectionsCount = useMemo(
    () =>
      submissions.filter(
        (s) => !s.deleted && ['submitted', 'in_review', 'resubmitted'].includes(s.status)
      ).length,
    [submissions]
  );

  const unreadMessagesCount = useMemo(
    () => messages.filter((m) => !m.read && m.senderUid !== firebaseUser?.uid).length,
    [messages, firebaseUser]
  );

  const unreadNotifs = useMemo(() => notifications.filter((n) => !n.read), [notifications]);

  const teacherItems: NavItem[] = [
    { key: 'dashboard', label: 'Dashboard', icon: Home },
    { key: 'students', label: 'Meus Alunos', icon: Users },
    { key: 'classes', label: 'Minhas Turmas', icon: Layers },
    { key: 'lessons', label: 'Aulas', icon: BookOpen },
    { key: 'materials', label: 'Materiais', icon: FolderOpen },
    { key: 'send_material', label: 'Enviar Material', icon: Send },
    { key: 'activities', label: 'Atividades', icon: FileCheck2 },
    { key: 'corrections', label: 'Correções', icon: CheckCheck, badge: pendingCorrectionsCount || undefined },
    { key: 'links', label: 'Links e Recursos', icon: Link2 },
    { key: 'assessments', label: 'Avaliações', icon: Award },
    { key: 'calendar', label: 'Calendário', icon: Calendar },
    { key: 'reports', label: 'Relatórios', icon: BarChart3 },
    { key: 'communication', label: 'Comunicação', icon: MessageSquare, badge: unreadMessagesCount || undefined },
    { key: 'finance', label: 'Financeiro', icon: CreditCard },
    { key: 'settings', label: 'Configurações', icon: Settings },
    { key: 'trash', label: 'Lixeira', icon: Trash2 },
  ];

  const adminItems: NavItem[] = [
    { key: 'admin_overview', label: 'Visão Geral', icon: Shield },
    { key: 'admin_users', label: 'Usuários & Papéis', icon: Users },
    { key: 'admin_lessons', label: 'Aulas & Agenda', icon: Calendar },
    { key: 'admin_subscriptions', label: 'Assinaturas e Planos', icon: Crown },
    { key: 'admin_storage', label: 'Armazenamento', icon: HardDrive },
    { key: 'admin_audit', label: 'Logs de Auditoria', icon: ShieldAlert },
    { key: 'admin_reports', label: 'Relatórios Gerais', icon: BarChart3 },
    { key: 'admin_settings', label: 'Config. Globais', icon: Settings },
  ];

  const studentItems: NavItem[] = [
    { key: 'student_home', label: 'Início', icon: Home },
    { key: 'student_profile', label: 'Meu Perfil', icon: UserCircle },
    { key: 'student_classes', label: 'Minhas Turmas', icon: Layers },
    { key: 'student_lessons', label: 'Minhas Aulas', icon: BookOpen },
    { key: 'student_materials', label: 'Materiais', icon: FolderOpen },
    { key: 'student_activities', label: 'Atividades', icon: FileCheck2 },
    { key: 'student_corrections', label: 'Minhas Correções', icon: CheckCheck },
    { key: 'student_assessments', label: 'Avaliações', icon: Award },
    { key: 'student_grades', label: 'Notas', icon: BarChart3 },
    { key: 'student_progress', label: 'Meu Progresso', icon: GraduationCap },
    { key: 'student_calendar', label: 'Calendário', icon: Calendar },
    { key: 'student_links', label: 'Links de Estudo', icon: Link2 },
    { key: 'student_messages', label: 'Mensagens', icon: MessageSquare },
  ];

  const navItems =
    activePortal === 'admin'
      ? adminItems
      : activePortal === 'student'
        ? studentItems
        : teacherItems;

  const handlePortalSwitch = (nextPortal: UserRole) => {
    setActivePortal(nextPortal);
    if (nextPortal === 'admin') onSelectNav('admin_overview');
    else if (nextPortal === 'student') {
      if (!previewStudentEmail && students.length > 0) {
        setPreviewStudentEmail(students[0].studentEmail);
      }
      onSelectNav('student_home');
    } else {
      onSelectNav('dashboard');
    }
  };

  const quickSearchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    const results: { type: string; title: string; subtitle: string; target: AnyNavKey }[] = [];
    students
      .filter((s) => !s.deleted && (s.fullName.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)))
      .slice(0, 3)
      .forEach((s) =>
        results.push({ type: 'Aluno', title: s.fullName, subtitle: `${s.cefrLevel} · ${s.course}`, target: 'students' })
      );
    classes
      .filter((c) => !c.deleted && c.name.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((c) =>
        results.push({ type: 'Turma', title: c.name, subtitle: c.schedule || c.cefrLevel, target: 'classes' })
      );
    materials
      .filter((m) => !m.deleted && (m.title.toLowerCase().includes(q) || m.fileName.toLowerCase().includes(q)))
      .slice(0, 3)
      .forEach((m) =>
        results.push({ type: 'Material', title: m.title, subtitle: `${m.fileType} · ${m.folder}`, target: 'materials' })
      );
    return results;
  }, [globalSearch, students, classes, materials]);

  const firstName = (profile?.displayName || firebaseUser?.displayName || 'Teacher').split(' ')[0];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 shrink-0">
        <button
          onClick={() =>
            onSelectNav(
              activePortal === 'admin'
                ? 'admin_overview'
                : activePortal === 'student'
                  ? 'student_home'
                  : 'dashboard'
            )
          }
          className="flex items-center gap-2.5 min-w-0 text-left"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-violet-600/25">
            <GraduationCap className="w-5 h-5" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                Teacher Hub <span className="text-violet-500">Pro</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {activePortal === 'admin'
                  ? 'Painel Administrativo'
                  : activePortal === 'student'
                    ? 'Portal do Aluno'
                    : 'Plataforma para Teachers'}
              </div>
            </div>
          )}
        </button>

        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Recolher menu lateral"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Portal Switcher for Admin */}
      {isSuperAdmin && !collapsed && (
        <div className="px-3 pt-3 pb-1">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#141933] border border-slate-200 dark:border-slate-800">
            {(['teacher', 'admin', 'student'] as UserRole[]).map((p) => (
              <button
                key={p}
                onClick={() => handlePortalSwitch(p)}
                className={`py-1.5 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  activePortal === p
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p === 'teacher' ? 'Teacher' : p === 'admin' ? 'Admin' : 'Aluno'}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.key;
          return (
            <button
              key={item.key}
              onClick={() => {
                onSelectNav(item.key);
                setMobileOpen(false);
              }}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-600/20'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#181E3A] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`px-2 py-0.5 text-[11px] font-bold rounded-full tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Plan Card */}
      {!collapsed && activePortal === 'teacher' && (
        <div className="p-3 shrink-0">
          <div className="rounded-2xl bg-gradient-to-br from-violet-600/20 via-indigo-600/15 to-slate-900/20 dark:from-[#261B52] dark:to-[#141933] border border-violet-500/25 p-3.5">
            <div className="flex items-center gap-2 text-amber-500 dark:text-amber-400 font-display text-xs font-bold">
              <Crown className="w-4 h-4 shrink-0" />
              <span>Meu Plano {profile?.plan === 'school' ? 'School' : 'Teacher Pro'}</span>
            </div>
            <ul className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
              <li>✓ Turmas ilimitadas</li>
              <li>✓ Alunos ilimitados</li>
              <li>✓ Armazenamento 100 GB</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B0E1D] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#101427] shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[256px]'
        }`}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#101427] h-full shadow-2xl z-10 flex flex-col">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              aria-label="Fechar menu"
            >
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#0E1225]/90 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <AvatarBadge name={profile?.displayName || 'Teacher'} photoUrl={profile?.photoUrl} size="sm" />
            <div className="min-w-0 hidden sm:block">
              <p className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate leading-tight">
                Olá, {activePortal === 'teacher' ? `Teacher ${firstName}` : firstName}!
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {activePortal === 'admin'
                  ? 'Controle operacional, assinaturas, segurança e auditoria.'
                  : activePortal === 'student'
                    ? 'Acompanhe suas aulas, materiais, atividades e evolução.'
                    : 'Seu centro de ensino, gestão e aprendizado em um só lugar.'}
              </p>
            </div>
          </div>

          {/* Global Search + Utilities */}
          <div className="flex items-center gap-2.5 sm:gap-3">
            {activePortal !== 'student' && (
              <div className="relative hidden md:block w-64 lg:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => onGlobalSearchChange(e.target.value)}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  placeholder="Buscar aluno, turma, material..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#161C38] border border-slate-200 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/50"
                />
                {searchFocused && quickSearchResults.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#151B34] shadow-xl py-1.5 z-50">
                    {quickSearchResults.map((res, idx) => (
                      <button
                        key={idx}
                        onMouseDown={() => {
                          onSelectNav(res.target);
                          setSearchFocused(false);
                        }}
                        className="w-full px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#1E2647] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{res.title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{res.subtitle}</p>
                        </div>
                        <span className="text-[11px] font-semibold text-violet-600 dark:text-violet-400 shrink-0">
                          {res.type}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Theme toggle */}
            <button
              onClick={onToggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151B34] text-slate-600 dark:text-slate-300 hover:border-violet-500/50 transition-colors"
              aria-label="Alternar modo claro/escuro"
              title={darkMode ? 'Modo Claro' : 'Modo Escuro'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151B34] text-slate-600 dark:text-slate-300 hover:border-violet-500/50 transition-colors"
                aria-label="Notificações"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifs.length > 9 ? '9+' : unreadNotifs.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141A33] shadow-2xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">Notificações</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {unreadNotifs.length} não lidas
                    </span>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="p-5 text-xs text-center text-slate-500 dark:text-slate-400">
                        Nenhuma notificação no momento.
                      </p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <button
                          key={n.id}
                          onClick={async () => {
                            if (!n.read) await markNotificationRead(n.id);
                            if (n.linkView) onSelectNav(n.linkView as AnyNavKey);
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#1B2242] transition-colors ${
                            !n.read ? 'bg-violet-50/60 dark:bg-violet-950/20' : ''
                          }`}
                        >
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Logout */}
            <button
              onClick={logout}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151B34] text-slate-600 dark:text-slate-300 hover:text-rose-500 hover:border-rose-500/40 transition-colors"
              aria-label="Sair da conta"
              title="Sair"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
