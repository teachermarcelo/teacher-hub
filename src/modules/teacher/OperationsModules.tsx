import React, { useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CalendarPlus,
  Check,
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
  Search,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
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
import { FinancialRecord, LessonRecord, StudentRecord } from '../../types/lms';
import { AvatarBadge } from '../../components/AvatarBadge';
import {
  buildWhatsAppUrl,
  downloadLessonIcs,
  downloadScheduleCollectionIcs,
  exportToCsv,
  formatCurrencyBRL,
  formatDateBR,
  normalizeEmail,
  sanitizeUrl,
} from '../../utils/security';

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

  const [displayMode, setDisplayMode] = useState<'by_student' | 'list' | 'calendar'>(
    viewMode === 'calendar' ? 'calendar' : 'by_student'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStudentId, setFilterStudentId] = useState('all');
  const [filterClassId, setFilterClassId] = useState('all');
  const [filterType, setFilterType] = useState<'all' | 'single' | 'weekly_fixed' | 'scheduled_program'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | LessonRecord['status']>('all');
  const [expandedStudentIds, setExpandedStudentIds] = useState<string[]>([]);

  // Interactive Monthly Calendar state
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const [calYear, setCalYear] = useState(today.getFullYear());
  const [calMonth, setCalMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LessonRecord | null>(null);
  const [attendanceLesson, setAttendanceLesson] = useState<LessonRecord | null>(null);
  const [shareModal, setShareModal] = useState<{
    title: string;
    phone?: string;
    message: string;
    lessonsForIcs: LessonRecord[];
    icsLabel: string;
  } | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [saving, setSaving] = useState(false);

  // Student picker search inside modal
  const [studentPickerQuery, setStudentPickerQuery] = useState('');

  // Inline quick link + quick material upload inside lesson modal
  const [quickLinkOpen, setQuickLinkOpen] = useState(false);
  const [quickLinkTitle, setQuickLinkTitle] = useState('');
  const [quickLinkUrl, setQuickLinkUrl] = useState('');
  const [uploadingQuickMat, setUploadingQuickMat] = useState(false);
  const quickMatRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState({
    teacherId: firebaseUser?.uid || '',
    targetMode: 'students' as 'students' | 'class' | 'all_students',
    selectedStudentIds: [] as string[],
    title: '',
    classId: '',
    date: todayIso,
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

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => !s.deleted)
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR')),
    [students]
  );
  const activeClasses = useMemo(
    () =>
      classes
        .filter((c) => !c.deleted)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [classes]
  );
  const activeMaterials = useMemo(() => materials.filter((m) => !m.deleted && m.status === 'active'), [materials]);
  const activeLinks = useMemo(() => links.filter((l) => !l.deleted && l.status === 'active'), [links]);
  const activeActivities = useMemo(() => activities.filter((a) => !a.deleted), [activities]);
  const teacherProfiles = useMemo(
    () => profiles.filter((p) => p.role === 'teacher' || p.role === 'admin'),
    [profiles]
  );

  // Resolve all StudentRecord[] belonging to a lesson (via studentIds, studentEmails, or classId)
  const resolveLessonStudents = (l: LessonRecord): StudentRecord[] => {
    const idSet = new Set(l.studentIds || []);
    const emailSet = new Set((l.studentEmails || []).map(normalizeEmail));
    return activeStudents.filter(
      (st) =>
        idSet.has(st.id) ||
        emailSet.has(normalizeEmail(st.studentEmail || st.email)) ||
        (l.classId && (st.classIds || []).includes(l.classId))
    );
  };

  const activeLessons = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return lessons
      .filter((l) => !l.deleted)
      .filter((l) => {
        if (filterStudentId === 'all') return true;
        const st = activeStudents.find((s) => s.id === filterStudentId);
        if (!st) return true;
        const email = normalizeEmail(st.studentEmail || st.email);
        return (
          (l.studentIds || []).includes(st.id) ||
          (l.studentEmails || []).map(normalizeEmail).includes(email) ||
          Boolean(l.classId && (st.classIds || []).includes(l.classId))
        );
      })
      .filter((l) => (filterClassId === 'all' ? true : l.classId === filterClassId))
      .filter((l) => (filterType === 'all' ? true : (l.scheduleType || 'single') === filterType))
      .filter((l) => (filterStatus === 'all' ? true : l.status === filterStatus))
      .filter((l) => {
        if (!q) return true;
        const stNames = (l.studentNames || []).join(' ').toLowerCase();
        return (
          l.title.toLowerCase().includes(q) ||
          (l.topic || '').toLowerCase().includes(q) ||
          (l.className || '').toLowerCase().includes(q) ||
          stNames.includes(q) ||
          (l.studentEmails || []).some((em) => em.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  }, [lessons, activeStudents, searchTerm, filterStudentId, filterClassId, filterType, filterStatus]);

  const visibleLessons = useMemo(
    () => (selectedDate && displayMode === 'calendar' ? activeLessons.filter((l) => l.date === selectedDate) : activeLessons),
    [activeLessons, selectedDate, displayMode]
  );

  // Per-student organized groups (always shows ALL matching active students so none are ever lost)
  const studentGroups = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filteredStudents = activeStudents
      .filter((st) => (filterStudentId === 'all' ? true : st.id === filterStudentId))
      .filter((st) => (filterClassId === 'all' ? true : (st.classIds || []).includes(filterClassId)))
      .filter((st) => {
        if (!q) return true;
        const hasMatchingLesson = activeLessons.some((l) => {
          const em = normalizeEmail(st.studentEmail || st.email);
          return (
            (l.studentIds || []).includes(st.id) ||
            (l.studentEmails || []).map(normalizeEmail).includes(em) ||
            Boolean(l.classId && (st.classIds || []).includes(l.classId))
          );
        });
        return (
          st.fullName.toLowerCase().includes(q) ||
          st.email.toLowerCase().includes(q) ||
          st.course.toLowerCase().includes(q) ||
          hasMatchingLesson
        );
      });

    return filteredStudents.map((st) => {
      const em = normalizeEmail(st.studentEmail || st.email);
      const stLessons = activeLessons.filter(
        (l) =>
          (l.studentIds || []).includes(st.id) ||
          (l.studentEmails || []).map(normalizeEmail).includes(em) ||
          Boolean(l.classId && (st.classIds || []).includes(l.classId))
      );
      const upcoming = stLessons.filter((l) => l.status === 'scheduled' && l.date >= todayIso);
      const fixedSeries = stLessons.filter((l) => l.scheduleType === 'weekly_fixed' && l.status === 'scheduled');
      const fixedDayIndices = Array.from(
        new Set(fixedSeries.flatMap((l) => l.recurrenceDays || []))
      ).sort((a, b) => a - b);
      const fixedTimes = Array.from(new Set(fixedSeries.map((l) => l.time))).slice(0, 2);

      return {
        student: st,
        lessons: stLessons,
        upcoming,
        fixedDayIndices,
        fixedTimes,
      };
    });
  }, [activeStudents, activeLessons, searchTerm, filterStudentId, filterClassId, todayIso]);

  const unlinkedLessons = useMemo(
    () => activeLessons.filter((l) => resolveLessonStudents(l).length === 0),
    [activeLessons, activeStudents]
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

  const formatRecurrenceDays = (days?: number[]) => {
    if (!days || days.length === 0) return '';
    return days
      .slice()
      .sort((a, b) => a - b)
      .map((idx) => WEEKDAYS.find((w) => w.idx === idx)?.label || '')
      .filter(Boolean)
      .join(', ');
  };

  const buildLessonWhatsAppText = (l: LessonRecord) => {
    const linkedStudents = resolveLessonStudents(l);
    const attachedMats = activeMaterials.filter((m) => (l.materialIds || []).includes(m.id));
    const attachedLinks = activeLinks.filter((lnk) => (l.linkIds || []).includes(lnk.id));
    const daysText = formatRecurrenceDays(l.recurrenceDays);

    const lines = [
      `📚 *${l.title}*`,
      l.scheduleType === 'weekly_fixed'
        ? `🔁 *Aula Semanal Fixa*${daysText ? ` (${daysText})` : ''}`
        : l.scheduleType === 'scheduled_program'
          ? `✨ *Aula Programada*`
          : `📅 *Agendamento de Aula*`,
      `🗓️ Data: ${formatDateBR(l.date)} às ${l.time} (${l.durationMin} min)`,
      linkedStudents.length > 0
        ? `👤 Aluno(s): ${linkedStudents.map((s) => s.fullName).join(', ')}`
        : l.className
          ? `👥 Turma: ${l.className}`
          : '',
      l.topic ? `🎯 Tema: ${l.topic}` : '',
      l.meetingUrl ? `🎥 Link da sala: ${l.meetingUrl}` : '',
      attachedMats.length > 0 ? `📎 Materiais: ${attachedMats.map((m) => m.title).join(', ')}` : '',
      attachedLinks.length > 0 ? `🔗 Links:\n${attachedLinks.map((lnk) => `• ${lnk.title}: ${lnk.url}`).join('\n')}` : '',
      l.notes ? `📝 Observações: ${l.notes}` : '',
      `\n— Enviado via Teacher Hub Pro`,
    ].filter(Boolean);

    return lines.join('\n');
  };

  const openShareLesson = (l: LessonRecord) => {
    const linkedStudents = resolveLessonStudents(l);
    const phone = linkedStudents.length === 1 ? linkedStudents[0].whatsapp || linkedStudents[0].phone : undefined;
    setCopiedShare(false);
    setShareModal({
      title: `Compartilhar Aula — ${l.title}`,
      phone,
      message: buildLessonWhatsAppText(l),
      lessonsForIcs: [l],
      icsLabel: l.title,
    });
  };

  const openShareStudentSchedule = (st: StudentRecord, stLessons: LessonRecord[]) => {
    const upcoming = stLessons.filter((l) => l.status !== 'cancelled' && l.date >= todayIso);
    const list = upcoming.length > 0 ? upcoming : stLessons.slice(-8);
    const fixedDays = Array.from(
      new Set(list.filter((l) => l.scheduleType === 'weekly_fixed').flatMap((l) => l.recurrenceDays || []))
    ).sort((a, b) => a - b);

    const lines = [
      `Olá *${st.fullName}*! 👋`,
      `Segue sua *Agenda de Aulas* atualizada:`,
      fixedDays.length > 0 ? `🔁 *Horário Semanal Fixo:* ${formatRecurrenceDays(fixedDays)}` : '',
      '',
      ...list.slice(0, 12).map((l) => {
        const badge = l.scheduleType === 'weekly_fixed' ? ' [Fixa]' : '';
        return `• ${formatDateBR(l.date)} às ${l.time} — *${l.title}*${badge}${l.meetingUrl ? `\n  🎥 ${l.meetingUrl}` : ''}`;
      }),
      list.length === 0 ? '• Nenhuma aula agendada no momento.' : '',
      '',
      'Qualquer dúvida para reagendar, me avise por aqui! 📚',
    ].filter((x) => x !== undefined);

    setCopiedShare(false);
    setShareModal({
      title: `Compartilhar Agenda de ${st.fullName}`,
      phone: st.whatsapp || st.phone,
      message: lines.join('\n').trim(),
      lessonsForIcs: list,
      icsLabel: st.fullName,
    });
  };

  const openCreate = (opts?: {
    presetDate?: string;
    presetStudentIds?: string[];
    presetClassId?: string;
    presetScheduleType?: 'single' | 'weekly_fixed' | 'scheduled_program';
  }) => {
    setEditing(null);
    setQuickLinkOpen(false);
    setQuickLinkTitle('');
    setQuickLinkUrl('');
    setStudentPickerQuery('');

    const hasPresetStudents = Boolean(opts?.presetStudentIds && opts.presetStudentIds.length > 0);
    const hasPresetClass = Boolean(opts?.presetClassId);
    const defaultTargetMode: 'students' | 'class' | 'all_students' = hasPresetStudents
      ? 'students'
      : hasPresetClass
        ? 'class'
        : activeStudents.length > 0
          ? 'students'
          : 'class';

    const presetStudent = hasPresetStudents
      ? activeStudents.find((s) => s.id === opts?.presetStudentIds?.[0])
      : null;

    setForm({
      teacherId: firebaseUser?.uid || '',
      targetMode: defaultTargetMode,
      selectedStudentIds: opts?.presetStudentIds || (defaultTargetMode === 'students' && activeStudents[0] ? [activeStudents[0].id] : []),
      title: presetStudent ? `Aula — ${presetStudent.fullName}` : '',
      classId: opts?.presetClassId || '',
      date: opts?.presetDate || todayIso,
      time: '19:00',
      durationMin: 60,
      topic: '',
      meetingUrl: '',
      notes: '',
      scheduleType: opts?.presetScheduleType || 'single',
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
    setStudentPickerQuery('');
    const resolved = resolveLessonStudents(l);
    const mode: 'students' | 'class' | 'all_students' = l.classId ? 'class' : 'students';
    setForm({
      teacherId: l.teacherId || firebaseUser?.uid || '',
      targetMode: mode,
      selectedStudentIds: l.studentIds && l.studentIds.length > 0 ? l.studentIds : resolved.map((s) => s.id),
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

  const resolveFormRecipients = () => {
    if (form.targetMode === 'all_students') {
      return {
        classId: '',
        className: 'Todos os Alunos',
        studentIds: activeStudents.map((s) => s.id),
        studentNames: activeStudents.map((s) => s.fullName),
        studentEmails: activeStudents.map((s) => normalizeEmail(s.studentEmail || s.email)),
      };
    }
    if (form.targetMode === 'class') {
      const cls = activeClasses.find((c) => c.id === form.classId);
      const classStudents = cls
        ? activeStudents.filter(
            (s) =>
              (cls.studentIds || []).includes(s.id) ||
              (s.classIds || []).includes(cls.id) ||
              (cls.studentEmails || []).map(normalizeEmail).includes(normalizeEmail(s.studentEmail || s.email))
          )
        : [];
      const emails = Array.from(
        new Set([
          ...(cls?.studentEmails || []).map(normalizeEmail),
          ...classStudents.map((s) => normalizeEmail(s.studentEmail || s.email)),
        ])
      ).filter(Boolean);
      return {
        classId: cls?.id || '',
        className: cls?.name || 'Individual',
        studentIds: classStudents.map((s) => s.id),
        studentNames: classStudents.map((s) => s.fullName),
        studentEmails: emails,
      };
    }
    const picked = activeStudents.filter((s) => form.selectedStudentIds.includes(s.id));
    return {
      classId: '',
      className:
        picked.length === 1
          ? `Individual — ${picked[0].fullName}`
          : picked.length > 1
            ? `${picked.length} alunos`
            : 'Individual',
      studentIds: picked.map((s) => s.id),
      studentNames: picked.map((s) => s.fullName),
      studentEmails: picked.map((s) => normalizeEmail(s.studentEmail || s.email)).filter(Boolean),
    };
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
        studentIds: l.studentIds || [],
        studentNames: l.studentNames || [],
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
    const rec = resolveFormRecipients();
    const id = await createResourceLink(
      form.teacherId || firebaseUser.uid,
      {
        collectionName: rec.className || 'Aulas',
        folder: rec.className || 'Aulas',
        title: quickLinkTitle.trim(),
        url: safe,
        description: `Anexado à aula "${form.title || 'Nova Aula'}".`,
        category: 'Aula',
        icon: 'globe',
        classId: rec.classId,
        className: rec.className,
        assignedClassIds: rec.classId ? [rec.classId] : [],
        targetLabel: rec.className || 'Todos os alunos',
        studentEmails: rec.studentEmails,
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
    const rec = resolveFormRecipients();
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
            folder: rec.className || 'Aulas',
            category: 'Apostila',
            version: 1,
            storageUrl,
            inlinePreview,
            accessLevel: 'class',
            assignedClassIds: rec.classId ? [rec.classId] : [],
            assignedStudentIds: rec.studentIds,
            studentEmails: rec.studentEmails,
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
    const rec = resolveFormRecipients();
    if (form.targetMode === 'students' && rec.studentIds.length === 0) {
      notify('error', 'Selecione pelo menos um aluno (ou escolha Turma / Todos os Alunos).');
      return;
    }
    if (form.targetMode === 'class' && !rec.classId) {
      notify('error', 'Selecione uma turma.');
      return;
    }
    const ownerUid = adminMode && form.teacherId ? form.teacherId : firebaseUser.uid;
    const safeMeet = form.meetingUrl ? sanitizeUrl(form.meetingUrl) || '' : '';

    setSaving(true);
    try {
      // Sync student access on attached materials and links so students can open them
      if (rec.studentEmails.length > 0) {
        for (const mid of form.materialIds) {
          const mat = activeMaterials.find((m) => m.id === mid);
          if (mat) {
            const mergedEmails = Array.from(new Set([...(mat.studentEmails || []), ...rec.studentEmails]));
            const mergedClasses = rec.classId
              ? Array.from(new Set([...(mat.assignedClassIds || []), rec.classId]))
              : mat.assignedClassIds || [];
            const mergedStudents = Array.from(new Set([...(mat.assignedStudentIds || []), ...rec.studentIds]));
            await updateMaterial(
              mat.id,
              { studentEmails: mergedEmails, assignedClassIds: mergedClasses, assignedStudentIds: mergedStudents },
              role
            );
          }
        }
        for (const lid of form.linkIds) {
          const lnk = activeLinks.find((l) => l.id === lid);
          if (lnk) {
            const mergedEmails = Array.from(new Set([...(lnk.studentEmails || []), ...rec.studentEmails]));
            const mergedClasses = rec.classId
              ? Array.from(new Set([...(lnk.assignedClassIds || []), rec.classId]))
              : lnk.assignedClassIds || [];
            await updateResourceLink(lnk.id, { studentEmails: mergedEmails, assignedClassIds: mergedClasses }, role);
          }
        }
      }

      if (editing) {
        await updateLesson(
          editing.id,
          {
            classId: rec.classId,
            className: rec.className,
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
            studentIds: rec.studentIds,
            studentNames: rec.studentNames,
            studentEmails: rec.studentEmails,
            status: form.status,
          },
          role
        );
        notify('success', 'Aula atualizada');
      } else if (form.scheduleType === 'weekly_fixed') {
        const ids = await createRecurringLessons(
          ownerUid,
          {
            classId: rec.classId,
            className: rec.className,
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
            studentIds: rec.studentIds,
            studentNames: rec.studentNames,
            studentEmails: rec.studentEmails,
            presentStudentIds: [],
            status: form.status,
          },
          form.recurrenceDays,
          form.weeksCount,
          role
        );
        notify(
          'success',
          `Série semanal fixa criada (${ids.length} aulas)`,
          `Vinculada a ${rec.studentNames.length || 1} aluno(s) e pronta para compartilhar no WhatsApp.`
        );
      } else {
        await createLesson(
          ownerUid,
          {
            classId: rec.classId,
            className: rec.className,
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
            studentIds: rec.studentIds,
            studentNames: rec.studentNames,
            studentEmails: rec.studentEmails,
            presentStudentIds: [],
            status: form.status,
          },
          role
        );
        notify(
          'success',
          form.scheduleType === 'scheduled_program' ? 'Aula programada salva' : 'Aula agendada com sucesso'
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

  const getScheduleBadge = (type?: LessonRecord['scheduleType'], days?: number[]) => {
    if (type === 'weekly_fixed') {
      const dTxt = formatRecurrenceDays(days);
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-500 text-[10px] font-bold">
          <Repeat className="w-3 h-3" /> Semanal Fixa{dTxt ? ` · ${dTxt}` : ''}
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

  const renderLessonRow = (l: LessonRecord, compact = false) => {
    const attachedMats = activeMaterials.filter((m) => (l.materialIds || []).includes(m.id));
    const attachedLinks = activeLinks.filter((lnk) => (l.linkIds || []).includes(lnk.id));
    const attachedActs = activeActivities.filter((a) => (l.activityIds || []).includes(a.id));
    const teacherName = profiles.find((p) => p.uid === l.teacherId)?.displayName;
    const linkedStudents = resolveLessonStudents(l);

    return (
      <div key={l.id} className={`${compact ? 'p-3' : 'p-4'} flex flex-col lg:flex-row lg:items-center justify-between gap-3`}>
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="px-3 py-2 rounded-xl bg-violet-600/15 text-violet-600 dark:text-violet-300 text-center shrink-0 min-w-[92px]">
            <div className="text-[11px] font-bold tabular-nums">{formatDateBR(l.date)}</div>
            <div className="text-sm font-extrabold tabular-nums">{l.time}</div>
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold truncate">{l.title}</p>
              {getScheduleBadge(l.scheduleType, l.recurrenceDays)}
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
            {!compact && linkedStudents.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                {linkedStudents.slice(0, 5).map((st) => (
                  <span
                    key={st.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1B2242] text-slate-700 dark:text-slate-200 text-[10px] font-semibold"
                  >
                    {st.fullName} ({st.cefrLevel})
                  </span>
                ))}
                {linkedStudents.length > 5 && (
                  <span className="text-[10px] text-slate-400 font-semibold">+{linkedStudents.length - 5} aluno(s)</span>
                )}
              </div>
            )}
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
          <button
            onClick={() => openShareLesson(l)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 text-xs font-semibold"
            title="Compartilhar no WhatsApp ou Agenda"
          >
            <Share2 className="w-3.5 h-3.5" /> WhatsApp
          </button>
          <button
            onClick={() => {
              downloadLessonIcs(l);
              notify('success', 'Arquivo de agenda (.ics) baixado');
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-sky-500/15 text-sky-500 hover:bg-sky-500/25 text-xs font-semibold"
            title="Exportar para Agenda (.ics)"
          >
            <CalendarPlus className="w-3.5 h-3.5" /> .ics
          </button>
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
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600/15 text-violet-500 text-xs font-semibold"
          >
            <UserCheck className="w-3.5 h-3.5" /> ({l.presentStudentIds?.length || 0})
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
                : 'Aulas Organizadas por Aluno & Agenda'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Todos os {activeStudents.length} alunos visíveis com organização individual por datas, aulas semanais fixas e envio rápido para WhatsApp ou Agenda (.ics).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#131830] border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setDisplayMode('by_student')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                displayMode === 'by_student' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Por Aluno
            </button>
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
            onClick={() => openCreate({ presetDate: selectedDate || undefined })}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold shadow-md shadow-violet-600/20"
          >
            <Plus className="w-4 h-4" /> Criar Aula
          </button>
        </div>
      </div>

      {/* Filter & Search bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar aluno, aula ou tema..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
          />
        </div>

        <select
          value={filterStudentId}
          onChange={(e) => setFilterStudentId(e.target.value)}
          className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
        >
          <option value="all">Todos os alunos ({activeStudents.length})</option>
          {activeStudents.map((st) => (
            <option key={st.id} value={st.id}>
              {st.fullName} ({st.cefrLevel})
            </option>
          ))}
        </select>

        <select
          value={filterClassId}
          onChange={(e) => setFilterClassId(e.target.value)}
          className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
        >
          <option value="all">Todas as turmas ({activeClasses.length})</option>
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

      {/* ==================== PER-STUDENT ORGANIZED VIEW ==================== */}
      {displayMode === 'by_student' && (
        <div className="space-y-4">
          {studentGroups.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-12 text-center space-y-3">
              <p className="text-sm text-slate-500">Nenhum aluno encontrado para os filtros aplicados.</p>
            </div>
          ) : (
            studentGroups.map(({ student, lessons: stLessons, upcoming, fixedDayIndices, fixedTimes }) => {
              const isExpanded = expandedStudentIds.includes(student.id);
              const sortedStLessons = [...stLessons].sort((a, b) => {
                // Show upcoming first, then past
                const aUp = a.date >= todayIso ? 0 : 1;
                const bUp = b.date >= todayIso ? 0 : 1;
                if (aUp !== bUp) return aUp - bUp;
                return `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`);
              });
              const displayed = isExpanded ? sortedStLessons : sortedStLessons.slice(0, 4);

              return (
                <div
                  key={student.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] overflow-hidden"
                >
                  {/* Student Group Header */}
                  <div className="p-4 bg-slate-50/80 dark:bg-[#161D3A] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarBadge name={student.fullName} photoUrl={student.photoUrl} size="md" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-display text-base font-bold truncate">{student.fullName}</h2>
                          <span className="px-2 py-0.5 rounded-md bg-violet-600/15 text-violet-500 text-[11px] font-bold">
                            {student.cefrLevel}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-500 text-[11px] font-bold tabular-nums">
                            {upcoming.length} próxima(s) · {stLessons.length} total
                          </span>
                          {fixedDayIndices.length > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-500 text-[11px] font-bold">
                              <Repeat className="w-3 h-3" /> Fixa: {formatRecurrenceDays(fixedDayIndices)}
                              {fixedTimes.length > 0 ? ` (${fixedTimes.join(', ')})` : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {student.course} · {student.email}
                          {student.whatsapp ? ` · WhatsApp: ${student.whatsapp}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => openCreate({ presetStudentIds: [student.id], presetScheduleType: 'single' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" /> Agendar Aula
                      </button>
                      <button
                        onClick={() => openCreate({ presetStudentIds: [student.id], presetScheduleType: 'weekly_fixed' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-violet-600/15 text-violet-500 hover:bg-violet-600/25 text-xs font-semibold"
                      >
                        <Repeat className="w-3.5 h-3.5" /> Aula Fixa
                      </button>
                      <button
                        onClick={() => openShareStudentSchedule(student, stLessons)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 text-xs font-semibold"
                        title="Enviar agenda completa do aluno no WhatsApp"
                      >
                        <Share2 className="w-3.5 h-3.5" /> Agenda WhatsApp
                      </button>
                      {stLessons.length > 0 && (
                        <button
                          onClick={() => {
                            downloadScheduleCollectionIcs(student.fullName, stLessons);
                            notify('success', `Agenda (.ics) de ${student.fullName} baixada`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-500/15 text-sky-500 hover:bg-sky-500/25 text-xs font-semibold"
                          title="Baixar arquivo .ics com todas as aulas deste aluno"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" /> .ics
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Student's Lessons Timeline */}
                  {stLessons.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 flex items-center justify-between">
                      <span>Nenhuma aula agendada para {student.fullName} ainda.</span>
                      <button
                        onClick={() => openCreate({ presetStudentIds: [student.id], presetScheduleType: 'weekly_fixed' })}
                        className="text-violet-500 font-semibold hover:underline"
                      >
                        + Criar horário fixo semanal
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {displayed.map((l) => renderLessonRow(l, true))}
                      {sortedStLessons.length > 4 && (
                        <div className="px-4 py-2.5 bg-slate-50/50 dark:bg-[#11162B] text-center">
                          <button
                            onClick={() =>
                              setExpandedStudentIds((prev) =>
                                isExpanded ? prev.filter((id) => id !== student.id) : [...prev, student.id]
                              )
                            }
                            className="text-xs font-semibold text-violet-500 hover:underline"
                          >
                            {isExpanded
                              ? 'Mostrar menos aulas'
                              : `Ver todas as ${sortedStLessons.length} aulas de ${student.fullName} (+${sortedStLessons.length - 4})`}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {unlinkedLessons.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-white dark:bg-[#131830] overflow-hidden">
              <div className="p-4 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-amber-500">
                  Outras Aulas / Sem aluno específico vinculado ({unlinkedLessons.length})
                </h2>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {unlinkedLessons.map((l) => renderLessonRow(l, false))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== INTERACTIVE MONTHLY CALENDAR VIEW ==================== */}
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
              const isToday = cell.iso === todayIso;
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
                        {l.time} {l.studentNames?.[0] || l.className || l.title}
                      </p>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== CHRONOLOGICAL LIST (for List & Calendar modes) ==================== */}
      {displayMode !== 'by_student' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] divide-y divide-slate-100 dark:divide-slate-800">
          {visibleLessons.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm text-slate-500">Nenhuma aula encontrada com os filtros atuais.</p>
              <button
                onClick={() => openCreate({ presetDate: selectedDate || undefined })}
                className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
              >
                + Criar Aula {selectedDate ? `em ${formatDateBR(selectedDate)}` : ''}
              </button>
            </div>
          ) : (
            visibleLessons.map((l) => renderLessonRow(l, false))
          )}
        </div>
      )}

      {/* ==================== WHATSAPP & SCHEDULE (.ICS) SHARE MODAL ==================== */}
      {shareModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <Share2 className="w-4 h-4 text-emerald-500" /> {shareModal.title}
              </h3>
              <button onClick={() => setShareModal(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="text-xs font-semibold block mb-1">
                  Número do WhatsApp (opcional — se vazio, você escolhe o contato no WhatsApp)
                </label>
                <input
                  type="text"
                  value={shareModal.phone || ''}
                  onChange={(e) => setShareModal({ ...shareModal, phone: e.target.value })}
                  placeholder="Ex: 11999998888"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Mensagem pronta para WhatsApp (editável)</label>
                <textarea
                  rows={8}
                  value={shareModal.message}
                  onChange={(e) => setShareModal({ ...shareModal, message: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(shareModal.message).catch(() => {});
                      setCopiedShare(true);
                      notify('success', 'Mensagem copiada para a área de transferência');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    {copiedShare ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedShare ? 'Copiado' : 'Copiar texto'}
                  </button>

                  {shareModal.lessonsForIcs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (shareModal.lessonsForIcs.length === 1) {
                          downloadLessonIcs(shareModal.lessonsForIcs[0]);
                        } else {
                          downloadScheduleCollectionIcs(shareModal.icsLabel, shareModal.lessonsForIcs);
                        }
                        notify('success', 'Arquivo de agenda (.ics) baixado');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 text-sky-500 text-xs font-semibold"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" /> Baixar Agenda (.ics)
                    </button>
                  )}
                </div>

                <a
                  href={buildWhatsAppUrl(shareModal.phone, shareModal.message)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md"
                >
                  <Send className="w-3.5 h-3.5" /> Abrir no WhatsApp
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Attendance Modal */}
      {attendanceLesson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Lista de Frequência — {attendanceLesson.title}</h3>
              <button onClick={() => setAttendanceLesson(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(resolveLessonStudents(attendanceLesson).length > 0
                ? resolveLessonStudents(attendanceLesson)
                : activeStudents
              ).map((st) => {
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

      {/* Create / Edit Lesson Modal with ALL Students, ALL Classes, Recurrence & Resource Connections */}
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

              {/* Target Recipient Picker: Individual/Multiple Students, Class, or ALL Students */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-violet-500" /> Destinatários da Aula *
                  </label>
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-[#131830]">
                    {[
                      { k: 'students', l: `Aluno(s) (${activeStudents.length})` },
                      { k: 'class', l: `Turma (${activeClasses.length})` },
                      { k: 'all_students', l: 'Todos os Alunos' },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.k}
                        onClick={() => setForm({ ...form, targetMode: opt.k as typeof form.targetMode })}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                          form.targetMode === opt.k ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.l}
                      </button>
                    ))}
                  </div>
                </div>

                {form.targetMode === 'students' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={studentPickerQuery}
                        onChange={(e) => setStudentPickerQuery(e.target.value)}
                        placeholder="Filtrar alunos por nome..."
                        className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, selectedStudentIds: activeStudents.map((s) => s.id) })}
                        className="px-2.5 py-1.5 rounded-lg bg-violet-600/15 text-violet-500 text-[11px] font-semibold"
                      >
                        Selecionar todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, selectedStudentIds: [] })}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px]"
                      >
                        Limpar
                      </button>
                    </div>

                    {activeStudents.length === 0 ? (
                      <p className="text-xs text-slate-500">Nenhum aluno cadastrado ainda.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                        {activeStudents
                          .filter(
                            (st) =>
                              !studentPickerQuery.trim() ||
                              st.fullName.toLowerCase().includes(studentPickerQuery.toLowerCase()) ||
                              st.email.toLowerCase().includes(studentPickerQuery.toLowerCase())
                          )
                          .map((st) => {
                            const picked = form.selectedStudentIds.includes(st.id);
                            return (
                              <button
                                type="button"
                                key={st.id}
                                onClick={() =>
                                  setForm({
                                    ...form,
                                    selectedStudentIds: picked
                                      ? form.selectedStudentIds.filter((id) => id !== st.id)
                                      : [...form.selectedStudentIds, st.id],
                                  })
                                }
                                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs border transition-colors ${
                                  picked
                                    ? 'bg-violet-600 text-white border-violet-600'
                                    : 'bg-white dark:bg-[#131830] border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                <span className="truncate font-semibold">{st.fullName}</span>
                                <span className={`text-[10px] shrink-0 ${picked ? 'text-violet-100' : 'text-slate-400'}`}>
                                  {st.cefrLevel}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500">
                      Selecionados: <strong className="text-violet-500">{form.selectedStudentIds.length}</strong> aluno(s)
                    </p>
                  </div>
                )}

                {form.targetMode === 'class' && (
                  <div className="space-y-2">
                    <select
                      value={form.classId}
                      onChange={(e) => setForm({ ...form, classId: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                    >
                      <option value="">Selecione uma turma...</option>
                      {activeClasses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.cefrLevel}) — {(c.studentIds || []).length} aluno(s)
                        </option>
                      ))}
                    </select>
                    {form.classId && (
                      <p className="text-[11px] text-slate-500">
                        Todos os alunos matriculados nesta turma receberão a aula automaticamente no portal e no calendário.
                      </p>
                    )}
                  </div>
                )}

                {form.targetMode === 'all_students' && (
                  <p className="text-xs text-emerald-500 font-semibold">
                    Esta aula será vinculada automaticamente a todos os {activeStudents.length} aluno(s) ativos da plataforma!
                  </p>
                )}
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
                  <label className="text-xs font-semibold block mb-1">Status</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as LessonRecord['status'] })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="scheduled">Agendada</option>
                    <option value="completed">Realizada</option>
                    <option value="cancelled">Cancelada</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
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
