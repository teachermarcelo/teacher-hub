import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { DataProvider } from './contexts/DataContext';
import { ToastProvider } from './contexts/ToastContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { AnyNavKey, AppShell } from './components/AppShell';
import { TeacherDashboardView } from './modules/teacher/TeacherDashboardView';
import { StudentsModule } from './modules/teacher/StudentsModule';
import { ClassesModule } from './modules/teacher/ClassesModule';
import { MaterialsModule } from './modules/teacher/MaterialsModule';
import { CorrectionsModule } from './modules/teacher/CorrectionsModule';
import { LinksModule } from './modules/teacher/LinksModule';
import { ActivitiesModule } from './modules/teacher/ActivitiesModule';
import {
  CommunicationModule,
  FinanceModule,
  LessonsCalendarModule,
  ReportsModule,
  TeacherSettingsModule,
  TrashModule,
} from './modules/teacher/OperationsModules';
import { AdminPortal } from './modules/admin/AdminPortal';
import { StudentPortal } from './modules/student/StudentPortal';
import { AdminNavKey, StudentNavKey, TeacherNavKey } from './types/lms';

const WorkspaceRouter: React.FC<{ darkMode: boolean; onToggleTheme: () => void }> = ({
  darkMode,
  onToggleTheme,
}) => {
  const { firebaseUser, profile, loading, activePortal } = useAuth();
  const [activeNav, setActiveNav] = useState<AnyNavKey>('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');
  const [focusedStudentId, setFocusedStudentId] = useState<string | null>(null);
  const [focusedClassId, setFocusedClassId] = useState<string | null>(null);

  useEffect(() => {
    if (activePortal === 'admin' && !activeNav.startsWith('admin_')) {
      setActiveNav('admin_overview');
    } else if (activePortal === 'student' && !activeNav.startsWith('student_')) {
      setActiveNav('student_home');
    } else if (
      activePortal === 'teacher' &&
      (activeNav.startsWith('admin_') || activeNav.startsWith('student_'))
    ) {
      setActiveNav('dashboard');
    }
  }, [activePortal, activeNav]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B0E1D]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-3 border-violet-600 border-t-transparent animate-spin" />
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Carregando Teacher Hub Pro...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <LoginScreen darkMode={darkMode} onToggleTheme={onToggleTheme} />;
  }

  if (profile?.status === 'blocked') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B0E1D] p-6">
        <div className="max-w-md rounded-2xl border border-rose-500/30 bg-white dark:bg-[#141933] p-6 text-center space-y-3">
          <h1 className="font-display text-lg font-bold text-rose-500">Conta suspensa</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Seu acesso está temporariamente bloqueado pelo administrador da plataforma.
          </p>
        </div>
      </div>
    );
  }

  const renderContent = () => {
    if (activePortal === 'admin') {
      return (
        <AdminPortal
          activeView={activeNav as AdminNavKey}
          onNavigate={(nav) => setActiveNav(nav)}
        />
      );
    }
    if (activePortal === 'student') {
      return (
        <StudentPortal
          activeView={activeNav as StudentNavKey}
          onNavigate={(nav) => setActiveNav(nav)}
        />
      );
    }

    switch (activeNav as TeacherNavKey) {
      case 'dashboard':
        return (
          <TeacherDashboardView
            onNavigate={(nav) => setActiveNav(nav)}
            onOpenStudentDetail={(id) => {
              setFocusedStudentId(id);
              setActiveNav('students');
            }}
            onOpenClassDetail={(id) => {
              setFocusedClassId(id);
              setActiveNav('classes');
            }}
          />
        );
      case 'students':
        return (
          <StudentsModule
            initialStudentId={focusedStudentId}
            onClearInitial={() => setFocusedStudentId(null)}
            globalSearch={globalSearch}
          />
        );
      case 'classes':
        return (
          <ClassesModule
            initialClassId={focusedClassId}
            onClearInitial={() => setFocusedClassId(null)}
          />
        );
      case 'lessons':
        return <LessonsCalendarModule viewMode="lessons" />;
      case 'calendar':
        return <LessonsCalendarModule viewMode="calendar" />;
      case 'materials':
        return <MaterialsModule initialMode="library" />;
      case 'send_material':
        return <MaterialsModule initialMode="send" />;
      case 'activities':
        return <ActivitiesModule mode="activities" />;
      case 'assessments':
        return <ActivitiesModule mode="assessments" />;
      case 'corrections':
        return <CorrectionsModule />;
      case 'links':
        return <LinksModule />;
      case 'reports':
        return <ReportsModule />;
      case 'communication':
        return <CommunicationModule />;
      case 'finance':
        return <FinanceModule />;
      case 'settings':
        return <TeacherSettingsModule />;
      case 'trash':
        return <TrashModule />;
      default:
        return (
          <TeacherDashboardView
            onNavigate={(nav) => setActiveNav(nav)}
            onOpenStudentDetail={(id) => {
              setFocusedStudentId(id);
              setActiveNav('students');
            }}
            onOpenClassDetail={(id) => {
              setFocusedClassId(id);
              setActiveNav('classes');
            }}
          />
        );
    }
  };

  return (
    <AppShell
      activeNav={activeNav}
      onSelectNav={(nav) => {
        setFocusedStudentId(null);
        setFocusedClassId(null);
        setActiveNav(nav);
      }}
      globalSearch={globalSearch}
      onGlobalSearchChange={setGlobalSearch}
      darkMode={darkMode}
      onToggleTheme={onToggleTheme}
    >
      {renderContent()}
    </AppShell>
  );
};

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('thp_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('thp_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage restriction
    }
  }, [darkMode]);

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <DataProvider>
            <WorkspaceRouter darkMode={darkMode} onToggleTheme={() => setDarkMode((d) => !d)} />
          </DataProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
