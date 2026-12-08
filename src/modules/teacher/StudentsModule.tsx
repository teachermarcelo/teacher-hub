import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  CheckSquare,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Folder,
  KeyRound,
  Link2,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Unlink,
  UserPlus,
  X,
} from 'lucide-react';
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { provisionEmailPasswordAccount, sendAccountPasswordReset } from '../../lib/firebase';
import {
  createStudent,
  dispatchMaterialAssignment,
  logAudit,
  propagateStudentEmailAcrossResources,
  revokeStudentFromFolderCascade,
  revokeStudentFromLink,
  revokeStudentFromMaterial,
  sendMessage,
  transferItemToStudent,
  updateClassRoom,
  updateResourceLink,
  updateStudent,
} from '../../services/firestoreService';
import { CEFRLevel, EnglishSkills, StudentRecord } from '../../types/lms';
import { AvatarBadge } from '../../components/AvatarBadge';
import { buildWhatsAppUrl, exportToCsv, formatDateBR, normalizeEmail } from '../../utils/security';
import { detectNamedStudentInLabel } from '../../utils/accessAudit';

interface Props {
  initialStudentId?: string | null;
  onClearInitial?: () => void;
  globalSearch?: string;
}

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const DEFAULT_SKILLS: EnglishSkills = {
  listening: 75,
  speaking: 70,
  reading: 78,
  writing: 72,
  grammar: 74,
  vocabulary: 76,
  pronunciation: 70,
};

type StudentTab =
  | 'overview'
  | 'profile'
  | 'classes'
  | 'lessons'
  | 'materials'
  | 'activities'
  | 'corrections'
  | 'grades'
  | 'attendance'
  | 'progress'
  | 'history'
  | 'communication';

export const StudentsModule: React.FC<Props> = ({ initialStudentId, onClearInitial, globalSearch = '' }) => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const { students, classes, lessons, materials, folders, activities, submissions, links, messages } = useData();
  const { notify, confirmAction } = useToast();

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(initialStudentId || null);
  const [activeTab, setActiveTab] = useState<StudentTab>('overview');
  const [search, setSearch] = useState(globalSearch);
  const [filterCefr, setFilterCefr] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'name' | 'progress' | 'attendance'>('name');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [quickLinkMaterialId, setQuickLinkMaterialId] = useState('');
  const [quickLinkUrlId, setQuickLinkUrlId] = useState('');

  // Form Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [saving, setSaving] = useState(false);

  // Student Email/Password Login Provisioning State
  const [createLoginNow, setCreateLoginNow] = useState(true);
  const [loginPassword, setLoginPassword] = useState('');
  const [accessModalStudent, setAccessModalStudent] = useState<StudentRecord | null>(null);
  const [accessEmail, setAccessEmail] = useState('');
  const [accessPassword, setAccessPassword] = useState('');
  const [provisioningAccess, setProvisioningAccess] = useState(false);
  const [createdAccessResult, setCreatedAccessResult] = useState<{ email: string; password: string } | null>(null);

  const generateStrongPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';
    let pass = 'Thp@';
    const arr = new Uint32Array(6);
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) {
      pass += chars[arr[i] % chars.length];
    }
    return pass;
  };

  const generateStudentEmail = (name: string) => {
    const base = (name || 'aluno')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 24) || 'aluno';
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const suffix = String(100 + (arr[0] % 900));
    return `${base}.${suffix}@aluno.teacherhub.pro`;
  };

  const [form, setForm] = useState({
    fullName: '',
    photoUrl: '',
    birthDate: '',
    email: '',
    phone: '',
    whatsapp: '',
    address: '',
    guardianName: '',
    guardianContact: '',
    enrollmentDate: new Date().toISOString().slice(0, 10),
    learningGoal: '',
    cefrLevel: 'B1' as CEFRLevel,
    course: 'General English',
    classIds: [] as string[],
    status: 'active' as StudentRecord['status'],
    pedagogicalNotes: '',
    overallProgress: 75,
    attendanceRate: 95,
    skills: { ...DEFAULT_SKILLS },
  });

  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted), [classes]);

  const filteredStudents = useMemo(() => {
    const q = (search || globalSearch).trim().toLowerCase();
    return students
      .filter((s) => !s.deleted)
      .filter((s) => (filterCefr === 'all' ? true : s.cefrLevel === filterCefr))
      .filter((s) => (filterStatus === 'all' ? true : s.status === filterStatus))
      .filter(
        (s) =>
          !q ||
          s.fullName.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          s.course.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        if (sortBy === 'progress') return (b.overallProgress || 0) - (a.overallProgress || 0);
        if (sortBy === 'attendance') return (b.attendanceRate || 0) - (a.attendanceRate || 0);
        return a.fullName.localeCompare(b.fullName);
      });
  }, [students, search, globalSearch, filterCefr, filterStatus, sortBy]);

  const pageSize = 8;
  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const paginatedStudents = filteredStudents.slice((page - 1) * pageSize, page * pageSize);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === (selectedStudentId || initialStudentId)) || null,
    [students, selectedStudentId, initialStudentId]
  );

  const openCreateModal = () => {
    setEditingStudent(null);
    setCreateLoginNow(true);
    setLoginPassword(generateStrongPassword());
    setForm({
      fullName: '',
      photoUrl: '',
      birthDate: '',
      email: '',
      phone: '',
      whatsapp: '',
      address: '',
      guardianName: '',
      guardianContact: '',
      enrollmentDate: new Date().toISOString().slice(0, 10),
      learningGoal: '',
      cefrLevel: 'A2',
      course: 'General English',
      classIds: [],
      status: 'active',
      pedagogicalNotes: '',
      overallProgress: 60,
      attendanceRate: 100,
      skills: { ...DEFAULT_SKILLS },
    });
    setModalOpen(true);
  };

  const openEditModal = (st: StudentRecord) => {
    setEditingStudent(st);
    setCreateLoginNow(false);
    setLoginPassword('');
    setForm({
      fullName: st.fullName,
      photoUrl: st.photoUrl || '',
      birthDate: st.birthDate || '',
      email: st.email,
      phone: st.phone || '',
      whatsapp: st.whatsapp || '',
      address: st.address || '',
      guardianName: st.guardianName || '',
      guardianContact: st.guardianContact || '',
      enrollmentDate: st.enrollmentDate || '',
      learningGoal: st.learningGoal || '',
      cefrLevel: st.cefrLevel,
      course: st.course,
      classIds: st.classIds || [],
      status: st.status,
      pedagogicalNotes: st.pedagogicalNotes || '',
      overallProgress: st.overallProgress ?? 0,
      attendanceRate: st.attendanceRate ?? 100,
      skills: { ...DEFAULT_SKILLS, ...(st.skills || {}) },
    });
    setModalOpen(true);
  };

  const openAccessModal = (st: StudentRecord) => {
    setAccessModalStudent(st);
    setAccessEmail(st.email);
    setAccessPassword(generateStrongPassword());
    setCreatedAccessResult(null);
  };

  const handleProvisionAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessModalStudent) return;
    setProvisioningAccess(true);
    const role = isSuperAdmin ? 'admin' : 'teacher';
    try {
      const cleanEmail = accessEmail.trim().toLowerCase();
      const res = await provisionEmailPasswordAccount(cleanEmail, accessPassword, accessModalStudent.fullName);
      if (res.ok) {
        const oldEmail = accessModalStudent.email.toLowerCase();
        if (cleanEmail !== oldEmail) {
          await updateStudent(accessModalStudent.id, { email: cleanEmail, hasLoginAccount: true }, role);
        } else {
          await updateStudent(accessModalStudent.id, { hasLoginAccount: true }, role);
        }
        await propagateStudentEmailAcrossResources(
          accessModalStudent.id,
          oldEmail,
          cleanEmail,
          accessModalStudent.classIds || [],
          { classes, materials, links, folders, lessons, activities },
          role
        );
        await logAudit('CREATE_STUDENT_LOGIN', 'student', `Criou acesso com senha para ${cleanEmail}`, accessModalStudent.id, role);
        setCreatedAccessResult({ email: cleanEmail, password: accessPassword });
        notify('success', 'Acesso do aluno criado!', res.message);
      } else if (res.code === 'auth/email-already-in-use') {
        await updateStudent(accessModalStudent.id, { hasLoginAccount: true }, role);
        notify(
          'info',
          'E-mail já possui senha cadastrada',
          'Clique em "Gerar e-mail" para criar um novo login exclusivo agora, ou envie redefinição de senha.'
        );
      } else {
        notify('error', 'Atenção ao criar acesso', res.message);
      }
    } finally {
      setProvisioningAccess(false);
    }
  };

  const syncStudentToClasses = async (studentId: string, studentEmail: string, targetClassIds: string[]) => {
    const role = isSuperAdmin ? 'admin' : 'teacher';
    const normEmail = studentEmail.trim().toLowerCase();
    for (const cls of activeClasses) {
      const shouldContain = targetClassIds.includes(cls.id);
      const currentlyContains = (cls.studentIds || []).includes(studentId);
      const hasEmail = (cls.studentEmails || []).map((e) => e.toLowerCase()).includes(normEmail);
      if (shouldContain && (!currentlyContains || !hasEmail)) {
        await updateClassRoom(
          cls.id,
          {
            studentIds: Array.from(new Set([...(cls.studentIds || []), studentId])),
            studentEmails: Array.from(new Set([...(cls.studentEmails || []), normEmail])),
          },
          role
        );
      } else if (!shouldContain && currentlyContains) {
        await updateClassRoom(
          cls.id,
          {
            studentIds: (cls.studentIds || []).filter((id) => id !== studentId),
            studentEmails: (cls.studentEmails || []).filter((e) => e.toLowerCase() !== normEmail),
          },
          role
        );
      }
    }
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !form.fullName.trim() || !form.email.trim()) {
      notify('error', 'Campos obrigatórios', 'Preencha nome completo e e-mail do aluno.');
      return;
    }
    setSaving(true);
    const role = isSuperAdmin ? 'admin' : 'teacher';
    try {
      const avgSkills = Math.round(
        Object.values(form.skills).reduce((a, b) => a + Number(b || 0), 0) / 7
      );
      let provisionedOk = false;
      if (createLoginNow && loginPassword.trim().length >= 6) {
        const prov = await provisionEmailPasswordAccount(form.email, loginPassword.trim(), form.fullName);
        if (prov.ok) {
          provisionedOk = true;
        } else if (prov.code === 'auth/email-already-in-use') {
          provisionedOk = true;
          notify('info', 'Login já existente', 'O aluno já possui conta com este e-mail.');
        } else {
          notify('error', 'Aluno salvo, mas acesso não ativado', prov.message);
        }
      }

      if (editingStudent) {
        await updateStudent(
          editingStudent.id,
          {
            ...form,
            overallProgress: form.overallProgress || avgSkills,
            hasLoginAccount: provisionedOk ? true : editingStudent.hasLoginAccount,
          },
          role
        );
        await syncStudentToClasses(editingStudent.id, form.email, form.classIds);
        await propagateStudentEmailAcrossResources(
          editingStudent.id,
          editingStudent.email,
          form.email,
          form.classIds,
          { classes, materials, links, folders, lessons, activities },
          role
        );
        notify('success', 'Aluno atualizado', provisionedOk ? `${form.fullName} salvo e acesso com senha criado.` : `${form.fullName} salvo com sucesso.`);
      } else {
        const newId = await createStudent(
          firebaseUser.uid,
          { ...form, overallProgress: form.overallProgress || avgSkills, hasLoginAccount: provisionedOk },
          role
        );
        await syncStudentToClasses(newId, form.email, form.classIds);
        await propagateStudentEmailAcrossResources(
          newId,
          '',
          form.email,
          form.classIds,
          { classes, materials, links, folders, lessons, activities },
          role
        );
        notify(
          'success',
          'Aluno cadastrado',
          provisionedOk
            ? `${form.fullName} cadastrado com e-mail e senha ativos!`
            : `${form.fullName} adicionado sem duplicação.`
        );
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Erro ao salvar aluno');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveToTrash = async (ids: string[]) => {
    const ok = await confirmAction({
      title: 'Mover aluno(s) para a Lixeira?',
      message: `Os ${ids.length} registro(s) selecionado(s) poderão ser restaurados depois na Lixeira.`,
      confirmLabel: 'Mover para Lixeira',
      danger: true,
    });
    if (!ok) return;
    const role = isSuperAdmin ? 'admin' : 'teacher';
    try {
      for (const id of ids) {
        await updateStudent(id, { deleted: true }, role);
      }
      setSelectedIds([]);
      if (selectedStudent && ids.includes(selectedStudent.id)) {
        setSelectedStudentId(null);
        onClearInitial?.();
      }
      notify('success', 'Movido para a Lixeira', `${ids.length} aluno(s) arquivado(s) na lixeira.`);
    } catch {
      notify('error', 'Falha ao mover para a Lixeira');
    }
  };

  const handleBatchStatus = async (status: StudentRecord['status']) => {
    const role = isSuperAdmin ? 'admin' : 'teacher';
    try {
      for (const id of selectedIds) {
        await updateStudent(id, { status }, role);
      }
      setSelectedIds([]);
      notify('success', 'Status atualizado em lote');
    } catch {
      notify('error', 'Falha na ação em lote');
    }
  };

  const handleExportStudents = () => {
    exportToCsv(
      'alunos_teacher_hub_pro.csv',
      ['Nome', 'E-mail', 'CEFR', 'Curso', 'Status', 'Progresso (%)', 'Frequência (%)', 'WhatsApp'],
      filteredStudents.map((s) => [
        s.fullName,
        s.email,
        s.cefrLevel,
        s.course,
        s.status,
        s.overallProgress,
        s.attendanceRate,
        s.whatsapp || '',
      ])
    );
    notify('info', 'Exportação concluída', 'Arquivo CSV baixado.');
  };

  // ==================== INDIVIDUAL STUDENT 12-TAB PAGE ====================
  if (selectedStudent) {
    const stuNormEmail = normalizeEmail(selectedStudent.studentEmail || selectedStudent.email);
    const activeStudentsAll = students.filter((s) => !s.deleted);
    const role = isSuperAdmin ? 'admin' : 'teacher';
    const studentClasses = activeClasses.filter(
      (c) => (selectedStudent.classIds || []).includes(c.id) || (c.studentIds || []).includes(selectedStudent.id)
    );
    const studentLessons = lessons.filter(
      (l) => !l.deleted && (l.studentEmails || []).map(normalizeEmail).includes(stuNormEmail)
    );
    const studentMaterials = materials.filter(
      (m) => !m.deleted && m.status === 'active' && (m.studentEmails || []).map(normalizeEmail).includes(stuNormEmail)
    );
    const studentLinks = links.filter(
      (l) => !l.deleted && l.status === 'active' && (l.studentEmails || []).map(normalizeEmail).includes(stuNormEmail)
    );
    const studentFolderNames = Array.from(
      new Set([
        ...folders
          .filter((f) => !f.deleted && (f.sharedStudentEmails || []).map(normalizeEmail).includes(stuNormEmail))
          .map((f) => f.name),
        ...studentMaterials.map((m) => m.folder || 'Geral'),
        ...studentLinks.map((l) => l.folder || l.collectionName || 'Geral'),
      ])
    ).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const studentActivities = activities.filter(
      (a) => !a.deleted && (a.studentEmails || []).map(normalizeEmail).includes(stuNormEmail)
    );
    const studentSubmissions = submissions.filter(
      (s) => !s.deleted && normalizeEmail(s.studentEmail) === stuNormEmail
    );
    const studentMessages = messages
      .filter((m) => normalizeEmail(m.studentEmail) === stuNormEmail)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

    const radarData = [
      { skill: 'Listening', value: selectedStudent.skills?.listening ?? 0 },
      { skill: 'Speaking', value: selectedStudent.skills?.speaking ?? 0 },
      { skill: 'Reading', value: selectedStudent.skills?.reading ?? 0 },
      { skill: 'Writing', value: selectedStudent.skills?.writing ?? 0 },
      { skill: 'Grammar', value: selectedStudent.skills?.grammar ?? 0 },
      { skill: 'Vocabulary', value: selectedStudent.skills?.vocabulary ?? 0 },
      { skill: 'Pronunciation', value: selectedStudent.skills?.pronunciation ?? 0 },
    ];

    const tabs: { key: StudentTab; label: string }[] = [
      { key: 'overview', label: 'Visão geral' },
      { key: 'profile', label: 'Perfil' },
      { key: 'classes', label: `Turmas (${studentClasses.length})` },
      { key: 'lessons', label: `Aulas (${studentLessons.length})` },
      { key: 'materials', label: `Pastas & Materiais (${studentMaterials.length + studentLinks.length})` },
      { key: 'activities', label: `Atividades (${studentActivities.length})` },
      { key: 'corrections', label: `Correções (${studentSubmissions.length})` },
      { key: 'grades', label: 'Notas' },
      { key: 'attendance', label: 'Frequência' },
      { key: 'progress', label: 'Progresso' },
      { key: 'history', label: 'Histórico' },
      { key: 'communication', label: 'Comunicação' },
    ];

    const handleSendDirectMessage = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!chatInput.trim() || !firebaseUser) return;
      try {
        await sendMessage({
          teacherId: firebaseUser.uid,
          studentId: selectedStudent.id,
          studentName: selectedStudent.fullName,
          studentEmail: selectedStudent.studentEmail,
          senderUid: firebaseUser.uid,
          senderName: profile?.displayName || 'Teacher',
          senderRole: isSuperAdmin ? 'admin' : 'teacher',
          body: chatInput.trim(),
        });
        setChatInput('');
        notify('success', 'Mensagem enviada');
      } catch {
        notify('error', 'Erro ao enviar mensagem');
      }
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setSelectedStudentId(null);
                onClearInitial?.();
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141933] hover:border-violet-500 transition-colors"
              aria-label="Voltar para lista de alunos"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <AvatarBadge name={selectedStudent.fullName} photoUrl={selectedStudent.photoUrl} size="lg" />
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                {selectedStudent.fullName}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                CEFR {selectedStudent.cefrLevel} · {selectedStudent.course} · {selectedStudent.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openAccessModal(selectedStudent)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {selectedStudent.hasLoginAccount ? 'Gerenciar Acesso' : 'Criar E-mail e Senha'}
            </button>
            <button
              onClick={() => openEditModal(selectedStudent)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] text-xs font-semibold hover:border-violet-500"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Editar cadastro
            </button>
            <button
              onClick={() => handleMoveToTrash([selectedStudent.id])}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/30 text-rose-500 text-xs font-semibold hover:bg-rose-500/10"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Mover p/ Lixeira
            </button>
          </div>
        </div>

        {/* 12 Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-200 dark:border-slate-800">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === tab.key
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#19203E]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Progresso Geral</p>
                  <p className="font-display text-3xl font-extrabold text-emerald-500 tabular-nums mt-1">
                    {selectedStudent.overallProgress}%
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#19203E]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Taxa de Frequência</p>
                  <p className="font-display text-3xl font-extrabold text-blue-500 tabular-nums mt-1">
                    {selectedStudent.attendanceRate}%
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#19203E]">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Objetivo de Aprendizagem</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {selectedStudent.learningGoal || 'Não informado.'}
                  </p>
                </div>
              </div>

              <div className="lg:col-span-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                  Mapa de Habilidades CEFR ({selectedStudent.cefrLevel})
                </h3>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData}>
                      <PolarGrid stroke="#334155" />
                      <PolarAngleAxis dataKey="skill" tick={{ fill: '#94a3b8', fontSize: 12 }} />
                      <Radar dataKey="value" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.35} />
                      <Tooltip />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'profile' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div><span className="text-xs text-slate-500 block">Nome completo</span><strong>{selectedStudent.fullName}</strong></div>
              <div><span className="text-xs text-slate-500 block">Data de nascimento</span><strong>{formatDateBR(selectedStudent.birthDate)}</strong></div>
              <div><span className="text-xs text-slate-500 block">E-mail</span><strong>{selectedStudent.email}</strong></div>
              <div><span className="text-xs text-slate-500 block">Telefone / WhatsApp</span><strong>{selectedStudent.phone || '—'} / {selectedStudent.whatsapp || '—'}</strong></div>
              <div><span className="text-xs text-slate-500 block">Endereço</span><strong>{selectedStudent.address || '—'}</strong></div>
              <div><span className="text-xs text-slate-500 block">Responsável</span><strong>{selectedStudent.guardianName ? `${selectedStudent.guardianName} (${selectedStudent.guardianContact})` : 'Maior de idade / Não informado'}</strong></div>
              <div><span className="text-xs text-slate-500 block">Data de matrícula</span><strong>{formatDateBR(selectedStudent.enrollmentDate)}</strong></div>
              <div><span className="text-xs text-slate-500 block">Situação</span><strong className="capitalize">{selectedStudent.status}</strong></div>
              <div className="md:col-span-2">
                <span className="text-xs text-slate-500 block">Observações pedagógicas</span>
                <p className="mt-1 text-slate-700 dark:text-slate-300">{selectedStudent.pedagogicalNotes || 'Nenhuma observação registrada.'}</p>
              </div>
            </div>
          )}

          {activeTab === 'classes' && (
            <div className="space-y-3">
              {studentClasses.length === 0 ? (
                <p className="text-sm text-slate-500">Este aluno ainda não participa de nenhuma turma.</p>
              ) : (
                studentClasses.map((c) => (
                  <div key={c.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold">{c.name}</p>
                      <p className="text-xs text-slate-500">{c.cefrLevel} · {c.schedule || 'Sem horário'}</p>
                    </div>
                    <span className="text-xs font-bold text-violet-500 tabular-nums">{c.progress}%</span>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'lessons' && (
            <div className="space-y-2.5">
              {studentLessons.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma aula associada.</p>
              ) : (
                studentLessons.map((l) => (
                  <div key={l.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold">{l.title}</p>
                      <p className="text-xs text-slate-500">{formatDateBR(l.date)} às {l.time} · {l.className}</p>
                    </div>
                    <span className="text-xs font-semibold capitalize">{l.status}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'materials' && (
            <div className="space-y-5">
              {/* Quick Link Material or Study Link directly to this student */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-violet-500/5 border border-violet-500/20">
                <div className="flex items-center gap-2">
                  <select
                    value={quickLinkMaterialId}
                    onChange={(e) => setQuickLinkMaterialId(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
                  >
                    <option value="">Vincular material/HTML a {selectedStudent.fullName.split(' ')[0]}...</option>
                    {materials
                      .filter(
                        (m) =>
                          !m.deleted &&
                          m.status === 'active' &&
                          !(m.studentEmails || []).map(normalizeEmail).includes(stuNormEmail)
                      )
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title} ({m.folder || 'Geral'})
                        </option>
                      ))}
                  </select>
                  <button
                    disabled={!quickLinkMaterialId || !firebaseUser}
                    onClick={async () => {
                      const mat = materials.find((m) => m.id === quickLinkMaterialId);
                      if (!mat || !firebaseUser) return;
                      await dispatchMaterialAssignment(
                        firebaseUser.uid,
                        {
                          senderName: profile?.displayName || 'Teacher',
                          material: mat,
                          targetType: 'student',
                          targetName: selectedStudent.fullName,
                          studentEmails: [stuNormEmail],
                          recipients: [{ id: selectedStudent.id, fullName: selectedStudent.fullName, email: stuNormEmail }],
                          studentIdsToAppend: [selectedStudent.id],
                        },
                        role
                      );
                      setQuickLinkMaterialId('');
                      notify('success', `Material "${mat.title}" liberado para ${selectedStudent.fullName}`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> Vincular
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={quickLinkUrlId}
                    onChange={(e) => setQuickLinkUrlId(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
                  >
                    <option value="">Vincular link a {selectedStudent.fullName.split(' ')[0]}...</option>
                    {links
                      .filter(
                        (l) =>
                          !l.deleted &&
                          l.status === 'active' &&
                          !(l.studentEmails || []).map(normalizeEmail).includes(stuNormEmail)
                      )
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.title} ({l.folder || l.collectionName || 'Geral'})
                        </option>
                      ))}
                  </select>
                  <button
                    disabled={!quickLinkUrlId}
                    onClick={async () => {
                      const lnk = links.find((l) => l.id === quickLinkUrlId);
                      if (!lnk) return;
                      const nextEmails = Array.from(new Set([...(lnk.studentEmails || []).map(normalizeEmail), stuNormEmail]));
                      await updateResourceLink(
                        lnk.id,
                        {
                          studentEmails: nextEmails,
                          targetLabel:
                            nextEmails.length === 1
                              ? `Aluno: ${selectedStudent.fullName}`
                              : `${nextEmails.length} aluno(s) autorizado(s)`,
                        },
                        role
                      );
                      setQuickLinkUrlId('');
                      notify('success', `Link "${lnk.title}" liberado para ${selectedStudent.fullName}`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> Vincular
                  </button>
                </div>
              </div>

              {/* Folders visible to this student with automatic mismatch warning */}
              {studentFolderNames.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Pastas visíveis no portal ({studentFolderNames.length})
                  </h4>
                  <div className="space-y-2">
                    {studentFolderNames.map((fname) => {
                      const namedOwner = detectNamedStudentInLabel(fname, activeStudentsAll);
                      const isMismatch =
                        namedOwner &&
                        normalizeEmail(namedOwner.studentEmail || namedOwner.email) !== stuNormEmail;
                      const fDoc = folders.find((f) => !f.deleted && f.name.toLowerCase() === fname.toLowerCase()) || null;
                      const fMats = studentMaterials.filter((m) => (m.folder || 'Geral') === fname);
                      const fLnks = studentLinks.filter((l) => (l.folder || l.collectionName || 'Geral') === fname);
                      return (
                        <div
                          key={fname}
                          className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                            isMismatch
                              ? 'border-rose-500/40 bg-rose-500/5'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19203E]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold flex items-center gap-1.5">
                              <Folder className={`w-4 h-4 ${isMismatch ? 'text-rose-500' : 'text-violet-500'}`} />
                              {fname}
                              {isMismatch && namedOwner && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-500 text-[10px] font-bold">
                                  <AlertTriangle className="w-3 h-3" /> Pasta de {namedOwner.fullName}
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {fMats.length} arquivo(s) · {fLnks.length} link(s)
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {isMismatch && namedOwner && (
                              <button
                                onClick={async () => {
                                  await transferItemToStudent(
                                    {
                                      kind: 'folder',
                                      folderDoc: fDoc,
                                      folderMaterials: fMats,
                                      folderLinks: fLnks,
                                      fromEmail: stuNormEmail,
                                      toStudent: namedOwner,
                                    },
                                    role
                                  );
                                  notify('success', `Pasta "${fname}" transferida para ${namedOwner.fullName}!`);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                              >
                                <ArrowRightLeft className="w-3 h-3" /> Transferir p/ {namedOwner.fullName.split(' ')[0]}
                              </button>
                            )}
                            <button
                              onClick={async () => {
                                await revokeStudentFromFolderCascade(
                                  {
                                    folderDoc: fDoc,
                                    folderMaterials: fMats,
                                    folderLinks: fLnks,
                                    emailToRemove: stuNormEmail,
                                    studentIdToRemove: selectedStudent.id,
                                  },
                                  role
                                );
                                notify('info', `Pasta "${fname}" deslinkada de ${selectedStudent.fullName}`);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Unlink className="w-3 h-3" /> Deslinkar Pasta
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Files & HTML */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Arquivos & HTML ({studentMaterials.length})
                </h4>
                {studentMaterials.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhum arquivo ou HTML enviado para este aluno.</p>
                ) : (
                  studentMaterials.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{m.title}</p>
                        <p className="text-xs text-slate-500 truncate">{m.fileName} · v{m.version} · Pasta: {m.folder || 'Geral'}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold text-violet-500">{m.fileType}</span>
                        <button
                          onClick={async () => {
                            await revokeStudentFromMaterial(m, stuNormEmail, selectedStudent.id, role);
                            notify('info', `Material "${m.title}" deslinkado de ${selectedStudent.fullName}`);
                          }}
                          className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Unlink className="w-3 h-3" /> Deslinkar
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Study Links */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Links de Estudo ({studentLinks.length})
                </h4>
                {studentLinks.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhum link liberado para este aluno.</p>
                ) : (
                  studentLinks.map((lnk) => (
                    <div key={lnk.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <a
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 max-w-full"
                        >
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{lnk.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        <p className="text-xs text-slate-500 truncate">
                          Pasta: {lnk.folder || lnk.collectionName || 'Geral'} · {lnk.category}
                        </p>
                      </div>
                      <button
                        onClick={async () => {
                          await revokeStudentFromLink(lnk, stuNormEmail, role);
                          notify('info', `Link "${lnk.title}" deslinkado de ${selectedStudent.fullName}`);
                        }}
                        className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <Unlink className="w-3 h-3" /> Deslinkar
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'activities' && (
            <div className="space-y-2.5">
              {studentActivities.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma atividade atribuída.</p>
              ) : (
                studentActivities.map((a) => (
                  <div key={a.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold">{a.title}</p>
                      <p className="text-xs text-slate-500">Tipo: {a.type} · Prazo: {formatDateBR(a.dueDate)}</p>
                    </div>
                    <span className="text-xs font-bold tabular-nums">{a.maxScore} pts</span>
                  </div>
                ))
              )}
            </div>
          )}

          {(activeTab === 'corrections' || activeTab === 'grades') && (
            <div className="space-y-2.5">
              {studentSubmissions.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma entrega ou nota registrada ainda.</p>
              ) : (
                studentSubmissions.map((sub) => (
                  <div key={sub.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-bold">{sub.activityTitle}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Status: {sub.status} · {sub.annotations?.length || 0} anotações · Tentativa #{sub.attemptNumber}
                      </p>
                      {sub.generalFeedback && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{sub.generalFeedback}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-display text-lg font-extrabold text-emerald-500 tabular-nums">
                        {sub.score ?? '—'}/{sub.maxScore}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'attendance' && (
            <div className="space-y-3">
              <p className="text-sm">
                Frequência consolidada: <strong className="text-emerald-500 tabular-nums">{selectedStudent.attendanceRate}%</strong>
              </p>
              {studentLessons.map((l) => {
                const present = (l.presentStudentIds || []).includes(selectedStudent.id);
                return (
                  <div key={l.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between">
                    <span className="text-xs font-medium">{formatDateBR(l.date)} — {l.title}</span>
                    <span className={`text-xs font-bold ${present ? 'text-emerald-500' : 'text-amber-500'}`}>
                      {present ? 'Presente' : 'Pendente / Ausente'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'progress' && (
            <div className="space-y-3">
              {radarData.map((item) => (
                <div key={item.skill} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{item.skill}</span>
                    <span className="tabular-nums">{item.value}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-violet-600 rounded-full" style={{ width: `${item.value}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>• Matrícula registrada em {formatDateBR(selectedStudent.enrollmentDate)} — Nível {selectedStudent.cefrLevel}</p>
              {studentSubmissions.flatMap((s) =>
                (s.revisionHistory || []).map((rev, i) => (
                  <p key={`${s.id}-${i}`}>
                    • [{s.activityTitle}] v{rev.version}: {rev.action} por {rev.actor}
                  </p>
                ))
              )}
            </div>
          )}

          {activeTab === 'communication' && (
            <div className="space-y-4">
              <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                {studentMessages.length === 0 ? (
                  <p className="text-xs text-slate-500">Inicie uma conversa pedagógica com {selectedStudent.fullName}.</p>
                ) : (
                  studentMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl max-w-lg text-xs ${
                        m.senderRole === 'student'
                          ? 'bg-slate-100 dark:bg-[#19203E] mr-auto'
                          : 'bg-violet-600 text-white ml-auto'
                      }`}
                    >
                      <p className="font-bold opacity-80 mb-0.5">{m.senderName}</p>
                      <p>{m.body}</p>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendDirectMessage} className="flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Escreva uma mensagem para o aluno..."
                  className="flex-1 px-3.5 py-2.5 text-sm rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  Enviar
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== STUDENTS DIRECTORY ====================
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Meus Alunos</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Cadastro completo, múltiplas turmas sem duplicação e ficha pedagógica individual.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={handleExportStudents}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] text-xs font-semibold hover:border-violet-500"
          >
            <Download className="w-4 h-4" />
            Exportar CSV
          </button>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold shadow-md shadow-violet-600/20"
          >
            <UserPlus className="w-4 h-4" />
            Novo Aluno
          </button>
        </div>
      </div>

      {/* Filters & Bulk Actions Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Buscar por nome, e-mail ou curso..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
            />
          </div>

          <select
            value={filterCefr}
            onChange={(e) => setFilterCefr(e.target.value)}
            className="px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
          >
            <option value="all">Todos CEFR</option>
            {CEFR_LEVELS.map((l) => (
              <option key={l} value={l}>CEFR {l}</option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
          >
            <option value="all">Todas situações</option>
            <option value="active">Ativo</option>
            <option value="paused">Pausado</option>
            <option value="completed">Concluído</option>
            <option value="inactive">Inativo</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'name' | 'progress' | 'attendance')}
            className="px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700"
          >
            <option value="name">Ordenar: Nome</option>
            <option value="progress">Ordenar: Progresso</option>
            <option value="attendance">Ordenar: Frequência</option>
          </select>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-violet-500 tabular-nums">{selectedIds.length} selecionado(s)</span>
            <button
              onClick={() => handleBatchStatus('active')}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600/15 text-emerald-500 font-semibold"
            >
              Ativar
            </button>
            <button
              onClick={() => handleBatchStatus('paused')}
              className="px-2.5 py-1.5 rounded-lg bg-amber-600/15 text-amber-500 font-semibold"
            >
              Pausar
            </button>
            <button
              onClick={() => handleMoveToTrash(selectedIds)}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600/15 text-rose-500 font-semibold"
            >
              Lixeira
            </button>
          </div>
        )}
      </div>

      {/* Students Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 w-10">
                  <button
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.length === paginatedStudents.length ? [] : paginatedStudents.map((s) => s.id)
                      )
                    }
                    aria-label="Selecionar todos"
                  >
                    <CheckSquare className="w-4 h-4" />
                  </button>
                </th>
                <th className="py-3 px-4">Aluno</th>
                <th className="py-3 px-4">Nível / Curso</th>
                <th className="py-3 px-4">Turmas</th>
                <th className="py-3 px-4">Progresso</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {paginatedStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    Nenhum aluno encontrado. Clique em <strong>Novo Aluno</strong> para começar.
                  </td>
                </tr>
              ) : (
                paginatedStudents.map((st) => {
                  const checked = selectedIds.includes(st.id);
                  const linkedClassNames = activeClasses
                    .filter((c) => (st.classIds || []).includes(c.id))
                    .map((c) => c.name);
                  return (
                    <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-[#181F3D] transition-colors">
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedIds((prev) =>
                              prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id]
                            )
                          }
                          className="rounded border-slate-400"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <button
                          onClick={() => setSelectedStudentId(st.id)}
                          className="flex items-center gap-3 text-left group"
                        >
                          <AvatarBadge name={st.fullName} photoUrl={st.photoUrl} size="sm" />
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white group-hover:text-violet-500 transition-colors">
                              {st.fullName}
                            </p>
                            <p className="text-xs text-slate-500 flex items-center gap-2">
                              <span className="inline-flex items-center gap-1"><Mail className="w-3 h-3" /> {st.email}</span>
                              {st.phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" /> {st.phone}</span>}
                            </p>
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-violet-600 dark:text-violet-400">{st.cefrLevel}</span>
                        <span className="text-xs text-slate-500 block">{st.course}</span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {linkedClassNames.length > 0 ? linkedClassNames.join(' · ') : 'Particular / Sem turma'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2 w-32">
                          <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${st.overallProgress}%` }}
                            />
                          </div>
                          <span className="text-xs font-semibold tabular-nums">{st.overallProgress}%</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={
                            st.status === 'active'
                              ? 'text-emerald-500'
                              : st.status === 'paused'
                                ? 'text-amber-500'
                                : 'text-slate-400'
                          }
                        >
                          {st.status === 'active'
                            ? 'Ativo'
                            : st.status === 'paused'
                              ? 'Pausado'
                              : st.status === 'completed'
                                ? 'Concluído'
                                : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => openAccessModal(st)}
                            className={`p-1.5 rounded-lg transition-colors ${
                              st.hasLoginAccount
                                ? 'text-emerald-500 hover:bg-emerald-500/10'
                                : 'text-slate-400 hover:text-emerald-500 hover:bg-emerald-500/10'
                            }`}
                            title={st.hasLoginAccount ? 'Acesso ativo (gerenciar senha)' : 'Criar login e senha'}
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setSelectedStudentId(st.id)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
                          >
                            Ficha
                          </button>
                          <button
                            onClick={() => openEditModal(st)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500 hover:bg-blue-500/10"
                            title="Editar"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleMoveToTrash([st.id])}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10"
                            title="Mover para Lixeira"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span className="tabular-nums">
            Mostrando {paginatedStudents.length} de {filteredStudents.length} aluno(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Anterior
            </button>
            <span className="tabular-nums">
              Página {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Próxima
            </button>
          </div>
        </div>
      </div>

      {/* Full 16-field Create / Edit Student Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] shadow-2xl my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">
                {editingStudent ? 'Editar Cadastro de Aluno' : 'Cadastro Completo de Aluno'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold block mb-1">Nome completo *</label>
                  <input
                    required
                    type="text"
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">
                    E-mail de acesso (não precisa ser real) *
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      required
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="aluno@aluno.teacherhub.pro"
                      className="flex-1 min-w-0 px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, email: generateStudentEmail(form.fullName) })}
                      className="px-2.5 py-2 rounded-xl border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-300 text-xs font-semibold whitespace-nowrap"
                      title="Gerar e-mail de aluno automaticamente"
                    >
                      Gerar e-mail
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createLoginNow}
                        onChange={(e) => {
                          setCreateLoginNow(e.target.checked);
                          if (e.target.checked && !loginPassword) setLoginPassword(generateStrongPassword());
                        }}
                        className="accent-emerald-600 w-4 h-4"
                      />
                      <KeyRound className="w-4 h-4" />
                      Criar conta de acesso (E-mail + Senha) para o Portal do Aluno
                    </label>
                    {editingStudent?.hasLoginAccount && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-500">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Acesso ativo
                      </span>
                    )}
                  </div>
                  {createLoginNow && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        minLength={6}
                        required={createLoginNow}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Senha de acesso (mín. 6 caracteres)"
                        className="flex-1 min-w-[200px] px-3 py-2 text-sm font-mono rounded-xl bg-white dark:bg-[#141933] border border-emerald-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => setLoginPassword(generateStrongPassword())}
                        className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Gerar senha
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(`Portal do Aluno — Teacher Hub Pro\nE-mail: ${form.email}\nSenha: ${loginPassword}`);
                          notify('info', 'Credenciais copiadas!', 'Envie ao aluno pelo WhatsApp ou e-mail.');
                        }}
                        className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copiar acesso
                      </button>
                    </div>
                  )}
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Data de nascimento</label>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">URL da foto de perfil (opcional)</label>
                  <input
                    type="url"
                    value={form.photoUrl}
                    onChange={(e) => setForm({ ...form, photoUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Telefone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">WhatsApp</label>
                  <input
                    type="text"
                    value={form.whatsapp}
                    onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold block mb-1">Endereço (opcional)</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Nome do responsável (menores)</label>
                  <input
                    type="text"
                    value={form.guardianName}
                    onChange={(e) => setForm({ ...form, guardianName: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Contato do responsável</label>
                  <input
                    type="text"
                    value={form.guardianContact}
                    onChange={(e) => setForm({ ...form, guardianContact: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Data de matrícula</label>
                  <input
                    type="date"
                    value={form.enrollmentDate}
                    onChange={(e) => setForm({ ...form, enrollmentDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Nível CEFR</label>
                  <select
                    value={form.cefrLevel}
                    onChange={(e) => setForm({ ...form, cefrLevel: e.target.value as CEFRLevel })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  >
                    {CEFR_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>CEFR {lvl}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Curso</label>
                  <input
                    type="text"
                    value={form.course}
                    onChange={(e) => setForm({ ...form, course: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Situação da matrícula</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as StudentRecord['status'] })}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  >
                    <option value="active">Ativo</option>
                    <option value="paused">Pausado</option>
                    <option value="completed">Concluído</option>
                    <option value="inactive">Inativo</option>
                  </select>
                </div>
              </div>

              {/* Multi-class Selector */}
              <div>
                <label className="text-xs font-semibold block mb-2">Turmas associadas (sem duplicar aluno)</label>
                <div className="flex flex-wrap gap-2">
                  {activeClasses.length === 0 ? (
                    <span className="text-xs text-slate-500">Nenhuma turma criada ainda.</span>
                  ) : (
                    activeClasses.map((cls) => {
                      const active = form.classIds.includes(cls.id);
                      return (
                        <button
                          type="button"
                          key={cls.id}
                          onClick={() =>
                            setForm({
                              ...form,
                              classIds: active
                                ? form.classIds.filter((id) => id !== cls.id)
                                : [...form.classIds, cls.id],
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            active
                              ? 'bg-violet-600 text-white border-violet-600'
                              : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {cls.name}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Objetivo de aprendizagem</label>
                <input
                  type="text"
                  value={form.learningGoal}
                  onChange={(e) => setForm({ ...form, learningGoal: e.target.value })}
                  placeholder="Ex: Fluência para entrevistas e reuniões internacionais"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Observações pedagógicas</label>
                <textarea
                  rows={3}
                  value={form.pedagogicalNotes}
                  onChange={(e) => setForm({ ...form, pedagogicalNotes: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>

              {/* CEFR 7 Skills Sliders */}
              <div>
                <p className="text-xs font-semibold mb-2">Avaliação inicial de habilidades (0–100%)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(Object.keys(DEFAULT_SKILLS) as (keyof EnglishSkills)[]).map((skill) => (
                    <div key={skill} className="flex items-center gap-3 text-xs">
                      <span className="w-24 capitalize text-slate-500">{skill}</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={form.skills[skill]}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            skills: { ...form.skills, [skill]: Number(e.target.value) },
                          })
                        }
                        className="flex-1 accent-violet-600"
                      />
                      <span className="w-9 text-right font-semibold tabular-nums">{form.skills[skill]}%</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {saving ? 'Salvando...' : editingStudent ? 'Salvar alterações' : 'Cadastrar Aluno'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Student Email & Password Provisioning Modal */}
      {accessModalStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-emerald-500" /> Acesso do Aluno
              </h2>
              <button
                onClick={() => {
                  setAccessModalStudent(null);
                  setCreatedAccessResult(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createdAccessResult ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-300 font-bold text-sm">
                    <CheckCircle2 className="w-4 h-4 shrink-0" /> Acesso ativo e pronto para uso!
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Envie os dados abaixo para <strong>{accessModalStudent.fullName}</strong> entrar agora no Portal do Aluno:
                  </p>
                  <div className="rounded-lg bg-white dark:bg-[#0F142B] border border-emerald-500/30 p-3 text-xs space-y-1 font-mono">
                    <div>
                      <span className="text-slate-400 font-sans">E-mail: </span>
                      <strong className="select-all">{createdAccessResult.email}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 font-sans">Senha: </span>
                      <strong className="select-all">{createdAccessResult.password}</strong>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(
                        `Acesso ao Portal do Aluno — Teacher Hub Pro\nSite: ${window.location.origin}\nE-mail: ${createdAccessResult.email}\nSenha: ${createdAccessResult.password}`
                      );
                      notify('success', 'Credenciais copiadas!', 'Cole e envie para o aluno.');
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copiar acesso
                  </button>
                  <a
                    href={buildWhatsAppUrl(
                      accessModalStudent.whatsapp || accessModalStudent.phone,
                      `Olá, ${accessModalStudent.fullName}! Seu acesso ao Teacher Hub Pro está pronto:\n\nSite: ${window.location.origin}\nE-mail: ${createdAccessResult.email}\nSenha: ${createdAccessResult.password}`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" /> Enviar WhatsApp
                  </a>
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setAccessModalStudent(null);
                      setCreatedAccessResult(null);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Concluir
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Crie login para <strong>{accessModalStudent.fullName}</strong>. <strong>Não precisa ser um e-mail real</strong> — você pode digitar qualquer e-mail ou clicar em <strong>Gerar e-mail</strong> para criar um acesso exclusivo na hora.
                </p>

                {accessModalStudent.hasLoginAccount &&
                  accessEmail.trim().toLowerCase() === accessModalStudent.email.toLowerCase() && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                      <p className="font-bold">Este e-mail já tem uma conta criada.</p>
                      <p>
                        A senha gerada abaixo só vale ao criar um <strong>novo e-mail</strong>. Se o aluno não lembra a senha antiga, clique em <strong>Gerar e-mail</strong> abaixo e depois em <strong>Criar Acesso Agora</strong> para gerar um login novo imediatamente.
                      </p>
                    </div>
                  )}

                <form onSubmit={handleProvisionAccess} className="space-y-3.5">
                  <div>
                    <label className="text-xs font-semibold block mb-1">E-mail de login do aluno *</label>
                    <div className="flex gap-2">
                      <input
                        required
                        type="email"
                        value={accessEmail}
                        onChange={(e) => setAccessEmail(e.target.value)}
                        placeholder="nome@aluno.teacherhub.pro"
                        className="flex-1 min-w-0 px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setAccessEmail(generateStudentEmail(accessModalStudent.fullName));
                          setAccessPassword(generateStrongPassword());
                        }}
                        className="px-3 py-2 rounded-xl border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-300 text-xs font-semibold whitespace-nowrap"
                        title="Gerar e-mail exclusivo de aluno (não precisa ser real)"
                      >
                        Gerar e-mail
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1">Senha de acesso (mínimo 6 caracteres) *</label>
                    <div className="flex gap-2">
                      <input
                        required
                        minLength={6}
                        type="text"
                        value={accessPassword}
                        onChange={(e) => setAccessPassword(e.target.value)}
                        className="flex-1 px-3 py-2 text-sm font-mono rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => setAccessPassword(generateStrongPassword())}
                        className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                        title="Gerar senha segura"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(
                          `Acesso ao Portal do Aluno — Teacher Hub Pro\nE-mail: ${accessEmail}\nSenha: ${accessPassword}`
                        );
                        notify('info', 'Dados copiados!', 'Lembre-se de clicar em "Criar Acesso Agora" para ativar esta senha.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copiar credenciais
                    </button>
                    {accessModalStudent.hasLoginAccount && (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await sendAccountPasswordReset(accessEmail);
                          notify(r.ok ? 'success' : 'error', r.message);
                        }}
                        className="text-xs font-semibold text-violet-500 hover:underline"
                      >
                        Enviar redefinição (e-mail real)
                      </button>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setAccessModalStudent(null);
                        setCreatedAccessResult(null);
                      }}
                      className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={provisioningAccess}
                      className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold"
                    >
                      {provisioningAccess ? 'Criando acesso...' : 'Criar Acesso Agora'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
