import React, { useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  FileCheck2,
  FolderOpen,
  Link2,
  List,
  MessageSquare,
  Plus,
  Printer,
  Repeat,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createFinancialRecord,
  createLesson,
  createMaterial,
  createNotification,
  createRecurringLessons,
  createResourceLink,
  permanentDeleteRecord,
  saveSettings,
  sendMessage,
  updateActivity,
  updateClassRoom,
  updateFinancialRecord,
  updateLesson,
  updateMaterial,
  updateMaterialFolder,
  updateResourceLink,
  updateStudent,
  uploadFileToStorage,
} from '../../services/firestoreService';
import { FinancialRecord, LessonRecord } from '../../types/lms';
import { AvatarBadge } from '../../components/AvatarBadge';
import { exportToCsv, formatCurrencyBRL, formatDateBR, sanitizeUrl } from '../../utils/security';

const WEEKDAYS = [
  { idx: 0, label: 'Dom' },
  { idx: 1, label: 'Seg' },
  { idx: 2, label: 'Ter' },
  { idx: 3, label: 'Qua' },
  { idx: 4, label: 'Qui' },
  { idx: 5, label: 'Sex' },
  { idx: 6, label: 'Sáb' },
];
const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

// ==================== 1. LESSONS & CALENDAR ====================
export const LessonsCalendarModule: React.FC<{
  viewMode: 'lessons' | 'calendar';
  adminMode?: boolean;
}> = ({ viewMode, adminMode = false }) => {
  const { firebaseUser, isSuperAdmin } = useAuth();
  const { lessons, classes, students, materials, links, activities, profiles } = useData();
  const { notify, confirmAction } = useToast();
  const role = isSuperAdmin || adminMode ? 'admin' : 'teacher';

  const [displayMode, setDisplayMode] = useState<'list' | 'calendar'>(
    viewMode === 'calendar' ? 'calendar' : 'list'
  );
  const [filterClassId, setFilterClassId] = useState('all');
  const [filterType, setFilterType] = useState<'all' | 'single' | 'weekly_fixed' | 'scheduled_program'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | LessonRecord['status']>('all');

  // Interactive Monthly Calendar state
  const today = new Date();
  const [calYear, setCalYear] = useState(today.getFullYear());
  const [calMonth, setCalMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LessonRecord | null>(null);
  const [attendanceLesson, setAttendanceLesson] = useState<LessonRecord | null>(null);
  const [saving, setSaving] = useState(false);

  // Inline quick link + quick material upload inside lesson modal
  const [quickLinkOpen, setQuickLinkOpen] = useState(false);
  const [quickLinkTitle, setQuickLinkTitle] = useState('');
  const [quickLinkUrl, setQuickLinkUrl] = useState('');
  const [uploadingQuickMat, setUploadingQuickMat] = useState(false);
  const quickMatRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState({
    teacherId: firebaseUser?.uid || '',
    title: '',
    classId: '',
    date: new Date().toISOString().slice(0, 10),
    time: '19:00',
    durationMin: 60,
    topic: '',
    meetingUrl: '',
    notes: '',
    scheduleType: 'single' as 'single' | 'weekly_fixed' | 'scheduled_program',
    recurrenceDays: [1, 3] as number[],
    weeksCount: 4,
    materialIds: [] as string[],
    linkIds: [] as string[],
    activityIds: [] as string[],
    status: 'scheduled' as LessonRecord['status'],
  });

  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted), [classes]);
  const activeMaterials = useMemo(() => materials.filter((m) => !m.deleted && m.status === 'active'), [materials]);
  const activeLinks = useMemo(() => links.filter((l) => !l.deleted && l.status === 'active'), [links]);
  const activeActivities = useMemo(() => activities.filter((a) => !a.deleted), [activities]);
  const teacherProfiles = useMemo(
    () => profiles.filter((p) => p.role === 'teacher' || p.role === 'admin'),
    [profiles]
  );

  const activeLessons = useMemo(
    () =>
      lessons
        .filter((l) => !l.deleted)
        .filter((l) => (filterClassId === 'all' ? true : l.classId === filterClassId))
        .filter((l) => (filterType === 'all' ? true : (l.scheduleType || 'single') === filterType))
        .filter((l) => (filterStatus === 'all' ? true : l.status === filterStatus))
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)),
    [lessons, filterClassId, filterType, filterStatus]
  );

  const visibleLessons = useMemo(
    () => (selectedDate && displayMode === 'calendar' ? activeLessons.filter((l) => l.date === selectedDate) : activeLessons),
    [activeLessons, selectedDate, displayMode]
  );

  // Build calendar grid cells for (calYear, calMonth)
  const calendarDays = useMemo(() => {
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const totalDays = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: { iso: string | null; day: number | null; lessons: LessonRecord[] }[] = [];
    for (let i = 0; i < firstDay; i++) cells.push({ iso: null, day: null, lessons: [] });
    for (let d = 1; d <= totalDays; d++) {
      const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        iso,
        day: d,
        lessons: activeLessons.filter((l) => l.date === iso),
      });
    }
    return cells;
  }, [calYear, calMonth, activeLessons]);

  const openCreate = (presetDate?: string) => {
    setEditing(null);
    setQuickLinkOpen(false);
    setQuickLinkTitle('');
    setQuickLinkUrl('');
    setForm({
      teacherId: firebaseUser?.uid || '',
      title: '',
      classId: activeClasses[0]?.id || '',
      date: presetDate || new Date().toISOString().slice(0, 10),
      time: '19:00',
      durationMin: 60,
      topic: '',
      meetingUrl: '',
      notes: '',
      scheduleType: 'single',
      recurrenceDays: [1, 3],
      weeksCount: 4,
      materialIds: [],
      linkIds: [],
      activityIds: [],
      status: 'scheduled',
    });
    setModalOpen(true);
  };

  const openEdit = (l: LessonRecord) => {
    setEditing(l);
    setQuickLinkOpen(false);
    setForm({
      teacherId: l.teacherId || firebaseUser?.uid || '',
      title: l.title,
      classId: l.classId || '',
      date: l.date,
      time: l.time,
      durationMin: l.durationMin || 60,
      topic: l.topic || '',
      meetingUrl: l.meetingUrl || '',
      notes: l.notes || '',
      scheduleType: l.scheduleType || 'single',
      recurrenceDays: l.recurrenceDays || [1, 3],
      weeksCount: 4,
      materialIds: l.materialIds || [],
      linkIds: l.linkIds || [],
      activityIds: l.activityIds || [],
      status: l.status,
    });
    setModalOpen(true);
  };

  const handleDuplicateLesson = async (l: LessonRecord) => {
    if (!firebaseUser) return;
    await createLesson(
      l.teacherId || firebaseUser.uid,
      {
        classId: l.classId || '',
        className: l.className || 'Individual',
        title: `${l.title} (Cópia)`,
        date: l.date,
        time: l.time,
        durationMin: l.durationMin || 60,
        topic: l.topic || '',
        meetingUrl: l.meetingUrl || '',
        notes: l.notes || '',
        scheduleType: l.scheduleType || 'single',
        recurrenceDays: l.recurrenceDays || [],
        seriesId: '',
        materialIds: l.materialIds || [],
        linkIds: l.linkIds || [],
        activityIds: l.activityIds || [],
        studentEmails: l.studentEmails || [],
        presentStudentIds: [],
        status: 'scheduled',
      },
      role
    );
    notify('success', 'Aula duplicada');
  };

  const handleQuickAddLink = async () => {
    if (!firebaseUser || !quickLinkTitle.trim() || !quickLinkUrl.trim()) return;
    const safe = sanitizeUrl(quickLinkUrl);
    if (!safe) {
      notify('error', 'URL inválida. Use http:// ou https://');
      return;
    }
    const cls = activeClasses.find((c) => c.id === form.classId);
    const id = await createResourceLink(
      form.teacherId || firebaseUser.uid,
      {
        collectionName: cls?.name || 'Aulas',
        folder: cls?.name || 'Aulas',
        title: quickLinkTitle.trim(),
        url: safe,
        description: `Anexado à aula "${form.title || 'Nova Aula'}".`,
        category: 'Aula',
        icon: 'globe',
        classId: cls?.id || '',
        className: cls?.name || '',
        assignedClassIds: cls ? [cls.id] : [],
        targetLabel: cls ? `Turma ${cls.name}` : 'Todos os alunos',
        studentEmails: cls?.studentEmails || [],
        orderIndex: activeLinks.length + 1,
        status: 'active',
      },
      role
    );
    setForm((prev) => ({ ...prev, linkIds: [...prev.linkIds, id] }));
    setQuickLinkTitle('');
    setQuickLinkUrl('');
    setQuickLinkOpen(false);
    notify('success', 'Link criado e conectado à aula');
  };

  const handleQuickUploadMaterial = async (files: FileList | null) => {
    if (!firebaseUser || !files || files.length === 0) return;
    setUploadingQuickMat(true);
    const cls = activeClasses.find((c) => c.id === form.classId);
    const createdIds: string[] = [];
    try {
      for (const file of Array.from(files)) {
        const ext = (file.name.split('.').pop() || 'PDF').toUpperCase();
        const normalizedExt = ext === 'JPEG' ? 'JPG' : ext;
        const { storageUrl, inlinePreview } = await uploadFileToStorage(file, `materials/${firebaseUser.uid}`);
        const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        const id = await createMaterial(
          form.teacherId || firebaseUser.uid,
          {
            title: baseTitle,
            description: `Anexado à aula "${form.title || 'Nova Aula'}".`,
            fileName: file.name,
            fileType: normalizedExt,
            fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
            folder: cls?.name || 'Aulas',
            category: 'Apostila',
            version: 1,
            storageUrl,
            inlinePreview,
            accessLevel: 'class',
            assignedClassIds: cls ? [cls.id] : [],
            assignedStudentIds: cls ? cls.studentIds || [] : [],
            studentEmails: cls ? cls.studentEmails || [] : [],
            status: 'active',
          },
          role
        );
        createdIds.push(id);
      }
      if (createdIds.length > 0) {
        setForm((prev) => ({ ...prev, materialIds: Array.from(new Set([...prev.materialIds, ...createdIds])) }));
        notify('success', `${createdIds.length} material(is) enviado(s) e conectado(s) à aula`);
      }
    } catch {
      notify('error', 'Falha ao enviar material');
    } finally {
      setUploadingQuickMat(false);
      if (quickMatRef.current) quickMatRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !form.title.trim()) return;
    const cls = activeClasses.find((c) => c.id === form.classId);
    const ownerUid = adminMode && form.teacherId ? form.teacherId : firebaseUser.uid;
    const safeMeet = form.meetingUrl ? sanitizeUrl(form.meetingUrl) || '' : '';
    const studentEmails = cls?.studentEmails || editing?.studentEmails || [];

    setSaving(true);
    try {
      // Sync student access on attached materials and links so students can open them
      if (cls && studentEmails.length > 0) {
        for (const mid of form.materialIds) {
          const mat = activeMaterials.find((m) => m.id === mid);
          if (mat) {
            const mergedEmails = Array.from(new Set([...(mat.studentEmails || []), ...studentEmails]));
            const mergedClasses = Array.from(new Set([...(mat.assignedClassIds || []), cls.id]));
            await updateMaterial(mat.id, { studentEmails: mergedEmails, assignedClassIds: mergedClasses }, role);
          }
        }
        for (const lid of form.linkIds) {
          const lnk = activeLinks.find((l) => l.id === lid);
          if (lnk) {
            const mergedEmails = Array.from(new Set([...(lnk.studentEmails || []), ...studentEmails]));
            const mergedClasses = Array.from(new Set([...(lnk.assignedClassIds || []), cls.id]));
            await updateResourceLink(lnk.id, { studentEmails: mergedEmails, assignedClassIds: mergedClasses }, role);
          }
        }
      }

      if (editing) {
        await updateLesson(
          editing.id,
          {
            classId: form.classId,
            className: cls?.name || 'Individual',
            title: form.title,
            date: form.date,
            time: form.time,
            durationMin: form.durationMin,
            topic: form.topic,
            meetingUrl: safeMeet,
            notes: form.notes,
            scheduleType: form.scheduleType,
            recurrenceDays: form.recurrenceDays,
            materialIds: form.materialIds,
            linkIds: form.linkIds,
            activityIds: form.activityIds,
            studentEmails,
            status: form.status,
          },
          role
        );
        notify('success', 'Aula atualizada');
      } else if (form.scheduleType === 'weekly_fixed') {
        const ids = await createRecurringLessons(
          ownerUid,
          {
            classId: form.classId,
            className: cls?.name || 'Individual',
            title: form.title,
            date: form.date,
            time: form.time,
            durationMin: form.durationMin,
            topic: form.topic,
            meetingUrl: safeMeet,
            notes: form.notes,
            scheduleType: 'weekly_fixed',
            materialIds: form.materialIds,
            linkIds: form.linkIds,
            activityIds: form.activityIds,
            studentEmails,
            presentStudentIds: [],
            status: form.status,
          },
          form.recurrenceDays,
          form.weeksCount,
          role
        );
        notify('success', `Série semanal fixa criada (${ids.length} aulas)`, 'Todos os materiais e links conectados foram sincronizados.');
      } else {
        await createLesson(
          ownerUid,
          {
            classId: form.classId,
            className: cls?.name || 'Individual',
            title: form.title,
            date: form.date,
            time: form.time,
            durationMin: form.durationMin,
            topic: form.topic,
            meetingUrl: safeMeet,
            notes: form.notes,
            scheduleType: form.scheduleType,
            recurrenceDays: [],
            seriesId: '',
            materialIds: form.materialIds,
            linkIds: form.linkIds,
            activityIds: form.activityIds,
            studentEmails,
            presentStudentIds: [],
            status: form.status,
          },
          role
        );
        notify(
          'success',
          form.scheduleType === 'scheduled_program' ? 'Aula programada salva' : 'Aula agendada no calendário'
        );
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Erro ao salvar aula');
    } finally {
      setSaving(false);
    }
  };

  const togglePresence = async (lesson: LessonRecord, studentId: string) => {
    const present = lesson.presentStudentIds || [];
    const next = present.includes(studentId) ? present.filter((id) => id !== studentId) : [...present, studentId];
    await updateLesson(lesson.id, { presentStudentIds: next }, role);
    setAttendanceLesson({ ...lesson, presentStudentIds: next });
  };

  const handleRemoveLesson = async (l: LessonRecord) => {
    const sameSeries = l.seriesId ? lessons.filter((x) => !x.deleted && x.seriesId === l.seriesId) : [];
    const ok = await confirmAction({
      title: 'Mover aula para Lixeira?',
      message:
        sameSeries.length > 1
          ? `Esta aula faz parte de uma série semanal (${sameSeries.length} aulas). Confirmar remoção desta aula?`
          : `Confirmar remoção de "${l.title}"?`,
      confirmLabel: 'Remover esta aula',
      danger: true,
    });
    if (!ok) return;
    await updateLesson(l.id, { deleted: true }, role);
    notify('success', 'Aula movida para Lixeira');
  };

  const handleRemoveSeries = async (seriesId: string) => {
    const sameSeries = lessons.filter((x) => !x.deleted && x.seriesId === seriesId);
    const ok = await confirmAction({
      title: `Remover toda a série semanal (${sameSeries.length} aulas)?`,
      message: 'Todas as aulas desta recorrência irão para a Lixeira e poderão ser restauradas depois.',
      confirmLabel: `Remover ${sameSeries.length} aulas`,
      danger: true,
    });
    if (!ok) return;
    for (const item of sameSeries) {
      await updateLesson(item.id, { deleted: true }, role);
    }
    notify('success', `${sameSeries.length} aulas da série movidas para Lixeira`);
  };

  const getScheduleBadge = (type?: LessonRecord['scheduleType']) => {
    if (type === 'weekly_fixed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-500 text-[10px] font-bold">
          <Repeat className="w-3 h-3" /> Semanal Fixa
        </span>
      );
    }
    if (type === 'scheduled_program') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-500 text-[10px] font-bold">
          <Sparkles className="w-3 h-3" /> Programada
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-500/15 text-slate-500 text-[10px] font-bold">
        Avulsa
      </span>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {adminMode
              ? 'Admin — Gestão Global de Aulas & Agenda'
              : displayMode === 'calendar'
                ? 'Calendário Interativo de Aulas'
                : 'Gestão de Aulas, Recorrência e Chamada'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Crie aulas semanais fixas, programadas ou avulsas conectadas diretamente aos materiais, links e atividades da plataforma.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#131830] border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setDisplayMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                displayMode === 'list' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="w-3.5 h-3.5" /> Lista
            </button>
            <button
              onClick={() => setDisplayMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                displayMode === 'calendar' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <CalendarIcon className="w-3.5 h-3.5" /> Calendário
            </button>
          </div>

          <button
            onClick={() => openCreate(selectedDate || undefined)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold shadow-md shadow-violet-600/20"
          >
            <Plus className="w-4 h-4" /> Criar Aula
          </button>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          value={filterClassId}
          onChange={(e) => setFilterClassId(e.target.value)}
          className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
        >
          <option value="all">Todas as turmas</option>
          {activeClasses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>

        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value as typeof filterType)}
          className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
        >
          <option value="all">Todos os tipos</option>
          <option value="weekly_fixed">Semanal Fixa</option>
          <option value="scheduled_program">Programada</option>
          <option value="single">Avulsa</option>
        </select>

        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}
          className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
        >
          <option value="all">Todos status</option>
          <option value="scheduled">Agendadas</option>
          <option value="completed">Realizadas</option>
          <option value="cancelled">Canceladas</option>
        </select>

        {selectedDate && displayMode === 'calendar' && (
          <button
            onClick={() => setSelectedDate(null)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-violet-600/15 text-violet-500 text-xs font-semibold"
          >
            Dia {formatDateBR(selectedDate)} <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Interactive Monthly Calendar View */}
      {displayMode === 'calendar' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <button
              onClick={() => {
                if (calMonth === 0) {
                  setCalMonth(11);
                  setCalYear((y) => y - 1);
                } else setCalMonth((m) => m - 1);
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#19203E]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="font-display text-base font-bold">
              {MONTH_NAMES[calMonth]} {calYear}
            </h2>
            <button
              onClick={() => {
                if (calMonth === 11) {
                  setCalMonth(0);
                  setCalYear((y) => y + 1);
                } else setCalMonth((m) => m + 1);
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#19203E]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-500">
            {WEEKDAYS.map((w) => (
              <div key={w.idx} className="py-1">{w.label}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((cell, idx) => {
              if (!cell.iso) return <div key={`empty-${idx}`} className="h-20 rounded-xl bg-slate-50/40 dark:bg-[#0F1429]/40" />;
              const isSelected = selectedDate === cell.iso;
              const isToday = cell.iso === new Date().toISOString().slice(0, 10);
              return (
                <button
                  key={cell.iso}
                  onClick={() => setSelectedDate(isSelected ? null : cell.iso)}
                  className={`h-20 p-1.5 rounded-xl border text-left flex flex-col justify-between transition-colors ${
                    isSelected
                      ? 'border-violet-500 bg-violet-500/15'
                      : isToday
                        ? 'border-sky-500/50 bg-sky-500/5'
                        : 'border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161C38]/70 hover:border-violet-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-bold tabular-nums ${isToday ? 'text-sky-500' : ''}`}>{cell.day}</span>
                    {cell.lessons.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-violet-600 text-white text-[9px] font-bold tabular-nums">
                        {cell.lessons.length}
                      </span>
                    )}
                  </div>
                  <div className="space-y-0.5 overflow-hidden">
                    {cell.lessons.slice(0, 2).map((l) => (
                      <p key={l.id} className="text-[10px] truncate text-violet-600 dark:text-violet-300 font-medium">
                        {l.time} {l.title}
                      </p>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Lessons List */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] divide-y divide-slate-100 dark:divide-slate-800">
        {visibleLessons.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-slate-500">Nenhuma aula encontrada com os filtros atuais.</p>
            <button
              onClick={() => openCreate(selectedDate || undefined)}
              className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
            >
              + Criar Aula {selectedDate ? `em ${formatDateBR(selectedDate)}` : ''}
            </button>
          </div>
        ) : (
          visibleLessons.map((l) => {
            const attachedMats = activeMaterials.filter((m) => (l.materialIds || []).includes(m.id));
            const attachedLinks = activeLinks.filter((lnk) => (l.linkIds || []).includes(lnk.id));
            const attachedActs = activeActivities.filter((a) => (l.activityIds || []).includes(a.id));
            const teacherName = profiles.find((p) => p.uid === l.teacherId)?.displayName;

            return (
              <div key={l.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-4 min-w-0">
                  <div className="px-3 py-2 rounded-xl bg-violet-600/15 text-violet-600 dark:text-violet-300 text-center shrink-0">
                    <div className="text-xs font-bold tabular-nums">{formatDateBR(l.date)}</div>
                    <div className="text-sm font-extrabold tabular-nums">{l.time}</div>
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold truncate">{l.title}</p>
                      {getScheduleBadge(l.scheduleType)}
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          l.status === 'completed'
                            ? 'text-emerald-500'
                            : l.status === 'cancelled'
                              ? 'text-rose-500'
                              : 'text-amber-500'
                        }`}
                      >
                        {l.status === 'completed' ? 'Realizada' : l.status === 'cancelled' ? 'Cancelada' : 'Agendada'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {l.className || 'Individual'} · {l.durationMin} min · {l.topic || 'Sem tópico'}
                      {adminMode && teacherName ? ` · Prof. ${teacherName}` : ''}
                    </p>
                    {(attachedMats.length > 0 || attachedLinks.length > 0 || attachedActs.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {attachedMats.map((m) => (
                          <span key={m.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/10 text-violet-500 text-[11px] font-medium">
                            <FolderOpen className="w-3 h-3" /> {m.title}
                          </span>
                        ))}
                        {attachedLinks.map((lnk) => (
                          <a
                            key={lnk.id}
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-500 text-[11px] font-medium hover:underline"
                          >
                            <Link2 className="w-3 h-3" /> {lnk.title}
                          </a>
                        ))}
                        {attachedActs.map((act) => (
                          <span key={act.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-500 text-[11px] font-medium">
                            <FileCheck2 className="w-3 h-3" /> {act.title}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {l.meetingUrl && (
                    <a
                      href={l.meetingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600/15 text-blue-500 text-xs font-semibold"
                    >
                      Sala <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    onClick={() => setAttendanceLesson(l)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/15 text-emerald-500 text-xs font-semibold"
                  >
                    <UserCheck className="w-3.5 h-3.5" /> Chamada ({l.presentStudentIds?.length || 0})
                  </button>
                  <button onClick={() => handleDuplicateLesson(l)} className="p-1.5 text-slate-400 hover:text-sky-500" title="Duplicar">
                    <Copy className="w-4 h-4" />
                  </button>
                  <button onClick={() => openEdit(l)} className="p-1.5 text-slate-400 hover:text-blue-500" title="Editar">
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleRemoveLesson(l)} className="p-1.5 text-slate-400 hover:text-rose-500" title="Remover aula">
                    <Trash2 className="w-4 h-4" />
                  </button>
                  {l.seriesId && (
                    <button
                      onClick={() => handleRemoveSeries(l.seriesId!)}
                      className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-rose-500/10 text-rose-500 hover:bg-rose-500/20"
                      title="Remover toda a série semanal"
                    >
                      Remover série
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Attendance Modal */}
      {attendanceLesson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Lista de Frequência — {attendanceLesson.title}</h3>
              <button onClick={() => setAttendanceLesson(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {students
                .filter((s) => !s.deleted && (!attendanceLesson.classId || (s.classIds || []).includes(attendanceLesson.classId)))
                .map((st) => {
                  const present = (attendanceLesson.presentStudentIds || []).includes(st.id);
                  return (
                    <label key={st.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#19203E] cursor-pointer">
                      <span className="text-xs font-semibold">{st.fullName}</span>
                      <input
                        type="checkbox"
                        checked={present}
                        onChange={() => togglePresence(attendanceLesson, st.id)}
                        className="accent-emerald-500 w-4 h-4"
                      />
                    </label>
                  );
                })}
            </div>
            <button
              onClick={() => {
                setAttendanceLesson(null);
                notify('success', 'Frequência salva no banco');
              }}
              className="w-full py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
            >
              Concluir Chamada
            </button>
          </div>
        </div>
      )}

      {/* Create / Edit Lesson Modal with Recurrence & Full Platform Resource Connections */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">
                {editing ? 'Editar Aula' : adminMode ? 'Criar Aula (Admin)' : 'Criar / Programar Nova Aula'}
              </h2>
              <button onClick={() => setModalOpen(false)}><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Schedule Type Selector */}
              <div>
                <label className="text-xs font-semibold block mb-1.5">Modalidade de Agendamento</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { k: 'single', label: 'Agendamento Único', desc: 'Data e hora avulsa' },
                    { k: 'weekly_fixed', label: 'Semanal Fixa', desc: 'Repete toda semana' },
                    { k: 'scheduled_program', label: 'Aula Programada', desc: 'Trilha / cronograma' },
                  ].map((opt) => (
                    <button
                      type="button"
                      key={opt.k}
                      disabled={Boolean(editing && opt.k === 'weekly_fixed' && editing.scheduleType !== 'weekly_fixed')}
                      onClick={() => setForm({ ...form, scheduleType: opt.k as typeof form.scheduleType })}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        form.scheduleType === opt.k
                          ? 'bg-violet-600 text-white border-violet-600'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#19203E]'
                      }`}
                    >
                      <p className="text-xs font-bold">{opt.label}</p>
                      <p className={`text-[10px] ${form.scheduleType === opt.k ? 'text-violet-100' : 'text-slate-500'}`}>
                        {opt.desc}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Weekly Fixed Recurrence Controls */}
              {!editing && form.scheduleType === 'weekly_fixed' && (
                <div className="p-3.5 rounded-xl bg-violet-500/10 border border-violet-500/25 space-y-2.5">
                  <p className="text-xs font-bold text-violet-500 flex items-center gap-1.5">
                    <Repeat className="w-4 h-4" /> Recorrência Semanal Fixa
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((d) => {
                      const active = form.recurrenceDays.includes(d.idx);
                      return (
                        <button
                          type="button"
                          key={d.idx}
                          onClick={() =>
                            setForm({
                              ...form,
                              recurrenceDays: active
                                ? form.recurrenceDays.filter((x) => x !== d.idx)
                                : [...form.recurrenceDays, d.idx],
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                            active ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span>Gerar automaticamente por</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={form.weeksCount}
                      onChange={(e) => setForm({ ...form, weeksCount: Number(e.target.value) })}
                      className="w-16 px-2 py-1 rounded-lg bg-white dark:bg-[#131830] border border-slate-300 dark:border-slate-700"
                    />
                    <span>semanas a partir da data inicial.</span>
                  </div>
                </div>
              )}

              {/* Admin Teacher Picker */}
              {adminMode && teacherProfiles.length > 0 && (
                <div>
                  <label className="text-xs font-semibold block mb-1">Professor responsável</label>
                  <select
                    value={form.teacherId}
                    onChange={(e) => setForm({ ...form, teacherId: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  >
                    {teacherProfiles.map((tp) => (
                      <option key={tp.uid} value={tp.uid}>
                        {tp.displayName} ({tp.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold block mb-1">Título da aula *</label>
                  <input required type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex: Unit 4 — Travel & Airports (B1)" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>

                <div>
                  <label className="text-xs font-semibold block mb-1">Turma</label>
                  <select value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="">Aula Individual</option>
                    {activeClasses.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.cefrLevel})</option>)}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold block mb-1">Status</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as LessonRecord['status'] })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="scheduled">Agendada</option>
                    <option value="completed">Realizada</option>
                    <option value="cancelled">Cancelada</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold block mb-1">
                    {form.scheduleType === 'weekly_fixed' ? 'Data de início *' : 'Data *'}
                  </label>
                  <input required type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold block mb-1">Horário *</label>
                    <input required type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1">Duração (min)</label>
                    <input type="number" min={15} max={360} value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: Number(e.target.value) })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold block mb-1">Tópico pedagógico</label>
                  <input type="text" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} placeholder="Ex: Past Continuous + Listening" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>

                <div>
                  <label className="text-xs font-semibold block mb-1">Link da sala online (Meet / Zoom)</label>
                  <input type="url" value={form.meetingUrl} onChange={(e) => setForm({ ...form, meetingUrl: e.target.value })} placeholder="https://meet.google.com/..." className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Plano de aula / Orientações</label>
                <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Roteiro, homework ou instruções para os alunos..." className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>

              {/* CONNECT EXISTING MATERIALS + QUICK UPLOAD */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-violet-500" /> Conectar Materiais da Central ({form.materialIds.length})
                  </p>
                  <input
                    ref={quickMatRef}
                    type="file"
                    multiple
                    onChange={(e) => handleQuickUploadMaterial(e.target.files)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => quickMatRef.current?.click()}
                    disabled={uploadingQuickMat}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600/15 text-violet-500 text-[11px] font-semibold"
                  >
                    <Upload className="w-3 h-3" /> {uploadingQuickMat ? 'Enviando...' : 'Upload novo'}
                  </button>
                </div>
                {activeMaterials.length === 0 ? (
                  <p className="text-[11px] text-slate-500">Nenhum material na biblioteca ainda.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {activeMaterials.map((m) => {
                      const picked = form.materialIds.includes(m.id);
                      return (
                        <button
                          type="button"
                          key={m.id}
                          onClick={() =>
                            setForm({
                              ...form,
                              materialIds: picked
                                ? form.materialIds.filter((id) => id !== m.id)
                                : [...form.materialIds, m.id],
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            picked ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {m.title} ({m.fileType})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* CONNECT EXISTING LINKS + QUICK INLINE INSERT */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold flex items-center gap-1.5">
                    <Link2 className="w-4 h-4 text-sky-500" /> Conectar Links do Site ({form.linkIds.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => setQuickLinkOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-500 text-[11px] font-semibold"
                  >
                    <Plus className="w-3 h-3" /> Novo Link rápido
                  </button>
                </div>

                {quickLinkOpen && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-lg bg-white dark:bg-[#131830] border border-sky-500/30">
                    <input
                      type="text"
                      placeholder="Título do link"
                      value={quickLinkTitle}
                      onChange={(e) => setQuickLinkTitle(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                    />
                    <input
                      type="url"
                      placeholder="https://..."
                      value={quickLinkUrl}
                      onChange={(e) => setQuickLinkUrl(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={handleQuickAddLink}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold"
                    >
                      Anexar Link
                    </button>
                  </div>
                )}

                {activeLinks.length === 0 ? (
                  <p className="text-[11px] text-slate-500">Nenhum link cadastrado ainda.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {activeLinks.map((lnk) => {
                      const picked = form.linkIds.includes(lnk.id);
                      return (
                        <button
                          type="button"
                          key={lnk.id}
                          onClick={() =>
                            setForm({
                              ...form,
                              linkIds: picked ? form.linkIds.filter((id) => id !== lnk.id) : [...form.linkIds, lnk.id],
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            picked ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {lnk.title}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* CONNECT EXISTING ACTIVITIES */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 space-y-2">
                <p className="text-xs font-bold flex items-center gap-1.5">
                  <FileCheck2 className="w-4 h-4 text-emerald-500" /> Conectar Atividades / Quizzes ({form.activityIds.length})
                </p>
                {activeActivities.length === 0 ? (
                  <p className="text-[11px] text-slate-500">Nenhuma atividade criada ainda.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {activeActivities.map((act) => {
                      const picked = form.activityIds.includes(act.id);
                      return (
                        <button
                          type="button"
                          key={act.id}
                          onClick={() =>
                            setForm({
                              ...form,
                              activityIds: picked
                                ? form.activityIds.filter((id) => id !== act.id)
                                : [...form.activityIds, act.id],
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            picked ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {act.title}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-xs font-semibold">
                  {saving ? 'Salvando...' : editing ? 'Salvar Alterações' : form.scheduleType === 'weekly_fixed' ? 'Gerar Aulas Semanais' : 'Salvar Aula'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ==================== 2. REPORTS & CEFR PROGRESS ====================
export const ReportsModule: React.FC = () => {
  const { students, classes, submissions } = useData();
  const { notify } = useToast();
  const [selectedStudentId, setSelectedStudentId] = useState<string>('all');

  const activeStudents = useMemo(() => students.filter((s) => !s.deleted), [students]);
  const targetStudents =
    selectedStudentId === 'all' ? activeStudents : activeStudents.filter((s) => s.id === selectedStudentId);

  const skillsData = useMemo(() => {
    const keys = [
      { k: 'listening', label: 'Listening' },
      { k: 'speaking', label: 'Speaking' },
      { k: 'reading', label: 'Reading' },
      { k: 'writing', label: 'Writing' },
      { k: 'grammar', label: 'Grammar' },
      { k: 'vocabulary', label: 'Vocabulary' },
      { k: 'pronunciation', label: 'Pronunciation' },
    ] as const;

    return keys.map(({ k, label }) => {
      if (targetStudents.length === 0) return { skill: label, score: 0 };
      const avg = Math.round(targetStudents.reduce((acc, s) => acc + (s.skills?.[k] ?? 0), 0) / targetStudents.length);
      return { skill: label, score: avg };
    });
  }, [targetStudents]);

  const handleExportReport = () => {
    exportToCsv(
      'relatorio_pedagogico_cefr.csv',
      ['Aluno', 'CEFR', 'Progresso', 'Frequência', 'Listening', 'Speaking', 'Reading', 'Writing', 'Grammar', 'Vocabulary', 'Pronunciation'],
      targetStudents.map((s) => [
        s.fullName,
        s.cefrLevel,
        s.overallProgress,
        s.attendanceRate,
        s.skills?.listening ?? 0,
        s.skills?.speaking ?? 0,
        s.skills?.reading ?? 0,
        s.skills?.writing ?? 0,
        s.skills?.grammar ?? 0,
        s.skills?.vocabulary ?? 0,
        s.skills?.pronunciation ?? 0,
      ])
    );
    notify('success', 'Relatório exportado em CSV');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Relatórios e Progresso CEFR</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Evolução por habilidade (Listening, Speaking, Reading, Writing, Grammar, Vocabulary e Pronunciation).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
          >
            <option value="all">Visão Geral ({activeStudents.length} alunos)</option>
            {activeStudents.map((s) => (
              <option key={s.id} value={s.id}>{s.fullName} ({s.cefrLevel})</option>
            ))}
          </select>
          <button
            onClick={handleExportReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" /> Exportar CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
          >
            <Printer className="w-4 h-4" /> Imprimir
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
          <h2 className="font-display text-base font-bold mb-3">Radar de 7 Habilidades CEFR</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={skillsData}>
                <PolarGrid stroke="#334155" />
                <PolarAngleAxis dataKey="skill" tick={{ fill: '#94a3b8', fontSize: 12 }} />
                <Radar dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.35} />
                <Tooltip />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
          <h2 className="font-display text-base font-bold mb-3">Comparativo por Habilidade (%)</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={skillsData} margin={{ left: -16 }}>
                <XAxis dataKey="skill" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="score" fill="#38bdf8" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Summary table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 overflow-x-auto">
        <h2 className="font-display text-base font-bold mb-3">Desempenho Consolidado por Turma ({classes.filter((c) => !c.deleted).length})</h2>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-2.5 pr-4">Turma</th>
              <th className="py-2.5 pr-4">Nível</th>
              <th className="py-2.5 pr-4">Alunos</th>
              <th className="py-2.5 pr-4">Entregas</th>
              <th className="py-2.5">Progresso</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {classes.filter((c) => !c.deleted).map((c) => (
              <tr key={c.id}>
                <td className="py-2.5 pr-4 font-bold">{c.name}</td>
                <td className="py-2.5 pr-4">{c.cefrLevel}</td>
                <td className="py-2.5 pr-4 tabular-nums">{c.studentIds?.length || 0}</td>
                <td className="py-2.5 pr-4 tabular-nums">
                  {submissions.filter((s) => !s.deleted && s.classId === c.id).length}
                </td>
                <td className="py-2.5 font-bold text-emerald-500 tabular-nums">{c.progress}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ==================== 3. COMMUNICATION ====================
export const CommunicationModule: React.FC = () => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const { students, messages } = useData();
  const { notify } = useToast();

  const activeStudents = useMemo(() => students.filter((s) => !s.deleted), [students]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>(activeStudents[0]?.id || '');
  const [body, setBody] = useState('');

  const selectedStudent = activeStudents.find((s) => s.id === selectedStudentId) || activeStudents[0] || null;
  const thread = useMemo(
    () =>
      selectedStudent
        ? messages
            .filter((m) => m.studentEmail === selectedStudent.studentEmail)
            .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        : [],
    [messages, selectedStudent]
  );

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || !firebaseUser || !selectedStudent) return;
    await sendMessage({
      teacherId: firebaseUser.uid,
      studentId: selectedStudent.id,
      studentName: selectedStudent.fullName,
      studentEmail: selectedStudent.studentEmail,
      senderUid: firebaseUser.uid,
      senderName: profile?.displayName || 'Teacher',
      senderRole: isSuperAdmin ? 'admin' : 'teacher',
      body: body.trim(),
    });
    setBody('');
    notify('success', 'Mensagem enviada com notificação');
  };

  const handleSendReminder = async () => {
    if (!firebaseUser || !selectedStudent) return;
    await createNotification({
      teacherId: firebaseUser.uid,
      recipientEmail: selectedStudent.studentEmail,
      type: 'deadline',
      title: 'Lembrete de prazo de atividade',
      message: `Olá ${selectedStudent.fullName}, verifique suas atividades pendentes no Teacher Hub Pro.`,
      linkView: 'student_activities',
    });
    notify('info', 'Lembrete automático enviado', `Alerta entregue para ${selectedStudent.fullName}.`);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">Comunicação & Mensagens</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Converse diretamente com alunos e dispare lembretes automáticos de prazo.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[520px]">
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-3 space-y-1.5">
          {activeStudents.length === 0 ? (
            <p className="p-6 text-xs text-center text-slate-500">Cadastre alunos para iniciar conversas.</p>
          ) : (
            activeStudents.map((st) => (
              <button
                key={st.id}
                onClick={() => setSelectedStudentId(st.id)}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors ${
                  selectedStudent?.id === st.id
                    ? 'bg-violet-600 text-white'
                    : 'hover:bg-slate-100 dark:hover:bg-[#19203E]'
                }`}
              >
                <AvatarBadge name={st.fullName} photoUrl={st.photoUrl} size="sm" />
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{st.fullName}</p>
                  <p className={`text-[11px] truncate ${selectedStudent?.id === st.id ? 'text-violet-100' : 'text-slate-500'}`}>
                    {st.email}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] flex flex-col overflow-hidden">
          {selectedStudent ? (
            <>
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <AvatarBadge name={selectedStudent.fullName} photoUrl={selectedStudent.photoUrl} size="sm" />
                  <div>
                    <p className="text-sm font-bold">{selectedStudent.fullName}</p>
                    <p className="text-xs text-slate-500">CEFR {selectedStudent.cefrLevel}</p>
                  </div>
                </div>
                <button
                  onClick={handleSendReminder}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-500 text-xs font-semibold hover:bg-amber-500/25"
                >
                  Enviar Lembrete de Prazo
                </button>
              </div>

              <div className="flex-1 p-5 space-y-3 overflow-y-auto max-h-[380px]">
                {thread.length === 0 ? (
                  <div className="py-16 text-center text-xs text-slate-500">
                    <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    Nenhuma mensagem ainda nesta conversa.
                  </div>
                ) : (
                  thread.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-2xl max-w-md text-xs ${
                        m.senderRole === 'student'
                          ? 'bg-slate-100 dark:bg-[#1B2242] mr-auto'
                          : 'bg-violet-600 text-white ml-auto'
                      }`}
                    >
                      <p className="font-bold opacity-80 mb-0.5">{m.senderName}</p>
                      <p className="leading-relaxed">{m.body}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSend} className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <input
                  type="text"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={`Mensagem para ${selectedStudent.fullName}...`}
                  className="flex-1 px-3.5 py-2.5 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" /> Enviar
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
              Selecione um aluno à esquerda.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ==================== 4. FINANCE ====================
export const FinanceModule: React.FC = () => {
  const { firebaseUser, isSuperAdmin } = useAuth();
  const { financialRecords, students } = useData();
  const { notify, confirmAction } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    studentId: '',
    description: 'Mensalidade',
    amount: 350,
    dueDate: new Date().toISOString().slice(0, 10),
    status: 'pending' as FinancialRecord['status'],
    method: 'PIX',
  });

  const activeRecords = useMemo(() => financialRecords.filter((f) => !f.deleted), [financialRecords]);
  const totals = useMemo(() => {
    const paid = activeRecords.filter((r) => r.status === 'paid').reduce((a, b) => a + b.amount, 0);
    const pending = activeRecords.filter((r) => r.status === 'pending').reduce((a, b) => a + b.amount, 0);
    const overdue = activeRecords.filter((r) => r.status === 'overdue').reduce((a, b) => a + b.amount, 0);
    return { paid, pending, overdue };
  }, [activeRecords]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const st = students.find((s) => s.id === form.studentId);
    await createFinancialRecord(
      firebaseUser.uid,
      {
        studentId: st?.id || '',
        studentName: st?.fullName || 'Aluno Avulso',
        studentEmail: st?.studentEmail || '',
        description: form.description,
        amount: form.amount,
        dueDate: form.dueDate,
        paidDate: form.status === 'paid' ? new Date().toISOString().slice(0, 10) : '',
        status: form.status,
        method: form.method,
      },
      isSuperAdmin ? 'admin' : 'teacher'
    );
    setModalOpen(false);
    notify('success', 'Lançamento financeiro criado');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Financeiro</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Controle de mensalidades, aulas particulares, recebimentos e inadimplência.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() =>
              exportToCsv(
                'financeiro_teacher_hub.csv',
                ['Aluno', 'Descrição', 'Valor', 'Vencimento', 'Status', 'Método'],
                activeRecords.map((r) => [r.studentName, r.description, r.amount, r.dueDate, r.status, r.method || ''])
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
          >
            <Download className="w-4 h-4" /> Exportar CSV
          </button>
          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 text-white text-sm font-semibold"
          >
            <Plus className="w-4 h-4" /> Novo Lançamento
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
          <p className="text-xs text-slate-500">Recebido</p>
          <p className="font-display text-2xl font-extrabold text-emerald-500 tabular-nums mt-1">{formatCurrencyBRL(totals.paid)}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
          <p className="text-xs text-slate-500">A Receber (Pendente)</p>
          <p className="font-display text-2xl font-extrabold text-amber-500 tabular-nums mt-1">{formatCurrencyBRL(totals.pending)}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
          <p className="text-xs text-slate-500">Em Atraso</p>
          <p className="font-display text-2xl font-extrabold text-rose-500 tabular-nums mt-1">{formatCurrencyBRL(totals.overdue)}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <th className="py-3 px-4">Aluno</th>
              <th className="py-3 px-4">Descrição</th>
              <th className="py-3 px-4">Vencimento</th>
              <th className="py-3 px-4">Valor</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeRecords.length === 0 ? (
              <tr><td colSpan={6} className="py-10 text-center text-slate-500">Nenhum lançamento registrado.</td></tr>
            ) : (
              activeRecords.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-4 font-semibold">{r.studentName}</td>
                  <td className="py-3 px-4 text-xs text-slate-500">{r.description} · {r.method}</td>
                  <td className="py-3 px-4 text-xs tabular-nums">{formatDateBR(r.dueDate)}</td>
                  <td className="py-3 px-4 font-bold tabular-nums">{formatCurrencyBRL(r.amount)}</td>
                  <td className="py-3 px-4 text-xs font-bold">
                    <span className={r.status === 'paid' ? 'text-emerald-500' : r.status === 'overdue' ? 'text-rose-500' : 'text-amber-500'}>
                      {r.status === 'paid' ? 'Pago' : r.status === 'overdue' ? 'Atrasado' : 'Pendente'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-1">
                    {r.status !== 'paid' && (
                      <button
                        onClick={() =>
                          updateFinancialRecord(
                            r.id,
                            { status: 'paid', paidDate: new Date().toISOString().slice(0, 10) },
                            isSuperAdmin ? 'admin' : 'teacher'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-500 text-xs font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Dar baixa
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Mover lançamento para Lixeira?',
                          message: `Mover "${r.description}" de ${r.studentName}?`,
                          confirmLabel: 'Mover',
                          danger: true,
                        });
                        if (ok) {
                          await updateFinancialRecord(r.id, { deleted: true }, isSuperAdmin ? 'admin' : 'teacher');
                          notify('success', 'Movido para Lixeira');
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold flex items-center gap-2"><CreditCard className="w-5 h-5 text-violet-500" /> Novo Lançamento</h2>
              <button onClick={() => setModalOpen(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Aluno</label>
                <select value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                  <option value="">Selecionar aluno...</option>
                  {students.filter((s) => !s.deleted).map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Descrição *</label>
                <input required type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Valor (R$)</label>
                  <input required type="number" min={0} step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Vencimento</label>
                  <input required type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Status</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as FinancialRecord['status'] })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="pending">Pendente</option>
                    <option value="paid">Pago</option>
                    <option value="overdue">Atrasado</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Método</label>
                  <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="PIX">PIX</option>
                    <option value="Cartão">Cartão</option>
                    <option value="Boleto">Boleto</option>
                    <option value="Transferência">Transferência</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ==================== 5. TEACHER SETTINGS ====================
export const TeacherSettingsModule: React.FC = () => {
  const { firebaseUser } = useAuth();
  const { settings } = useData();
  const { notify } = useToast();

  const current = settings.find((s) => s.id === `teacher_${firebaseUser?.uid}`);
  const [platformName, setPlatformName] = useState(current?.platformName || 'Teacher Hub Pro');
  const [notificationsEnabled, setNotificationsEnabled] = useState(current?.notificationsEnabled ?? true);
  const [deadlineReminderDays, setDeadlineReminderDays] = useState(current?.deadlineReminderDays ?? 3);
  const [lgpdNotice, setLgpdNotice] = useState(
    current?.lgpdNotice || 'Dados protegidos conforme LGPD. Acesso exclusivo ao professor e aluno titular.'
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    await saveSettings(`teacher_${firebaseUser.uid}`, {
      ownerId: firebaseUser.uid,
      scope: 'teacher',
      platformName,
      notificationsEnabled,
      deadlineReminderDays,
      lgpdNotice,
    });
    notify('success', 'Configurações salvas no banco');
  };

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">Configurações do Professor</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Preferências pedagógicas, alertas automáticos de prazo e política LGPD.
        </p>
      </div>

      <form onSubmit={handleSave} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-6 space-y-4">
        <div>
          <label className="text-xs font-semibold block mb-1">Nome do seu Espaço de Ensino</label>
          <input type="text" value={platformName} onChange={(e) => setPlatformName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
        </div>
        <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E]">
          <div>
            <p className="text-sm font-semibold">Notificações automáticas para alunos</p>
            <p className="text-xs text-slate-500">Alertas de novos materiais, atividades e correções.</p>
          </div>
          <input type="checkbox" checked={notificationsEnabled} onChange={(e) => setNotificationsEnabled(e.target.checked)} className="w-4 h-4 accent-violet-600" />
        </div>
        <div>
          <label className="text-xs font-semibold block mb-1">Antecedência de lembrete de prazos (dias)</label>
          <input type="number" min={1} max={30} value={deadlineReminderDays} onChange={(e) => setDeadlineReminderDays(Number(e.target.value))} className="w-32 px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
        </div>
        <div>
          <label className="text-xs font-semibold block mb-1">Aviso de Privacidade e LGPD (Proteção de Menores)</label>
          <textarea rows={3} value={lgpdNotice} onChange={(e) => setLgpdNotice(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
        </div>
        <button type="submit" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 text-white text-sm font-semibold">
          <Save className="w-4 h-4" /> Salvar Preferências
        </button>
      </form>
    </div>
  );
};

// ==================== 6. TRASH / LIXEIRA (RECOVERY & SAFE PERMANENT DELETE) ====================
export const TrashModule: React.FC = () => {
  const { isSuperAdmin } = useAuth();
  const { students, classes, lessons, materials, folders, activities, links, financialRecords } = useData();
  const { notify, confirmAction } = useToast();
  const role = isSuperAdmin ? 'admin' : 'teacher';

  const trashedItems = useMemo(() => {
    const list: { col: string; label: string; id: string; title: string; restore: () => Promise<void> }[] = [];
    students.filter((x) => x.deleted).forEach((x) => list.push({ col: 'students', label: 'Aluno', id: x.id, title: x.fullName, restore: () => updateStudent(x.id, { deleted: false }, role) }));
    classes.filter((x) => x.deleted).forEach((x) => list.push({ col: 'classes', label: 'Turma', id: x.id, title: x.name, restore: () => updateClassRoom(x.id, { deleted: false }, role) }));
    lessons.filter((x) => x.deleted).forEach((x) => list.push({ col: 'lessons', label: 'Aula', id: x.id, title: x.title, restore: () => updateLesson(x.id, { deleted: false }, role) }));
    materials.filter((x) => x.deleted).forEach((x) => list.push({ col: 'materials', label: 'Material', id: x.id, title: x.title, restore: () => updateMaterial(x.id, { deleted: false }, role) }));
    folders.filter((x) => x.deleted).forEach((x) => list.push({ col: 'folders', label: 'Pasta', id: x.id, title: x.name, restore: () => updateMaterialFolder(x.id, { deleted: false }, role) }));
    activities.filter((x) => x.deleted).forEach((x) => list.push({ col: 'activities', label: 'Atividade', id: x.id, title: x.title, restore: () => updateActivity(x.id, { deleted: false }, role) }));
    links.filter((x) => x.deleted).forEach((x) => list.push({ col: 'links', label: 'Link', id: x.id, title: x.title, restore: () => updateResourceLink(x.id, { deleted: false }, role) }));
    financialRecords.filter((x) => x.deleted).forEach((x) => list.push({ col: 'financialRecords', label: 'Financeiro', id: x.id, title: `${x.studentName} — ${x.description}`, restore: () => updateFinancialRecord(x.id, { deleted: false }, role) }));
    return list;
  }, [students, classes, lessons, materials, folders, activities, links, financialRecords, role]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">Lixeira e Recuperação de Registros</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Restaure registros removidos acidentalmente ou confirme a exclusão definitiva respeitando políticas de retenção.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] divide-y divide-slate-100 dark:divide-slate-800">
        {trashedItems.length === 0 ? (
          <p className="p-12 text-center text-sm text-slate-500">A lixeira está vazia.</p>
        ) : (
          trashedItems.map((item) => (
            <div key={`${item.col}-${item.id}`} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold text-violet-500 uppercase">{item.label}</span>
                <p className="text-sm font-semibold">{item.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={async () => {
                    await item.restore();
                    notify('success', 'Registro restaurado', item.title);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/15 text-emerald-500 text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restaurar
                </button>
                <button
                  onClick={async () => {
                    const ok = await confirmAction({
                      title: 'Excluir definitivamente?',
                      message: `Esta ação removerá "${item.title}" permanentemente do banco de dados e não pode ser desfeita.`,
                      confirmLabel: 'Excluir Definitivamente',
                      danger: true,
                    });
                    if (ok) {
                      await permanentDeleteRecord(item.col, item.id, role);
                      notify('info', 'Excluído definitivamente');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600/15 text-rose-500 text-xs font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Excluir Definitivamente
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
