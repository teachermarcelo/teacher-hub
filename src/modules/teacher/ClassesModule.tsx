import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  Calendar,
  Edit3,
  ExternalLink,
  FileCheck2,
  FolderOpen,
  Link2,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Trash2,
  Unlink,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createActivity,
  createClassRoom,
  createLesson,
  createMaterial,
  createRecurringLessons,
  createResourceLink,
  dispatchMaterialAssignment,
  removeStudentAccessFromClassResources,
  syncClassResourcesToStudents,
  updateActivity,
  updateClassRoom,
  updateLesson,
  updateMaterial,
  updateResourceLink,
  updateStudent,
  uploadFileToStorage,
} from '../../services/firestoreService';
import {
  ActivityRecord,
  CEFRLevel,
  ClassRoom,
  CoverTheme,
  LessonRecord,
  MaterialRecord,
  ResourceLink,
} from '../../types/lms';
import { ClassCoverIllustration } from '../../components/ClassCoverIllustration';
import { AvatarBadge } from '../../components/AvatarBadge';
import { formatDateBR, normalizeEmail, sanitizeUrl } from '../../utils/security';

interface Props {
  initialClassId?: string | null;
  onClearInitial?: () => void;
}

type ClassHubTab = 'students' | 'materials' | 'links' | 'lessons' | 'activities';

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const COVER_THEMES: { value: CoverTheme; label: string }[] = [
  { value: 'london', label: 'Londres (Big Ben)' },
  { value: 'liberty', label: 'Nova York (Estátua da Liberdade)' },
  { value: 'nyc', label: 'Manhattan Sunset' },
  { value: 'cambridge', label: 'Acadêmico Roxo' },
];
const WEEKDAYS = [
  { idx: 0, label: 'Dom' },
  { idx: 1, label: 'Seg' },
  { idx: 2, label: 'Ter' },
  { idx: 3, label: 'Qua' },
  { idx: 4, label: 'Qui' },
  { idx: 5, label: 'Sex' },
  { idx: 6, label: 'Sáb' },
];
const ACCEPTED_EXT = '.pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.jpg,.jpeg,.png,.mp3,.mp4,.zip';
const FILE_TYPES = ['PDF', 'DOCX', 'DOC', 'PPTX', 'PPT', 'XLSX', 'XLS', 'JPG', 'PNG', 'MP3', 'MP4', 'ZIP'];

export const ClassesModule: React.FC<Props> = ({ initialClassId, onClearInitial }) => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const { classes, students, lessons, materials, folders, activities, links } = useData();
  const { notify, confirmAction } = useToast();
  const role = isSuperAdmin ? 'admin' : 'teacher';

  const [selectedClassId, setSelectedClassId] = useState<string | null>(initialClassId || null);
  const [hubTab, setHubTab] = useState<ClassHubTab>('students');
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClassRoom | null>(null);
  const [addStudentId, setAddStudentId] = useState('');
  const [syncingClass, setSyncingClass] = useState(false);

  // Assign existing resource selectors inside class hub
  const [assignMatId, setAssignMatId] = useState('');
  const [assignLinkId, setAssignLinkId] = useState('');
  const [assignActId, setAssignActId] = useState('');
  const [uploadingToClass, setUploadingToClass] = useState(false);
  const classFileRef = useRef<HTMLInputElement | null>(null);

  // Quick multi-links form inside class
  const [multiLinkModal, setMultiLinkModal] = useState(false);
  const [multiLinks, setMultiLinks] = useState<{ title: string; url: string; category: string; description: string }[]>([
    { title: '', url: '', category: 'Geral', description: '' },
  ]);

  // Quick Edit Material inside class
  const [editingMat, setEditingMat] = useState<MaterialRecord | null>(null);
  const [editMatForm, setEditMatForm] = useState({ title: '', folder: '', description: '' });

  // Quick Edit Link inside class
  const [editingLink, setEditingLink] = useState<ResourceLink | null>(null);
  const [editLinkForm, setEditLinkForm] = useState({ title: '', url: '', category: 'Geral', description: '' });

  // Quick Lesson Modal inside class
  const [lessonModal, setLessonModal] = useState(false);
  const [editingLesson, setEditingLesson] = useState<LessonRecord | null>(null);
  const [attendanceLesson, setAttendanceLesson] = useState<LessonRecord | null>(null);
  const [lessonForm, setLessonForm] = useState({
    title: '',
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
    status: 'scheduled' as LessonRecord['status'],
  });

  // Quick Activity Modal inside class
  const [activityModal, setActivityModal] = useState(false);
  const [editingAct, setEditingAct] = useState<ActivityRecord | null>(null);
  const [actForm, setActForm] = useState({
    title: '',
    type: 'task' as ActivityRecord['type'],
    description: '',
    dueDate: '',
    maxScore: 100,
    status: 'published' as ActivityRecord['status'],
  });

  const [form, setForm] = useState({
    name: '',
    cefrLevel: 'B1' as CEFRLevel,
    course: 'General English',
    teacherName: profile?.displayName || 'Teacher',
    schedule: 'Ter e Qui · 19:00',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    description: '',
    coverTheme: 'london' as CoverTheme,
    progress: 0,
    studentIds: [] as string[],
  });

  const activeStudents = useMemo(() => students.filter((s) => !s.deleted), [students]);
  const activeMaterials = useMemo(() => materials.filter((m) => !m.deleted && m.status === 'active'), [materials]);
  const activeLinks = useMemo(() => links.filter((l) => !l.deleted && l.status === 'active'), [links]);
  const activeActivities = useMemo(() => activities.filter((a) => !a.deleted), [activities]);

  const filteredClasses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return classes
      .filter((c) => !c.deleted)
      .filter((c) => (showArchived ? c.status === 'archived' : c.status === 'active'))
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.course || '').toLowerCase().includes(q));
  }, [classes, search, showArchived]);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === (selectedClassId || initialClassId)) || null,
    [classes, selectedClassId, initialClassId]
  );

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      cefrLevel: 'A1',
      course: 'General English',
      teacherName: profile?.displayName || 'Teacher',
      schedule: 'Seg e Qua · 18:00',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '',
      description: '',
      coverTheme: 'london',
      progress: 0,
      studentIds: [],
    });
    setModalOpen(true);
  };

  const openEdit = (cls: ClassRoom) => {
    setEditing(cls);
    setForm({
      name: cls.name,
      cefrLevel: cls.cefrLevel,
      course: cls.course || '',
      teacherName: cls.teacherName || profile?.displayName || 'Teacher',
      schedule: cls.schedule || '',
      startDate: cls.startDate || '',
      endDate: cls.endDate || '',
      description: cls.description || '',
      coverTheme: cls.coverTheme || 'london',
      progress: cls.progress || 0,
      studentIds: cls.studentIds || [],
    });
    setModalOpen(true);
  };

  const resolveClassEmails = (cls: ClassRoom, extraEmails: string[] = []) => {
    const enrolledEmails = activeStudents
      .filter((s) => (cls.studentIds || []).includes(s.id))
      .map((s) => s.studentEmail || s.email);
    return Array.from(
      new Set([...enrolledEmails, ...(cls.studentEmails || []), ...extraEmails].map((e) => e.trim().toLowerCase()).filter(Boolean))
    );
  };

  const handleSyncClassPortalAccess = async (cls: ClassRoom) => {
    setSyncingClass(true);
    try {
      const freshEmails = resolveClassEmails(cls);
      await updateClassRoom(cls.id, { studentEmails: freshEmails }, role);
      const count = await syncClassResourcesToStudents(
        cls.id,
        freshEmails,
        { materials, links, folders, lessons, activities },
        role
      );
      notify(
        'success',
        'Acesso dos alunos sincronizado!',
        count > 0
          ? `${count} recurso(s) (materiais, links, aulas/atividades) liberados no Portal do Aluno.`
          : 'Todos os recursos da turma já estão visíveis para os alunos matriculados.'
      );
    } catch {
      notify('error', 'Não foi possível sincronizar os acessos agora');
    } finally {
      setSyncingClass(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !form.name.trim()) return;
    const studentEmails = activeStudents
      .filter((s) => form.studentIds.includes(s.id))
      .map((s) => s.studentEmail);
    try {
      if (editing) {
        await updateClassRoom(editing.id, { ...form, studentEmails }, role);
        await syncClassResourcesToStudents(
          editing.id,
          studentEmails,
          { materials, links, folders, lessons, activities },
          role
        );
        notify('success', 'Turma atualizada', form.name);
      } else {
        await createClassRoom(firebaseUser.uid, { ...form, studentEmails, status: 'active' }, role);
        notify('success', 'Turma criada', form.name);
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Erro ao salvar turma');
    }
  };

  const handleArchiveToggle = async (cls: ClassRoom) => {
    const nextStatus = cls.status === 'active' ? 'archived' : 'active';
    await updateClassRoom(cls.id, { status: nextStatus }, role);
    notify('info', nextStatus === 'archived' ? 'Turma arquivada' : 'Turma reativada');
  };

  const handleTrash = async (cls: ClassRoom) => {
    const ok = await confirmAction({
      title: `Mover "${cls.name}" para a Lixeira?`,
      message: 'Os alunos continuarão cadastrados normalmente e a turma poderá ser recuperada na Lixeira.',
      confirmLabel: 'Mover para Lixeira',
      danger: true,
    });
    if (!ok) return;
    await updateClassRoom(cls.id, { deleted: true }, role);
    if (selectedClass?.id === cls.id) {
      setSelectedClassId(null);
      onClearInitial?.();
    }
    notify('success', 'Turma movida para a Lixeira');
  };

  const handleAddStudentToClass = async (cls: ClassRoom) => {
    if (!addStudentId) return;
    const stu = activeStudents.find((s) => s.id === addStudentId);
    if (!stu) return;
    const nextIds = Array.from(new Set([...(cls.studentIds || []), stu.id]));
    const nextEmails = resolveClassEmails(cls, [stu.studentEmail || stu.email]);
    await updateClassRoom(cls.id, { studentIds: nextIds, studentEmails: nextEmails }, role);
    await updateStudent(stu.id, { classIds: Array.from(new Set([...(stu.classIds || []), cls.id])) }, role);
    await syncClassResourcesToStudents(
      cls.id,
      nextEmails,
      { materials, links, folders, lessons, activities },
      role
    );
    setAddStudentId('');
    notify(
      'success',
      'Aluno adicionado à turma',
      `${stu.fullName} agora participa de ${cls.name} e já pode ver os materiais e links da turma.`
    );
  };

  const handleRemoveStudentFromClass = async (cls: ClassRoom, stuId: string, stuEmail: string) => {
    const normEmail = normalizeEmail(stuEmail);
    await updateClassRoom(
      cls.id,
      {
        studentIds: (cls.studentIds || []).filter((id) => id !== stuId),
        studentEmails: (cls.studentEmails || []).map(normalizeEmail).filter((e) => e !== normEmail),
      },
      role
    );
    const stu = activeStudents.find((s) => s.id === stuId);
    const otherClassIds = (stu?.classIds || []).filter((cid) => cid !== cls.id);
    if (stu) {
      await updateStudent(stu.id, { classIds: otherClassIds }, role);
    }
    const revoked = await removeStudentAccessFromClassResources(
      cls.id,
      stuId,
      normEmail,
      otherClassIds,
      { materials, links, folders, lessons, activities },
      role
    );
    notify(
      'info',
      'Aluno removido da turma',
      revoked > 0
        ? `Acesso revogado em ${revoked} recurso(s) exclusivos desta turma.`
        : 'Matrícula removida com sucesso.'
    );
  };

  // ==================== CLASS HUB RESOURCE HANDLERS ====================
  const handleAssignExistingMaterial = async (cls: ClassRoom) => {
    if (!firebaseUser || !assignMatId) return;
    const mat = activeMaterials.find((m) => m.id === assignMatId);
    if (!mat) return;
    await dispatchMaterialAssignment(
      firebaseUser.uid,
      {
        senderName: profile?.displayName || 'Teacher',
        material: mat,
        targetType: 'class',
        targetName: `Turma ${cls.name}`,
        studentEmails: resolveClassEmails(cls),
        classIdsToAppend: [cls.id],
        studentIdsToAppend: cls.studentIds || [],
      },
      role
    );
    setAssignMatId('');
    notify('success', 'Material atribuído à turma', `"${mat.title}" agora está disponível para ${cls.name}.`);
  };

  const handleUploadMaterialToClass = async (cls: ClassRoom, files: FileList | null) => {
    if (!firebaseUser || !files || files.length === 0) return;
    setUploadingToClass(true);
    let count = 0;
    try {
      const freshEmails = resolveClassEmails(cls);
      for (const file of Array.from(files)) {
        const ext = (file.name.split('.').pop() || 'PDF').toUpperCase();
        const normalizedExt = ext === 'JPEG' ? 'JPG' : ext;
        if (!FILE_TYPES.includes(normalizedExt)) {
          notify('error', `Formato não suportado: ${file.name}`);
          continue;
        }
        const { storageUrl, inlinePreview } = await uploadFileToStorage(file, `materials/${firebaseUser.uid}`);
        const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        await createMaterial(
          firebaseUser.uid,
          {
            title: baseTitle,
            description: `Enviado diretamente na turma ${cls.name}.`,
            fileName: file.name,
            fileType: normalizedExt,
            fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
            folder: cls.name,
            category: 'Apostila',
            version: 1,
            storageUrl,
            inlinePreview,
            accessLevel: 'class',
            assignedClassIds: [cls.id],
            assignedStudentIds: cls.studentIds || [],
            studentEmails: freshEmails,
            status: 'active',
          },
          role
        );
        count++;
      }
      if (count > 0) notify('success', `${count} arquivo(s) anexado(s) à turma`);
    } catch {
      notify('error', 'Falha ao enviar arquivo');
    } finally {
      setUploadingToClass(false);
      if (classFileRef.current) classFileRef.current.value = '';
    }
  };

  const handleUnlinkMaterial = async (cls: ClassRoom, mat: MaterialRecord) => {
    const nextClassIds = (mat.assignedClassIds || []).filter((id) => id !== cls.id);
    const removedClassEmails = new Set(resolveClassEmails(cls));
    const remainingClassEmails = new Set(
      classes
        .filter((c) => !c.deleted && nextClassIds.includes(c.id))
        .flatMap((c) => resolveClassEmails(c))
    );
    const nextEmails = (mat.studentEmails || [])
      .map(normalizeEmail)
      .filter((e) => e && (!removedClassEmails.has(e) || remainingClassEmails.has(e)));
    const nextStudentIds = (mat.assignedStudentIds || []).filter((sid) => {
      if (!(cls.studentIds || []).includes(sid)) return true;
      return classes.some((c) => !c.deleted && nextClassIds.includes(c.id) && (c.studentIds || []).includes(sid));
    });
    await updateMaterial(
      mat.id,
      {
        assignedClassIds: nextClassIds,
        assignedStudentIds: nextStudentIds,
        studentEmails: nextEmails,
        accessLevel: nextEmails.length === 0 ? 'private' : mat.accessLevel || 'class',
      },
      role
    );
    notify('info', 'Material desvinculado e acesso removido dos alunos desta turma');
  };

  const handleAssignExistingLink = async (cls: ClassRoom) => {
    if (!assignLinkId) return;
    const lnk = activeLinks.find((l) => l.id === assignLinkId);
    if (!lnk) return;
    const nextClassIds = Array.from(new Set([...(lnk.assignedClassIds || (lnk.classId ? [lnk.classId] : [])), cls.id]));
    const nextEmails = Array.from(new Set([...(lnk.studentEmails || []), ...resolveClassEmails(cls)]));
    await updateResourceLink(
      lnk.id,
      {
        assignedClassIds: nextClassIds,
        classId: lnk.classId || cls.id,
        className: lnk.className || cls.name,
        studentEmails: nextEmails,
      },
      role
    );
    setAssignLinkId('');
    notify('success', 'Link vinculado à turma', lnk.title);
  };

  const handleSaveMultiLinksToClass = async (e: React.FormEvent, cls: ClassRoom) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const validRows = multiLinks.filter((r) => r.title.trim() && r.url.trim());
    if (validRows.length === 0) {
      notify('error', 'Preencha título e URL de pelo menos um link');
      return;
    }
    const freshEmails = resolveClassEmails(cls);
    let saved = 0;
    for (const row of validRows) {
      const safe = sanitizeUrl(row.url);
      if (!safe) {
        notify('error', `URL inválida ignorada: ${row.url}`);
        continue;
      }
      await createResourceLink(
        firebaseUser.uid,
        {
          collectionName: cls.name,
          folder: cls.name,
          title: row.title.trim(),
          url: safe,
          description: row.description.trim(),
          category: row.category || 'Geral',
          icon: 'globe',
          classId: cls.id,
          className: cls.name,
          assignedClassIds: [cls.id],
          targetLabel: `Turma ${cls.name}`,
          studentEmails: freshEmails,
          orderIndex: activeLinks.length + saved,
          status: 'active',
        },
        role
      );
      saved++;
    }
    if (saved > 0) {
      notify('success', `${saved} link(s) adicionado(s) à turma ${cls.name}`);
      setMultiLinks([{ title: '', url: '', category: 'Geral', description: '' }]);
      setMultiLinkModal(false);
    }
  };

  const handleUnlinkLink = async (cls: ClassRoom, lnk: ResourceLink) => {
    const baseClassIds = lnk.assignedClassIds?.length ? lnk.assignedClassIds : lnk.classId ? [lnk.classId] : [];
    const nextClassIds = baseClassIds.filter((id) => id !== cls.id);
    const removedClassEmails = new Set(resolveClassEmails(cls));
    const remainingClassEmails = new Set(
      classes
        .filter((c) => !c.deleted && nextClassIds.includes(c.id))
        .flatMap((c) => resolveClassEmails(c))
    );
    const nextEmails = (lnk.studentEmails || [])
      .map(normalizeEmail)
      .filter((e) => e && (!removedClassEmails.has(e) || remainingClassEmails.has(e)));
    const primaryNextCls = classes.find((c) => !c.deleted && c.id === nextClassIds[0]);
    const nextLabel =
      nextEmails.length === 0
        ? 'Privado (Só Professor)'
        : primaryNextCls
          ? nextClassIds.length === 1
            ? `Turma ${primaryNextCls.name}`
            : `${nextClassIds.length} turmas`
          : `${nextEmails.length} aluno(s) autorizado(s)`;
    await updateResourceLink(
      lnk.id,
      {
        assignedClassIds: nextClassIds,
        classId: primaryNextCls?.id || '',
        className: primaryNextCls?.name || '',
        studentEmails: nextEmails,
        targetLabel: nextLabel,
      },
      role
    );
    notify('info', 'Link desvinculado e acesso removido dos alunos desta turma');
  };

  const handleSaveClassLesson = async (e: React.FormEvent, cls: ClassRoom) => {
    e.preventDefault();
    if (!firebaseUser || !lessonForm.title.trim()) return;
    const safeMeet = lessonForm.meetingUrl ? sanitizeUrl(lessonForm.meetingUrl) || '' : '';

    // Ensure attached materials & links are also shared with class students
    for (const mid of lessonForm.materialIds) {
      const mat = activeMaterials.find((m) => m.id === mid);
      if (mat && !(mat.assignedClassIds || []).includes(cls.id)) {
        await updateMaterial(
          mat.id,
          {
            assignedClassIds: Array.from(new Set([...(mat.assignedClassIds || []), cls.id])),
            studentEmails: Array.from(new Set([...(mat.studentEmails || []), ...(cls.studentEmails || [])])),
          },
          role
        );
      }
    }
    for (const lid of lessonForm.linkIds) {
      const lnk = activeLinks.find((l) => l.id === lid);
      if (lnk && !(lnk.assignedClassIds || []).includes(cls.id)) {
        await updateResourceLink(
          lnk.id,
          {
            assignedClassIds: Array.from(new Set([...(lnk.assignedClassIds || []), cls.id])),
            studentEmails: Array.from(new Set([...(lnk.studentEmails || []), ...(cls.studentEmails || [])])),
          },
          role
        );
      }
    }

    if (editingLesson) {
      await updateLesson(
        editingLesson.id,
        {
          title: lessonForm.title,
          date: lessonForm.date,
          time: lessonForm.time,
          durationMin: lessonForm.durationMin,
          topic: lessonForm.topic,
          meetingUrl: safeMeet,
          notes: lessonForm.notes,
          scheduleType: lessonForm.scheduleType,
          materialIds: lessonForm.materialIds,
          linkIds: lessonForm.linkIds,
          status: lessonForm.status,
          studentEmails: cls.studentEmails || [],
        },
        role
      );
      notify('success', 'Aula atualizada');
    } else if (lessonForm.scheduleType === 'weekly_fixed') {
      const ids = await createRecurringLessons(
        firebaseUser.uid,
        {
          classId: cls.id,
          className: cls.name,
          title: lessonForm.title,
          date: lessonForm.date,
          time: lessonForm.time,
          durationMin: lessonForm.durationMin,
          topic: lessonForm.topic,
          meetingUrl: safeMeet,
          notes: lessonForm.notes,
          scheduleType: 'weekly_fixed',
          materialIds: lessonForm.materialIds,
          linkIds: lessonForm.linkIds,
          activityIds: [],
          studentEmails: cls.studentEmails || [],
          presentStudentIds: [],
          status: lessonForm.status,
        },
        lessonForm.recurrenceDays,
        lessonForm.weeksCount,
        role
      );
      notify('success', `${ids.length} aulas semanais criadas`, `Série fixa agendada para ${cls.name}.`);
    } else {
      await createLesson(
        firebaseUser.uid,
        {
          classId: cls.id,
          className: cls.name,
          title: lessonForm.title,
          date: lessonForm.date,
          time: lessonForm.time,
          durationMin: lessonForm.durationMin,
          topic: lessonForm.topic,
          meetingUrl: safeMeet,
          notes: lessonForm.notes,
          scheduleType: lessonForm.scheduleType,
          materialIds: lessonForm.materialIds,
          linkIds: lessonForm.linkIds,
          activityIds: [],
          studentEmails: cls.studentEmails || [],
          presentStudentIds: [],
          status: lessonForm.status,
        },
        role
      );
      notify('success', 'Aula agendada na turma');
    }
    setLessonModal(false);
    setEditingLesson(null);
  };

  const handleAssignExistingActivity = async (cls: ClassRoom) => {
    if (!assignActId) return;
    const act = activeActivities.find((a) => a.id === assignActId);
    if (!act) return;
    await updateActivity(
      act.id,
      {
        classId: cls.id,
        className: cls.name,
        studentIds: Array.from(new Set([...(act.studentIds || []), ...(cls.studentIds || [])])),
        studentEmails: Array.from(new Set([...(act.studentEmails || []), ...(cls.studentEmails || [])])),
      },
      role
    );
    setAssignActId('');
    notify('success', 'Atividade atribuída à turma', act.title);
  };

  const handleSaveClassActivity = async (e: React.FormEvent, cls: ClassRoom) => {
    e.preventDefault();
    if (!firebaseUser || !actForm.title.trim()) return;
    if (editingAct) {
      await updateActivity(
        editingAct.id,
        {
          title: actForm.title,
          type: actForm.type,
          description: actForm.description,
          dueDate: actForm.dueDate,
          maxScore: actForm.maxScore,
          status: actForm.status,
        },
        role
      );
      notify('success', 'Atividade atualizada');
    } else {
      await createActivity(
        firebaseUser.uid,
        {
          title: actForm.title,
          type: actForm.type,
          description: actForm.description,
          classId: cls.id,
          className: cls.name,
          cefrLevel: cls.cefrLevel,
          skill: 'general',
          dueDate: actForm.dueDate,
          maxScore: actForm.maxScore,
          maxAttempts: 2,
          studentIds: cls.studentIds || [],
          studentEmails: cls.studentEmails || [],
          questions: [],
          status: actForm.status,
        },
        role
      );
      notify('success', 'Atividade criada para a turma');
    }
    setActivityModal(false);
    setEditingAct(null);
  };

  // ==================== INDIVIDUAL CLASS HUB DASHBOARD ====================
  if (selectedClass) {
    const enrolled = activeStudents.filter((s) => (selectedClass.studentIds || []).includes(s.id));
    const availableStudents = activeStudents.filter((s) => !(selectedClass.studentIds || []).includes(s.id));
    const classLessons = lessons
      .filter((l) => !l.deleted && l.classId === selectedClass.id)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    const classMaterials = materials.filter(
      (m) => !m.deleted && (m.assignedClassIds || []).includes(selectedClass.id)
    );
    const availableMaterials = activeMaterials.filter((m) => !(m.assignedClassIds || []).includes(selectedClass.id));
    const classLinks = links.filter(
      (l) => !l.deleted && ((l.assignedClassIds || []).includes(selectedClass.id) || l.classId === selectedClass.id)
    );
    const availableLinks = activeLinks.filter(
      (l) => !(l.assignedClassIds || []).includes(selectedClass.id) && l.classId !== selectedClass.id
    );
    const classActivities = activities.filter((a) => !a.deleted && a.classId === selectedClass.id);
    const availableActivities = activeActivities.filter((a) => a.classId !== selectedClass.id);

    const tabs: { key: ClassHubTab; label: string; count: number; icon: React.ComponentType<{ className?: string }> }[] = [
      { key: 'students', label: 'Alunos', count: enrolled.length, icon: Users },
      { key: 'materials', label: 'Materiais', count: classMaterials.length, icon: FolderOpen },
      { key: 'links', label: 'Links', count: classLinks.length, icon: Link2 },
      { key: 'lessons', label: 'Aulas', count: classLessons.length, icon: Calendar },
      { key: 'activities', label: 'Atividades', count: classActivities.length, icon: FileCheck2 },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setSelectedClassId(null);
                onClearInitial?.();
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141933]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="font-display text-2xl font-bold">{selectedClass.name}</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                CEFR {selectedClass.cefrLevel} · {selectedClass.schedule || 'Horário flexível'} · Professor:{' '}
                {selectedClass.teacherName}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleSyncClassPortalAccess(selectedClass)}
              disabled={syncingClass}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold"
              title="Liberar todos os materiais, links, aulas e atividades desta turma no Portal do Aluno"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingClass ? 'animate-spin' : ''}`} />
              {syncingClass ? 'Sincronizando...' : 'Sincronizar p/ Alunos'}
            </button>
            <button
              onClick={() => openEdit(selectedClass)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              <Edit3 className="w-3.5 h-3.5" /> Editar turma
            </button>
            <button
              onClick={() => handleArchiveToggle(selectedClass)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              <Archive className="w-3.5 h-3.5" /> {selectedClass.status === 'active' ? 'Arquivar' : 'Reativar'}
            </button>
            <button
              onClick={() => handleTrash(selectedClass)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-500/30 text-rose-500 text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remover
            </button>
          </div>
        </div>

        {/* Cover + Hub Tabs */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 space-y-3 h-fit">
            <ClassCoverIllustration
              theme={selectedClass.coverTheme}
              cefrLevel={selectedClass.cefrLevel}
              className="h-36 w-full"
            />
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {selectedClass.description || 'Sem descrição adicionada.'}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <span className="text-slate-500 block">Início</span>
                <strong>{formatDateBR(selectedClass.startDate)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">Término</span>
                <strong>{formatDateBR(selectedClass.endDate)}</strong>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-center">
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#19203E]">
                <p className="text-lg font-extrabold text-violet-500 tabular-nums">{classMaterials.length + classLinks.length}</p>
                <p className="text-[11px] text-slate-500">Materiais & Links</p>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#19203E]">
                <p className="text-lg font-extrabold text-emerald-500 tabular-nums">{classLessons.length}</p>
                <p className="text-[11px] text-slate-500">Aulas na Turma</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            {/* Hub Navigation Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = hubTab === t.key;
                return (
                  <button
                    key={t.key}
                    onClick={() => setHubTab(t.key)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#19203E]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${active ? 'bg-white/20' : 'bg-slate-200 dark:bg-slate-800'}`}>
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: STUDENTS */}
            {hubTab === 'students' && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold flex items-center gap-2">
                    <Users className="w-4 h-4 text-violet-500" /> Alunos na Turma ({enrolled.length})
                  </h2>
                  <div className="flex items-center gap-2">
                    <select
                      value={addStudentId}
                      onChange={(e) => setAddStudentId(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
                    >
                      <option value="">Adicionar aluno existente...</option>
                      {availableStudents.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName} ({s.cefrLevel})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleAddStudentToClass(selectedClass)}
                      disabled={!addStudentId}
                      className="px-3 py-1.5 rounded-xl bg-violet-600 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Incluir
                    </button>
                  </div>
                </div>

                {enrolled.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">Nenhum aluno vinculado a esta turma.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {enrolled.map((st) => (
                      <div key={st.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-[#19203E]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AvatarBadge name={st.fullName} photoUrl={st.photoUrl} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{st.fullName}</p>
                            <p className="text-[11px] text-slate-500 truncate">{st.cefrLevel} · {st.overallProgress}%</p>
                          </div>
                        </div>
                        <button
                          onClick={() => handleRemoveStudentFromClass(selectedClass, st.id, st.studentEmail)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                          title="Remover da turma"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: MATERIALS IN CLASS */}
            {hubTab === 'materials' && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-violet-500" /> Materiais da Turma ({classMaterials.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={assignMatId}
                      onChange={(e) => setAssignMatId(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 max-w-[200px]"
                    >
                      <option value="">Atribuir material existente...</option>
                      {availableMaterials.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title} ({m.fileType})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleAssignExistingMaterial(selectedClass)}
                      disabled={!assignMatId}
                      className="px-3 py-1.5 rounded-xl bg-violet-600 disabled:opacity-40 text-white text-xs font-semibold"
                    >
                      Atribuir
                    </button>
                    <input
                      ref={classFileRef}
                      type="file"
                      multiple
                      accept={ACCEPTED_EXT}
                      onChange={(e) => handleUploadMaterialToClass(selectedClass, e.target.files)}
                      className="hidden"
                    />
                    <button
                      onClick={() => classFileRef.current?.click()}
                      disabled={uploadingToClass}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <Upload className="w-3.5 h-3.5" /> {uploadingToClass ? 'Enviando...' : 'Upload Novo'}
                    </button>
                  </div>
                </div>

                {classMaterials.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Nenhum material atribuído. Escolha da biblioteca ou faça upload direto para esta turma.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {classMaterials.map((m) => (
                      <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">
                            {m.title} <span className="text-violet-500 font-semibold">({m.fileType})</span>
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            Pasta: {m.folder} · {m.fileName} · v{m.version}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              setEditingMat(m);
                              setEditMatForm({ title: m.title, folder: m.folder, description: m.description || '' });
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                            title="Editar material"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleUnlinkMaterial(selectedClass, m)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500"
                            title="Desvincular da turma"
                          >
                            <Unlink className="w-4 h-4" />
                          </button>
                          <button
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: 'Mover material para Lixeira?',
                                message: `"${m.title}" será movido para a Lixeira.`,
                                confirmLabel: 'Mover',
                                danger: true,
                              });
                              if (ok) {
                                await updateMaterial(m.id, { deleted: true }, role);
                                notify('success', 'Material movido para Lixeira');
                              }
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                            title="Remover (Lixeira)"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: LINKS IN CLASS */}
            {hubTab === 'links' && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-sky-500" /> Links da Turma ({classLinks.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={assignLinkId}
                      onChange={(e) => setAssignLinkId(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 max-w-[200px]"
                    >
                      <option value="">Atribuir link existente...</option>
                      {availableLinks.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.title} ({l.category})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleAssignExistingLink(selectedClass)}
                      disabled={!assignLinkId}
                      className="px-3 py-1.5 rounded-xl bg-violet-600 disabled:opacity-40 text-white text-xs font-semibold"
                    >
                      Atribuir
                    </button>
                    <button
                      onClick={() => {
                        setMultiLinks([{ title: '', url: '', category: 'Geral', description: '' }]);
                        setMultiLinkModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" /> Inserir Links
                    </button>
                  </div>
                </div>

                {classLinks.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    Nenhum link vinculado ainda. Atribua links existentes ou insira múltiplos links para esta turma.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {classLinks.map((lnk) => (
                      <div key={lnk.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <a
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                          >
                            {lnk.title} <ExternalLink className="w-3 h-3" />
                          </a>
                          <p className="text-[11px] text-slate-500 truncate">
                            {lnk.category} · {lnk.url}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              setEditingLink(lnk);
                              setEditLinkForm({
                                title: lnk.title,
                                url: lnk.url,
                                category: lnk.category,
                                description: lnk.description || '',
                              });
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                            title="Editar link"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleUnlinkLink(selectedClass, lnk)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500"
                            title="Desvincular da turma"
                          >
                            <Unlink className="w-4 h-4" />
                          </button>
                          <button
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: 'Mover link para Lixeira?',
                                message: `"${lnk.title}" será movido para a Lixeira.`,
                                confirmLabel: 'Mover',
                                danger: true,
                              });
                              if (ok) {
                                await updateResourceLink(lnk.id, { deleted: true }, role);
                                notify('success', 'Link movido para Lixeira');
                              }
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                            title="Remover link"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: LESSONS IN CLASS */}
            {hubTab === 'lessons' && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-blue-500" /> Aulas da Turma ({classLessons.length})
                  </h2>
                  <button
                    onClick={() => {
                      setEditingLesson(null);
                      setLessonForm({
                        title: '',
                        date: new Date().toISOString().slice(0, 10),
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
                        status: 'scheduled',
                      });
                      setLessonModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agendar / Aula Semanal Fixa
                  </button>
                </div>

                {classLessons.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">Nenhuma aula agendada para esta turma.</p>
                ) : (
                  <div className="space-y-2">
                    {classLessons.map((l) => (
                      <div key={l.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold truncate">{l.title}</span>
                            {l.scheduleType === 'weekly_fixed' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-500">
                                <Repeat className="w-3 h-3" /> Semanal Fixa
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {formatDateBR(l.date)} às {l.time} · {l.durationMin} min · {(l.materialIds || []).length} mat · {(l.linkIds || []).length} links
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => setAttendanceLesson(l)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/15 text-emerald-500 text-[11px] font-semibold"
                          >
                            <UserCheck className="w-3.5 h-3.5" /> ({l.presentStudentIds?.length || 0})
                          </button>
                          <button
                            onClick={() => {
                              setEditingLesson(l);
                              setLessonForm({
                                title: l.title,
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
                                status: l.status,
                              });
                              setLessonModal(true);
                            }}
                            className="p-1.5 text-slate-400 hover:text-blue-500"
                            title="Editar aula"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: 'Mover aula para Lixeira?',
                                message: `Deseja remover "${l.title}"?`,
                                confirmLabel: 'Remover',
                                danger: true,
                              });
                              if (ok) {
                                await updateLesson(l.id, { deleted: true }, role);
                                notify('success', 'Aula movida para Lixeira');
                              }
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-500"
                            title="Remover aula"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: ACTIVITIES IN CLASS */}
            {hubTab === 'activities' && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-emerald-500" /> Atividades da Turma ({classActivities.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={assignActId}
                      onChange={(e) => setAssignActId(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 max-w-[200px]"
                    >
                      <option value="">Atribuir atividade existente...</option>
                      {availableActivities.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.title} ({a.type})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => handleAssignExistingActivity(selectedClass)}
                      disabled={!assignActId}
                      className="px-3 py-1.5 rounded-xl bg-violet-600 disabled:opacity-40 text-white text-xs font-semibold"
                    >
                      Atribuir
                    </button>
                    <button
                      onClick={() => {
                        setEditingAct(null);
                        setActForm({
                          title: '',
                          type: 'task',
                          description: '',
                          dueDate: '',
                          maxScore: 100,
                          status: 'published',
                        });
                        setActivityModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" /> Nova Atividade
                    </button>
                  </div>
                </div>

                {classActivities.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">Nenhuma atividade vinculada a esta turma.</p>
                ) : (
                  <div className="space-y-2">
                    {classActivities.map((a) => (
                      <div key={a.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{a.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {a.type.toUpperCase()} · Prazo: {formatDateBR(a.dueDate)} · {a.maxScore} pts · {a.status}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingAct(a);
                              setActForm({
                                title: a.title,
                                type: a.type,
                                description: a.description || '',
                                dueDate: a.dueDate || '',
                                maxScore: a.maxScore,
                                status: a.status,
                              });
                              setActivityModal(true);
                            }}
                            className="p-1.5 text-slate-400 hover:text-blue-500"
                            title="Editar"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={async () => {
                              await updateActivity(a.id, { classId: '', className: '' }, role);
                              notify('info', 'Atividade desvinculada da turma');
                            }}
                            className="p-1.5 text-slate-400 hover:text-amber-500"
                            title="Desvincular"
                          >
                            <Unlink className="w-4 h-4" />
                          </button>
                          <button
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: 'Mover atividade para Lixeira?',
                                message: `Deseja remover "${a.title}"?`,
                                confirmLabel: 'Mover',
                                danger: true,
                              });
                              if (ok) {
                                await updateActivity(a.id, { deleted: true }, role);
                                notify('success', 'Atividade movida para Lixeira');
                              }
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-500"
                            title="Remover"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Multi-links Modal for Class */}
        {multiLinkModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
            <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Inserir Links Múltiplos em {selectedClass.name}</h3>
                <button onClick={() => setMultiLinkModal(false)}><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={(e) => handleSaveMultiLinksToClass(e, selectedClass)} className="space-y-3 max-h-[70vh] overflow-y-auto">
                {multiLinks.map((row, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                      <span>Link #{idx + 1}</span>
                      {multiLinks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setMultiLinks(multiLinks.filter((_, i) => i !== idx))}
                          className="text-rose-500"
                        >
                          Remover linha
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        required
                        type="text"
                        placeholder="Título do link *"
                        value={row.title}
                        onChange={(e) =>
                          setMultiLinks(multiLinks.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r)))
                        }
                        className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#141933] border border-slate-200 dark:border-slate-700"
                      />
                      <input
                        required
                        type="url"
                        placeholder="https://..."
                        value={row.url}
                        onChange={(e) =>
                          setMultiLinks(multiLinks.map((r, i) => (i === idx ? { ...r, url: e.target.value } : r)))
                        }
                        className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#141933] border border-slate-200 dark:border-slate-700"
                      />
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setMultiLinks([...multiLinks, { title: '', url: '', category: 'Geral', description: '' }])}
                  className="text-xs font-semibold text-violet-500 hover:underline inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar outro link
                </button>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setMultiLinkModal(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">
                    Cancelar
                  </button>
                  <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                    Salvar {multiLinks.length} Link(s)
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Quick Edit Material Modal */}
        {editingMat && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Editar Material</h3>
                <button onClick={() => setEditingMat(null)}><X className="w-5 h-5" /></button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await updateMaterial(editingMat.id, editMatForm, role);
                  setEditingMat(null);
                  notify('success', 'Material atualizado');
                }}
                className="space-y-3"
              >
                <input required type="text" value={editMatForm.title} onChange={(e) => setEditMatForm({ ...editMatForm, title: e.target.value })} placeholder="Título" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <input type="text" value={editMatForm.folder} onChange={(e) => setEditMatForm({ ...editMatForm, folder: e.target.value })} placeholder="Pasta" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <textarea rows={2} value={editMatForm.description} onChange={(e) => setEditMatForm({ ...editMatForm, description: e.target.value })} placeholder="Descrição" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingMat(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                  <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Quick Edit Link Modal */}
        {editingLink && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Editar Link</h3>
                <button onClick={() => setEditingLink(null)}><X className="w-5 h-5" /></button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await updateResourceLink(editingLink.id, editLinkForm, role);
                    setEditingLink(null);
                    notify('success', 'Link atualizado');
                  } catch (err) {
                    notify('error', err instanceof Error ? err.message : 'URL inválida');
                  }
                }}
                className="space-y-3"
              >
                <input required type="text" value={editLinkForm.title} onChange={(e) => setEditLinkForm({ ...editLinkForm, title: e.target.value })} placeholder="Título" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <input required type="url" value={editLinkForm.url} onChange={(e) => setEditLinkForm({ ...editLinkForm, url: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <input type="text" value={editLinkForm.category} onChange={(e) => setEditLinkForm({ ...editLinkForm, category: e.target.value })} placeholder="Categoria" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingLink(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                  <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Quick Lesson Modal inside Class */}
        {lessonModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
            <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4 max-h-[88vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">
                  {editingLesson ? 'Editar Aula' : `Nova Aula — ${selectedClass.name}`}
                </h3>
                <button onClick={() => setLessonModal(false)}><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={(e) => handleSaveClassLesson(e, selectedClass)} className="space-y-3">
                <input required type="text" placeholder="Título da aula *" value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />

                {!editingLesson && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { k: 'single', l: 'Avulsa' },
                      { k: 'weekly_fixed', l: 'Semanal Fixa' },
                      { k: 'scheduled_program', l: 'Programada' },
                    ].map((t) => (
                      <button
                        type="button"
                        key={t.k}
                        onClick={() => setLessonForm({ ...lessonForm, scheduleType: t.k as typeof lessonForm.scheduleType })}
                        className={`py-2 rounded-xl text-xs font-semibold border ${
                          lessonForm.scheduleType === t.k ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {t.l}
                      </button>
                    ))}
                  </div>
                )}

                {!editingLesson && lessonForm.scheduleType === 'weekly_fixed' && (
                  <div className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/20 space-y-2">
                    <p className="text-xs font-bold text-violet-500">Dias fixos da semana + duração da série</p>
                    <div className="flex flex-wrap gap-1.5">
                      {WEEKDAYS.map((d) => {
                        const active = lessonForm.recurrenceDays.includes(d.idx);
                        return (
                          <button
                            type="button"
                            key={d.idx}
                            onClick={() =>
                              setLessonForm({
                                ...lessonForm,
                                recurrenceDays: active
                                  ? lessonForm.recurrenceDays.filter((x) => x !== d.idx)
                                  : [...lessonForm.recurrenceDays, d.idx],
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                              active ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span>Repetir por:</span>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        value={lessonForm.weeksCount}
                        onChange={(e) => setLessonForm({ ...lessonForm, weeksCount: Number(e.target.value) })}
                        className="w-16 px-2 py-1 rounded-lg bg-white dark:bg-[#141933] border border-slate-300 dark:border-slate-700"
                      />
                      <span>semanas</span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <input required type="date" value={lessonForm.date} onChange={(e) => setLessonForm({ ...lessonForm, date: e.target.value })} className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                  <input required type="time" value={lessonForm.time} onChange={(e) => setLessonForm({ ...lessonForm, time: e.target.value })} className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                  <input type="number" min={15} max={240} value={lessonForm.durationMin} onChange={(e) => setLessonForm({ ...lessonForm, durationMin: Number(e.target.value) })} placeholder="Min" className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>

                <input type="url" placeholder="Link da aula online (Meet/Zoom)" value={lessonForm.meetingUrl} onChange={(e) => setLessonForm({ ...lessonForm, meetingUrl: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />

                <div>
                  <p className="text-xs font-semibold mb-1.5">Conectar Materiais existentes ({lessonForm.materialIds.length})</p>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {activeMaterials.map((m) => {
                      const picked = lessonForm.materialIds.includes(m.id);
                      return (
                        <button
                          type="button"
                          key={m.id}
                          onClick={() =>
                            setLessonForm({
                              ...lessonForm,
                              materialIds: picked
                                ? lessonForm.materialIds.filter((id) => id !== m.id)
                                : [...lessonForm.materialIds, m.id],
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                            picked ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {m.title}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold mb-1.5">Conectar Links existentes ({lessonForm.linkIds.length})</p>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {activeLinks.map((lnk) => {
                      const picked = lessonForm.linkIds.includes(lnk.id);
                      return (
                        <button
                          type="button"
                          key={lnk.id}
                          onClick={() =>
                            setLessonForm({
                              ...lessonForm,
                              linkIds: picked
                                ? lessonForm.linkIds.filter((id) => id !== lnk.id)
                                : [...lessonForm.linkIds, lnk.id],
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
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setLessonModal(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                  <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar Aula</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Attendance Modal inside Class */}
        {attendanceLesson && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Chamada — {attendanceLesson.title}</h3>
                <button onClick={() => setAttendanceLesson(null)}><X className="w-5 h-5" /></button>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {enrolled.map((st) => {
                  const present = (attendanceLesson.presentStudentIds || []).includes(st.id);
                  return (
                    <label key={st.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#19203E] cursor-pointer">
                      <span className="text-xs font-semibold">{st.fullName}</span>
                      <input
                        type="checkbox"
                        checked={present}
                        onChange={async () => {
                          const next = present
                            ? (attendanceLesson.presentStudentIds || []).filter((id) => id !== st.id)
                            : [...(attendanceLesson.presentStudentIds || []), st.id];
                          await updateLesson(attendanceLesson.id, { presentStudentIds: next }, role);
                          setAttendanceLesson({ ...attendanceLesson, presentStudentIds: next });
                        }}
                        className="accent-emerald-500 w-4 h-4"
                      />
                    </label>
                  );
                })}
              </div>
              <button onClick={() => setAttendanceLesson(null)} className="w-full py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                Concluir Chamada
              </button>
            </div>
          </div>
        )}

        {/* Quick Activity Modal inside Class */}
        {activityModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">
                  {editingAct ? 'Editar Atividade' : `Nova Atividade — ${selectedClass.name}`}
                </h3>
                <button onClick={() => setActivityModal(false)}><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={(e) => handleSaveClassActivity(e, selectedClass)} className="space-y-3">
                <input required type="text" placeholder="Título *" value={actForm.title} onChange={(e) => setActForm({ ...actForm, title: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={actForm.type} onChange={(e) => setActForm({ ...actForm, type: e.target.value as ActivityRecord['type'] })} className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="task">Tarefa</option>
                    <option value="exercise">Exercício</option>
                    <option value="quiz">Quiz</option>
                    <option value="assessment">Avaliação</option>
                  </select>
                  <input type="number" min={1} max={1000} value={actForm.maxScore} onChange={(e) => setActForm({ ...actForm, maxScore: Number(e.target.value) })} className="px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <input type="date" value={actForm.dueDate} onChange={(e) => setActForm({ ...actForm, dueDate: e.target.value })} className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <textarea rows={2} placeholder="Instruções..." value={actForm.description} onChange={(e) => setActForm({ ...actForm, description: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setActivityModal(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                  <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== CLASSES GRID ====================
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Minhas Turmas</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Organize turmas por nível CEFR e gerencie alunos, materiais, links, aulas e atividades em cada turma.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold shadow-md shadow-violet-600/20"
        >
          <Plus className="w-4 h-4" /> Nova Turma
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar turma..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#131830] border border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setShowArchived(false)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${!showArchived ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
          >
            Ativas
          </button>
          <button
            onClick={() => setShowArchived(true)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${showArchived ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
          >
            Arquivadas
          </button>
        </div>
      </div>

      {filteredClasses.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-12 text-center">
          <BookOpen className="w-10 h-10 text-violet-500 mx-auto mb-3 opacity-70" />
          <p className="text-sm font-semibold">Nenhuma turma {showArchived ? 'arquivada' : 'ativa'} encontrada.</p>
          <button onClick={openCreate} className="mt-4 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
            + Criar Turma
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredClasses.map((cls) => (
            <div
              key={cls.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-4 hover:border-violet-500/60 transition-colors"
            >
              <div>
                <button onClick={() => setSelectedClassId(cls.id)} className="w-full text-left">
                  <ClassCoverIllustration theme={cls.coverTheme} cefrLevel={cls.cefrLevel} className="h-32 w-full" />
                  <h3 className="font-display text-base font-bold mt-3 text-slate-900 dark:text-white">{cls.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {cls.course} · {cls.schedule || 'Sem horário'}
                  </p>
                </button>
                <div className="mt-3 flex items-center gap-2">
                  <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500"
                      style={{ width: `${cls.progress || 0}%` }}
                    />
                  </div>
                  <span className="text-xs font-bold tabular-nums">{cls.progress || 0}%</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                  {cls.studentIds?.length || 0} aluno(s)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setSelectedClassId(cls.id)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
                  >
                    Abrir Hub
                  </button>
                  <button onClick={() => openEdit(cls)} className="p-1.5 text-slate-400 hover:text-blue-500">
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleTrash(cls)} className="p-1.5 text-slate-400 hover:text-rose-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Create / Edit Class */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">{editing ? 'Editar Turma' : 'Nova Turma'}</h2>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold block mb-1">Nome da turma *</label>
                  <input required type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex: B1 – Intermediate" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Nível CEFR</label>
                  <select value={form.cefrLevel} onChange={(e) => setForm({ ...form, cefrLevel: e.target.value as CEFRLevel })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    {CEFR_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Curso</label>
                  <input type="text" value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Horários</label>
                  <input type="text" value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })} placeholder="Ter e Qui · 19:30" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Data de início</label>
                  <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Data de término</label>
                  <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Tema visual da capa</label>
                  <select value={form.coverTheme} onChange={(e) => setForm({ ...form, coverTheme: e.target.value as CoverTheme })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    {COVER_THEMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Progresso do curso ({form.progress}%)</label>
                  <input type="range" min={0} max={100} value={form.progress} onChange={(e) => setForm({ ...form, progress: Number(e.target.value) })} className="w-full accent-violet-600 mt-2" />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Descrição pedagógica</label>
                <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-2">Alunos participantes</label>
                <div className="flex flex-wrap gap-2">
                  {activeStudents.map((st) => {
                    const active = form.studentIds.includes(st.id);
                    return (
                      <button
                        type="button"
                        key={st.id}
                        onClick={() =>
                          setForm({
                            ...form,
                            studentIds: active
                              ? form.studentIds.filter((id) => id !== st.id)
                              : [...form.studentIds, st.id],
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                          active ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {st.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm">Cancelar</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold">Salvar Turma</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
