import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  FilePlus2,
  FolderUp,
  Layers,
  Link2,
  MessageSquare,
  PenLine,
  Plus,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createDailyTask,
  deleteDailyTask,
  initializeStarterWorkspace,
  updateDailyTask,
} from '../../services/firestoreService';
import { TeacherNavKey } from '../../types/lms';
import { AvatarBadge } from '../../components/AvatarBadge';
import { ClassCoverIllustration } from '../../components/ClassCoverIllustration';
import { formatDateBR } from '../../utils/security';

interface Props {
  onNavigate: (nav: TeacherNavKey) => void;
  onOpenStudentDetail: (studentId: string) => void;
  onOpenClassDetail: (classId: string) => void;
}

const SKILL_COLORS = ['#38bdf8', '#a855f7', '#fb923c', '#34d399', '#818cf8', '#f472b6', '#2dd4bf'];

export const TeacherDashboardView: React.FC<Props> = ({
  onNavigate,
  onOpenStudentDetail,
  onOpenClassDetail,
}) => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const { students, classes, lessons, materials, activities, submissions, links, tasks, loadingData } = useData();
  const { notify } = useToast();

  const [newTaskText, setNewTaskText] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [showAllSkills, setShowAllSkills] = useState(false);
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => new Date().getDate());

  const activeStudents = useMemo(() => students.filter((s) => !s.deleted && s.status === 'active'), [students]);
  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted && c.status === 'active'), [classes]);
  const activeMaterials = useMemo(() => materials.filter((m) => !m.deleted), [materials]);
  const pendingCorrections = useMemo(
    () => submissions.filter((s) => !s.deleted && ['submitted', 'in_review', 'resubmitted'].includes(s.status)),
    [submissions]
  );

  const avgProgress = useMemo(() => {
    if (activeStudents.length === 0) return 0;
    const sum = activeStudents.reduce((acc, s) => acc + (s.overallProgress || 0), 0);
    return Math.round(sum / activeStudents.length);
  }, [activeStudents]);

  const skillChartData = useMemo(() => {
    const base = [
      { key: 'listening', name: 'Listening' },
      { key: 'reading', name: 'Reading' },
      { key: 'speaking', name: 'Speaking' },
      { key: 'writing', name: 'Writing' },
      { key: 'grammar', name: 'Grammar' },
      { key: 'vocabulary', name: 'Vocabulary' },
      { key: 'pronunciation', name: 'Pronunciation' },
    ] as const;

    const subset = showAllSkills ? base : base.slice(0, 4);
    return subset.map((item) => {
      if (activeStudents.length === 0) return { name: item.name, value: 0 };
      const avg = Math.round(
        activeStudents.reduce((acc, st) => acc + (st.skills?.[item.key] ?? 0), 0) / activeStudents.length
      );
      return { name: item.name, value: avg };
    });
  }, [activeStudents, showAllSkills]);

  // Recent Activity Feed built strictly from real Firestore collections
  const recentFeed = useMemo(() => {
    const items: { id: string; title: string; subtitle: string; kind: 'correction' | 'material' | 'link' | 'activity'; nav: TeacherNavKey }[] = [];
    submissions
      .filter((s) => !s.deleted)
      .slice(0, 2)
      .forEach((s) =>
        items.push({
          id: s.id,
          title: s.activityTitle,
          subtitle: `${s.studentName} · ${s.status === 'corrected' || s.status === 'completed' ? 'Corrigido com anotações' : 'Aguardando correção'}`,
          kind: 'correction',
          nav: 'corrections',
        })
      );
    activeMaterials.slice(0, 2).forEach((m) =>
      items.push({
        id: m.id,
        title: `Material: ${m.title}`,
        subtitle: `${m.fileType} · Pasta ${m.folder}`,
        kind: 'material',
        nav: 'materials',
      })
    );
    links
      .filter((l) => !l.deleted)
      .slice(0, 1)
      .forEach((l) =>
        items.push({
          id: l.id,
          title: `Link: ${l.title}`,
          subtitle: `${l.collectionName} · ${l.targetLabel || 'Geral'}`,
          kind: 'link',
          nav: 'links',
        })
      );
    activities
      .filter((a) => !a.deleted)
      .slice(0, 2)
      .forEach((a) =>
        items.push({
          id: a.id,
          title: a.title,
          subtitle: `Prazo ${formatDateBR(a.dueDate)} · ${a.className || a.cefrLevel}`,
          kind: 'activity',
          nav: 'activities',
        })
      );
    return items.slice(0, 5);
  }, [submissions, activeMaterials, links, activities]);

  // Calendar grid math
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();
  const monthLabel = calendarDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const selectedIso = `${year}-${String(month + 1).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;

  const lessonsOnSelectedDay = useMemo(
    () => lessons.filter((l) => !l.deleted && l.date === selectedIso),
    [lessons, selectedIso]
  );

  const nextUpcomingLesson = useMemo(() => {
    const scheduled = lessons
      .filter((l) => !l.deleted && l.status === 'scheduled')
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    return lessonsOnSelectedDay[0] || scheduled[0] || null;
  }, [lessons, lessonsOnSelectedDay]);

  const lessonDaysInMonth = useMemo(() => {
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
    const set = new Set<number>();
    lessons
      .filter((l) => !l.deleted && l.date.startsWith(prefix))
      .forEach((l) => {
        const d = parseInt(l.date.slice(8, 10), 10);
        if (!Number.isNaN(d)) set.add(d);
      });
    return set;
  }, [lessons, year, month]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskText.trim() || !firebaseUser) return;
    try {
      await createDailyTask(firebaseUser.uid, newTaskText.trim());
      setNewTaskText('');
      notify('success', 'Tarefa adicionada', 'Salva na sua lista diária.');
    } catch {
      notify('error', 'Erro ao adicionar tarefa');
    }
  };

  const handleInitStarter = async () => {
    if (!firebaseUser) return;
    setSeeding(true);
    try {
      await initializeStarterWorkspace(
        firebaseUser.uid,
        profile?.displayName || firebaseUser.displayName || 'Teacher',
        firebaseUser.email || '',
        isSuperAdmin ? 'admin' : 'teacher'
      );
      notify('success', 'Workspace inicial criado', 'Turmas CEFR, alunos, aulas, materiais e redação foram gravados no banco.');
    } catch (err) {
      console.error(err);
      notify('error', 'Falha ao inicializar workspace', 'Verifique sua conexão e tente novamente.');
    } finally {
      setSeeding(false);
    }
  };

  const quickActions: { label: string; icon: React.ComponentType<{ className?: string }>; target: TeacherNavKey }[] = [
    { label: '+ Novo Aluno', icon: UserPlus, target: 'students' },
    { label: '+ Nova Turma', icon: Layers, target: 'classes' },
    { label: 'Enviar Material', icon: FolderUp, target: 'send_material' },
    { label: 'Criar Atividade', icon: FilePlus2, target: 'activities' },
    { label: 'Corrigir e Anotar', icon: PenLine, target: 'corrections' },
    { label: 'Adicionar Link', icon: Link2, target: 'links' },
    { label: 'Criar Avaliação', icon: Award, target: 'assessments' },
  ];

  const isEmptyWorkspace = !loadingData && students.length === 0 && classes.length === 0 && materials.length === 0;

  return (
    <div className="space-y-6">
      {/* Empty Workspace Banner (Offers 1-click real DB population) */}
      {isEmptyWorkspace && (
        <div className="rounded-2xl border border-violet-500/30 bg-gradient-to-r from-violet-600/15 via-indigo-600/10 to-blue-600/15 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Bem-vindo ao seu Teacher Hub Pro!
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Seu banco de dados está pronto e limpo. Cadastre seu primeiro aluno manualmente ou crie agora um conjunto
              inicial completo (turmas A1/B1/B2, alunos, aulas, redação para correção e links) salvo no Firestore.
            </p>
          </div>
          <button
            onClick={handleInitStarter}
            disabled={seeding}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Gravando no banco...' : 'Popular Workspace Inicial'}
          </button>
        </div>
      )}

      {/* Main 12-Column Responsive Layout matching Screenshot */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left/Center Main Area (9 cols on XL) */}
        <div className="xl:col-span-9 space-y-5">
          {/* 4 Primary KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              onClick={() => onNavigate('students')}
              className="text-left rounded-2xl p-4 bg-gradient-to-br from-violet-600/90 to-indigo-700/90 text-white border border-violet-400/20 shadow-lg hover:brightness-105 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-display text-2xl font-extrabold tabular-nums leading-none">
                    {activeStudents.length}
                  </div>
                  <div className="text-xs text-violet-100 mt-1">Alunos ativos</div>
                </div>
              </div>
            </button>

            <button
              onClick={() => onNavigate('classes')}
              className="text-left rounded-2xl p-4 bg-gradient-to-br from-blue-600/90 to-indigo-700/90 text-white border border-blue-400/20 shadow-lg hover:brightness-105 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-display text-2xl font-extrabold tabular-nums leading-none">
                    {activeClasses.length}
                  </div>
                  <div className="text-xs text-blue-100 mt-1">Turmas ativas</div>
                </div>
              </div>
            </button>

            <button
              onClick={() => onNavigate('materials')}
              className="text-left rounded-2xl p-4 bg-gradient-to-br from-indigo-600/90 to-slate-800 text-white border border-indigo-400/20 shadow-lg hover:brightness-105 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-display text-2xl font-extrabold tabular-nums leading-none">
                    {activeMaterials.length}
                  </div>
                  <div className="text-xs text-indigo-100 mt-1">Materiais na central</div>
                </div>
              </div>
            </button>

            <button
              onClick={() => onNavigate('reports')}
              className="text-left rounded-2xl p-4 bg-gradient-to-br from-emerald-600/90 to-teal-700/90 text-white border border-emerald-400/20 shadow-lg hover:brightness-105 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-display text-2xl font-extrabold tabular-nums leading-none">
                    {avgProgress}%
                  </div>
                  <div className="text-xs text-emerald-100 mt-1">
                    Média de progresso · {pendingCorrections.length} pendentes
                  </div>
                </div>
              </div>
            </button>
          </div>

          {/* 7 Quick Action Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  onClick={() => onNavigate(act.target)}
                  className="flex flex-col items-center justify-center gap-2 py-3.5 px-2 rounded-2xl border border-slate-200 dark:border-violet-500/20 bg-white dark:bg-[#161C38] hover:border-violet-500 dark:hover:bg-[#1E254B] text-slate-700 dark:text-slate-100 transition-all cursor-pointer"
                >
                  <Icon className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                  <span className="text-xs font-semibold text-center leading-tight">{act.label}</span>
                </button>
              );
            })}
          </div>

          {/* Middle Split: Minhas Turmas + Atividades Recentes */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Minhas Turmas */}
            <section className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#131830] p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Minhas Turmas</h2>
                <button
                  onClick={() => onNavigate('classes')}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  Ver todas →
                </button>
              </div>

              {activeClasses.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-slate-500 dark:text-slate-400">Nenhuma turma cadastrada ainda.</p>
                  <button
                    onClick={() => onNavigate('classes')}
                    className="mt-3 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                  >
                    + Criar primeira turma
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  {activeClasses.slice(0, 3).map((cls) => (
                    <button
                      key={cls.id}
                      onClick={() => onOpenClassDetail(cls.id)}
                      className="text-left group rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19203E] p-2.5 hover:border-violet-500/60 transition-all"
                    >
                      <ClassCoverIllustration theme={cls.coverTheme} cefrLevel={cls.cefrLevel} className="h-24 w-full" />
                      <div className="mt-2.5 px-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{cls.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {cls.studentIds?.length || 0} alunos · {cls.schedule || 'Sem horário'}
                        </p>
                        <div className="mt-2.5 flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500"
                              style={{ width: `${cls.progress || 0}%` }}
                            />
                          </div>
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            {cls.progress || 0}%
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Atividades Recentes */}
            <section className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#131830] p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Atividades Recentes</h2>
                <button
                  onClick={() => onNavigate('activities')}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  Ver todas →
                </button>
              </div>

              {recentFeed.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Suas correções, envios de materiais e quizzes aparecerão aqui.
                </p>
              ) : (
                <div className="space-y-3">
                  {recentFeed.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => onNavigate(item.nav)}
                      className="w-full text-left flex items-start gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-[#19203E] transition-colors"
                    >
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          item.kind === 'correction'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : item.kind === 'material'
                              ? 'bg-violet-500/15 text-violet-500'
                              : item.kind === 'link'
                                ? 'bg-sky-500/15 text-sky-500'
                                : 'bg-amber-500/15 text-amber-500'
                        }`}
                      >
                        {item.kind === 'correction' && <Check className="w-4 h-4" />}
                        {item.kind === 'material' && <FolderUp className="w-4 h-4" />}
                        {item.kind === 'link' && <Link2 className="w-4 h-4" />}
                        {item.kind === 'activity' && <FilePlus2 className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{item.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{item.subtitle}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Bottom Split: Desempenho dos Alunos Chart + Progresso por Aluno */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Desempenho dos Alunos */}
            <section className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#131830] p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Desempenho dos Alunos
                </h2>
                <button
                  onClick={() => setShowAllSkills((v) => !v)}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  {showAllSkills ? 'Ver 4 principais' : 'Ver 7 habilidades'}
                </button>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={skillChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#151B34',
                        borderColor: '#334155',
                        borderRadius: '12px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                      formatter={(value: unknown) => [`${value}%`, 'Média']}
                    />
                    <Bar dataKey="value" radius={[8, 8, 0, 0]} maxBarSize={44}>
                      {skillChartData.map((_, idx) => (
                        <Cell key={idx} fill={SKILL_COLORS[idx % SKILL_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Progresso por Aluno */}
            <section className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#131830] p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Progresso por Aluno</h2>
                <button
                  onClick={() => onNavigate('students')}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  Ver todos →
                </button>
              </div>

              {activeStudents.length === 0 ? (
                <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                  Cadastre alunos para acompanhar a evolução individual.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {activeStudents.slice(0, 4).map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-[#19203E] transition-colors"
                    >
                      <button
                        onClick={() => onOpenStudentDetail(st.id)}
                        className="flex items-center gap-3 flex-1 min-w-0 text-left"
                      >
                        <AvatarBadge name={st.fullName} photoUrl={st.photoUrl} size="md" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {st.fullName}{' '}
                              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                — {st.cefrLevel}
                              </span>
                            </p>
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                              {st.overallProgress}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500"
                              style={{ width: `${st.overallProgress}%` }}
                            />
                          </div>
                        </div>
                      </button>
                      <button
                        onClick={() => onNavigate('communication')}
                        className="p-2 rounded-lg text-slate-400 hover:text-violet-500 hover:bg-violet-500/10 transition-colors"
                        title={`Enviar mensagem para ${st.fullName}`}
                      >
                        <MessageSquare className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Right Sidebar Widgets (3 cols on XL) */}
        <div className="xl:col-span-3 space-y-5">
          {/* Calendário de Aulas */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#131830] p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-violet-500" />
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Calendário de Aulas</h2>
              </div>
              <button
                onClick={() => onNavigate('calendar')}
                className="text-[11px] font-semibold text-violet-600 dark:text-violet-400 hover:underline"
              >
                Abrir
              </button>
            </div>

            <div className="flex items-center justify-between mb-2">
              <button
                onClick={() => setCalendarDate(new Date(year, month - 1, 1))}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                aria-label="Mês anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-bold capitalize text-slate-800 dark:text-slate-100">{monthLabel}</span>
              <button
                onClick={() => setCalendarDate(new Date(year, month + 1, 1))}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                aria-label="Próximo mês"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 text-center text-[10px] font-semibold text-slate-400 mb-1">
              {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5 text-center text-xs tabular-nums">
              {Array.from({ length: firstWeekday }).map((_, i) => (
                <span key={`empty-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                const isSelected = day === selectedDay;
                const hasLesson = lessonDaysInMonth.has(day);
                return (
                  <button
                    key={day}
                    onClick={() => setSelectedDay(day)}
                    className={`relative h-7 rounded-lg text-xs font-medium transition-colors ${
                      isSelected
                        ? 'bg-violet-600 text-white font-bold'
                        : hasLesson
                          ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 font-semibold hover:bg-violet-500/25'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            {nextUpcomingLesson ? (
              <div className="mt-3 p-3 rounded-xl bg-violet-500/10 border border-violet-500/20">
                <p className="text-[11px] font-bold text-violet-600 dark:text-violet-300 tabular-nums">
                  {formatDateBR(nextUpcomingLesson.date)} – {nextUpcomingLesson.time}
                </p>
                <p className="text-xs font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                  {nextUpcomingLesson.title}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Turma: {nextUpcomingLesson.className || 'Individual'}
                </p>
              </div>
            ) : (
              <button
                onClick={() => onNavigate('lessons')}
                className="mt-3 w-full py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400 hover:border-violet-500 hover:text-violet-500 transition-colors"
              >
                + Agendar próxima aula
              </button>
            )}
          </section>

          {/* Tarefas do Dia (Firestore Persisted) */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#131830] p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-violet-500" />
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Tarefas do Dia</h2>
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {tasks.filter((t) => t.completed).length}/{tasks.length}
              </span>
            </div>

            <div className="space-y-2 max-h-44 overflow-y-auto">
              {tasks.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">Nenhuma tarefa registrada hoje.</p>
              ) : (
                tasks.map((task) => (
                  <div key={task.id} className="flex items-center justify-between gap-2 group">
                    <button
                      onClick={() => updateDailyTask(task.id, { completed: !task.completed })}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                    >
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          task.completed
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {task.completed && <Check className="w-3 h-3" />}
                      </span>
                      <span
                        className={`text-xs truncate ${
                          task.completed
                            ? 'line-through text-slate-400'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {task.title}
                      </span>
                    </button>
                    <button
                      onClick={() => deleteDailyTask(task.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-500 transition-opacity"
                      aria-label="Excluir tarefa"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleAddTask} className="mt-3 flex gap-1.5">
              <input
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                placeholder="Nova tarefa..."
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
              <button
                type="submit"
                className="p-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white shrink-0"
                aria-label="Adicionar tarefa"
              >
                <Plus className="w-4 h-4" />
              </button>
            </form>
          </section>

          {/* Atalhos Rápidos */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#131830] p-4">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white mb-3">Atalhos Rápidos</h2>
            <div className="grid grid-cols-4 gap-2">
              <a
                href="https://drive.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-1.5 p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] hover:bg-violet-500/15 transition-colors"
              >
                <span className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center font-bold text-xs">
                  GD
                </span>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Drive</span>
              </a>
              <a
                href="https://www.youtube.com"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-1.5 p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] hover:bg-violet-500/15 transition-colors"
              >
                <span className="w-8 h-8 rounded-lg bg-rose-500/15 text-rose-500 flex items-center justify-center font-bold text-xs">
                  YT
                </span>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">YouTube</span>
              </a>
              <a
                href="https://www.canva.com"
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-1.5 p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] hover:bg-violet-500/15 transition-colors"
              >
                <span className="w-8 h-8 rounded-lg bg-sky-500/15 text-sky-500 flex items-center justify-center font-bold text-xs">
                  Cv
                </span>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Canva</span>
              </a>
              <button
                onClick={() => onNavigate('links')}
                className="flex flex-col items-center gap-1.5 p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] hover:bg-violet-500/15 transition-colors"
              >
                <span className="w-8 h-8 rounded-lg bg-violet-500/15 text-violet-500 flex items-center justify-center">
                  <ExternalLink className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Links</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
