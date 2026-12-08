import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ChevronRight,
  Clock,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  FolderOpen,
  Link2,
  MessageSquareText,
  PlayCircle,
  RefreshCw,
  Repeat,
  Search,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createSubmission,
  recordStudentMaterialProgress,
  resubmitStudentWork,
  sendMessage,
  updateStudent,
  uploadFileToStorage,
} from '../../services/firestoreService';
import {
  ActivityRecord,
  MaterialFolderRecord,
  MaterialRecord,
  MaterialTrackingRecord,
  MaterialTrackingStatus,
  ResourceLink,
  StudentNavKey,
  SubmissionAnswer,
} from '../../types/lms';
import { ClassCoverIllustration } from '../../components/ClassCoverIllustration';
import {
  downloadLessonIcs,
  downloadScheduleCollectionIcs,
  formatDateBR,
  formatIsoShortBR,
  normalizeEmail,
  sanitizeHtmlForSandbox,
} from '../../utils/security';

interface Props {
  activeView: StudentNavKey;
  onNavigate: (nav: StudentNavKey) => void;
}

const TRACKING_STATUS_META: Record<
  MaterialTrackingStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  pending: {
    label: 'Pendente',
    badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30',
    dotClass: 'bg-amber-500',
  },
  in_progress: {
    label: 'Iniciado / Abriu',
    badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30',
    dotClass: 'bg-sky-500',
  },
  completed: {
    label: 'Finalizado',
    badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30',
    dotClass: 'bg-emerald-500',
  },
};

export const StudentPortal: React.FC<Props> = ({ activeView, onNavigate }) => {
  const { firebaseUser, isSuperAdmin, previewStudentEmail, setPreviewStudentEmail } = useAuth();
  const {
    students,
    classes,
    lessons,
    materials,
    folders,
    materialTrackings,
    activities,
    submissions,
    links,
    messages,
    notifications,
  } = useData();
  const { notify } = useToast();

  // Strictly resolve ONLY this student's identity (Admin can choose preview student; real Student sees ONLY own email!)
  const effectiveEmail = isSuperAdmin
    ? normalizeEmail(previewStudentEmail || students.find((s) => !s.deleted)?.studentEmail || firebaseUser?.email || '')
    : normalizeEmail(firebaseUser?.email || '');

  const myStudent = useMemo(
    () => students.find((s) => !s.deleted && normalizeEmail(s.studentEmail) === effectiveEmail) || null,
    [students, effectiveEmail]
  );

  const myClasses = useMemo(
    () => classes.filter((c) => !c.deleted && (c.studentEmails || []).map(normalizeEmail).includes(effectiveEmail)),
    [classes, effectiveEmail]
  );
  const myLessons = useMemo(
    () =>
      lessons
        .filter((l) => !l.deleted && (l.studentEmails || []).map(normalizeEmail).includes(effectiveEmail))
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)),
    [lessons, effectiveEmail]
  );
  const myMaterials = useMemo(
    () => materials.filter((m) => !m.deleted && m.status === 'active' && (m.studentEmails || []).map(normalizeEmail).includes(effectiveEmail)),
    [materials, effectiveEmail]
  );
  const myFolders = useMemo(
    () =>
      folders.filter(
        (f) => !f.deleted && (f.sharedStudentEmails || []).map(normalizeEmail).includes(effectiveEmail)
      ),
    [folders, effectiveEmail]
  );
  const myTrackings = useMemo(
    () => materialTrackings.filter((t) => normalizeEmail(t.studentEmail) === effectiveEmail),
    [materialTrackings, effectiveEmail]
  );
  const myActivities = useMemo(
    () => activities.filter((a) => !a.deleted && a.status === 'published' && (a.studentEmails || []).map(normalizeEmail).includes(effectiveEmail)),
    [activities, effectiveEmail]
  );
  const mySubmissions = useMemo(
    () => submissions.filter((s) => !s.deleted && normalizeEmail(s.studentEmail) === effectiveEmail),
    [submissions, effectiveEmail]
  );
  const myLinks = useMemo(
    () => links.filter((l) => !l.deleted && l.status === 'active' && (l.studentEmails || []).map(normalizeEmail).includes(effectiveEmail)),
    [links, effectiveEmail]
  );
  const myMessages = useMemo(
    () =>
      messages
        .filter((m) => normalizeEmail(m.studentEmail) === effectiveEmail)
        .sort((a, b) => String(a.id).localeCompare(String(b.id))),
    [messages, effectiveEmail]
  );

  // Student Folder & Material Tracking states
  const [openedClassId, setOpenedClassId] = useState<string | null>(null);
  const [classInnerTab, setClassInnerTab] = useState<'materials' | 'links' | 'lessons' | 'activities'>('materials');
  const [selectedFolderName, setSelectedFolderName] = useState<string>('ALL');
  const [materialSearch, setMaterialSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | MaterialTrackingStatus>('ALL');
  const [previewMaterial, setPreviewMaterial] = useState<MaterialRecord | null>(null);
  const [completeModalItem, setCompleteModalItem] = useState<{
    targetKind: 'material' | 'folder' | 'link';
    targetId: string;
    targetTitle: string;
    folderName: string;
    teacherId: string;
    existingTracking?: MaterialTrackingRecord;
  } | null>(null);
  const [studentNoteInput, setStudentNoteInput] = useState('');
  const [savingTrackingId, setSavingTrackingId] = useState<string | null>(null);

  // Reset open folder / class context cleanly whenever effective student changes
  useEffect(() => {
    setSelectedFolderName('ALL');
    setOpenedClassId(null);
  }, [effectiveEmail]);

  const findTracking = (kind: 'material' | 'folder' | 'link', targetId: string) =>
    myTrackings.find((t) => t.targetKind === kind && t.targetId === targetId);

  const recordProgress = async (params: {
    targetKind: 'material' | 'folder' | 'link';
    targetId: string;
    targetTitle: string;
    folderName?: string;
    teacherId?: string;
    status: 'in_progress' | 'completed';
    studentNote?: string;
    silent?: boolean;
  }) => {
    if (!effectiveEmail) return;
    const existing = findTracking(params.targetKind, params.targetId);
    // Avoid redundant writes if already in same or higher state when auto-marking opened
    if (
      params.silent &&
      existing &&
      (existing.status === 'completed' || (existing.status === 'in_progress' && params.status === 'in_progress'))
    ) {
      return;
    }
    const resolvedTeacherId = params.teacherId || existing?.teacherId || myStudent?.teacherId || '';
    if (!resolvedTeacherId) return;

    setSavingTrackingId(params.targetId);
    try {
      await recordStudentMaterialProgress({
        existingTracking: existing,
        teacherId: resolvedTeacherId,
        targetKind: params.targetKind,
        targetId: params.targetId,
        targetTitle: params.targetTitle,
        folderName: params.folderName || '',
        studentId: myStudent?.id || '',
        studentName: myStudent?.fullName || effectiveEmail,
        studentEmail: effectiveEmail,
        status: params.status,
        studentNote: params.studentNote,
      });
      if (!params.silent) {
        notify(
          'success',
          params.status === 'completed'
            ? 'Marcado como finalizado! Seu professor já consegue acompanhar.'
            : 'Progresso atualizado para iniciado.'
        );
      }
    } catch {
      if (!params.silent) notify('error', 'Não foi possível atualizar o status deste item.');
    } finally {
      setSavingTrackingId(null);
    }
  };

  // Unified list of student folders (persisted shared folders + virtual folders from materials/links)
  const studentFolderCards = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        folderDoc?: MaterialFolderRecord;
        color: string;
        description: string;
        sentDate: string;
        dueDate: string;
        materials: MaterialRecord[];
        links: ResourceLink[];
      }
    >();

    for (const f of myFolders) {
      map.set(f.name, {
        name: f.name,
        folderDoc: f,
        color: f.color || '#7c3aed',
        description: f.description || '',
        sentDate: f.sentDate || '',
        dueDate: f.dueDate || '',
        materials: [],
        links: [],
      });
    }

    for (const m of myMaterials) {
      const fName = m.folder || 'Geral';
      const current = map.get(fName) || {
        name: fName,
        color: '#6366f1',
        description: '',
        sentDate: m.sentDate || '',
        dueDate: '',
        materials: [],
        links: [],
      };
      if (!current.sentDate && m.sentDate) current.sentDate = m.sentDate;
      current.materials.push(m);
      map.set(fName, current);
    }

    for (const lnk of myLinks) {
      const fName = lnk.folder || lnk.collectionName || 'Geral';
      const current = map.get(fName) || {
        name: fName,
        color: '#0ea5e9',
        description: '',
        sentDate: '',
        dueDate: '',
        materials: [],
        links: [],
      };
      current.links.push(lnk);
      map.set(fName, current);
    }

    return Array.from(map.values())
      .map((entry) => {
        const folderTracking = entry.folderDoc
          ? findTracking('folder', entry.folderDoc.id)
          : myTrackings.find((t) => t.targetKind === 'folder' && t.folderName === entry.name);

        const itemStatuses: MaterialTrackingStatus[] = [
          ...entry.materials.map((m) => findTracking('material', m.id)?.status || 'pending'),
          ...entry.links.map((l) => findTracking('link', l.id)?.status || 'pending'),
        ];

        const totalItems = itemStatuses.length;
        const completed = itemStatuses.filter((s) => s === 'completed').length;
        const inProgress = itemStatuses.filter((s) => s === 'in_progress').length;
        const pending = itemStatuses.filter((s) => s === 'pending').length;
        const progressPct = totalItems > 0 ? Math.round((completed / totalItems) * 100) : folderTracking?.status === 'completed' ? 100 : 0;

        let derivedStatus: MaterialTrackingStatus = 'pending';
        if (totalItems > 0) {
          if (completed === totalItems) derivedStatus = 'completed';
          else if (completed > 0 || inProgress > 0 || folderTracking?.status === 'in_progress') derivedStatus = 'in_progress';
        } else if (folderTracking) {
          derivedStatus = folderTracking.status;
        }

        return {
          ...entry,
          folderTracking,
          totalItems,
          completed,
          inProgress,
          pending,
          progressPct,
          derivedStatus,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [myFolders, myMaterials, myLinks, myTrackings]);

  // Overall material + link tracking counts for Student Dashboard KPIs
  const trackingSummary = useMemo(() => {
    const statuses: MaterialTrackingStatus[] = [
      ...myMaterials.map((m) => findTracking('material', m.id)?.status || 'pending'),
      ...myLinks.map((l) => findTracking('link', l.id)?.status || 'pending'),
    ];
    return {
      total: statuses.length,
      pending: statuses.filter((s) => s === 'pending').length,
      inProgress: statuses.filter((s) => s === 'in_progress').length,
      completed: statuses.filter((s) => s === 'completed').length,
    };
  }, [myMaterials, myLinks, myTrackings]);

  const handleOpenMaterial = (m: MaterialRecord) => {
    setPreviewMaterial(m);
    const existing = findTracking('material', m.id);
    void recordProgress({
      targetKind: 'material',
      targetId: m.id,
      targetTitle: m.title,
      folderName: m.folder || 'Geral',
      teacherId: m.teacherId,
      status: existing?.status === 'completed' ? 'completed' : 'in_progress',
      silent: true,
    });
  };

  const handleDownloadMaterial = (m: MaterialRecord) => {
    const existing = findTracking('material', m.id);
    void recordProgress({
      targetKind: 'material',
      targetId: m.id,
      targetTitle: m.title,
      folderName: m.folder || 'Geral',
      teacherId: m.teacherId,
      status: existing?.status === 'completed' ? 'completed' : 'in_progress',
      silent: true,
    });

    if (m.fileType === 'HTML' || m.htmlContent) {
      const safeHtml = sanitizeHtmlForSandbox(m.htmlContent || '');
      const blob = new Blob([safeHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = m.fileName?.endsWith('.html') ? m.fileName : `${m.title}.html`;
      a.click();
      URL.revokeObjectURL(url);
      notify('info', 'Material HTML baixado');
      return;
    }

    const src = m.storageUrl || m.inlinePreview;
    if (src) {
      const a = document.createElement('a');
      a.href = src;
      a.download = m.fileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } else {
      const blob = new Blob([`${m.title}\n\n${m.description || ''}`], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${m.title}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    }
    notify('info', 'Material baixado');
  };

  // Interactive submission / quiz state
  const [activeActivity, setActiveActivity] = useState<ActivityRecord | null>(null);
  const [essayAnswer, setEssayAnswer] = useState('');
  const [answerFile, setAnswerFile] = useState<File | null>(null);
  const [quizChoices, setQuizChoices] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);

  // Profile edit state
  const [phoneInput, setPhoneInput] = useState(myStudent?.phone || '');
  const [whatsappInput, setWhatsappInput] = useState(myStudent?.whatsapp || '');
  const [msgText, setMsgText] = useState('');

  useEffect(() => {
    setPhoneInput(myStudent?.phone || '');
    setWhatsappInput(myStudent?.whatsapp || '');
  }, [myStudent?.id, myStudent?.phone, myStudent?.whatsapp]);

  const handleSubmitActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeActivity || !myStudent || !firebaseUser) return;
    setSubmitting(true);

    try {
      let fileUrl = '';
      let fileName = 'Resposta_Aluno.txt';
      let fileType = 'TEXT';

      if (answerFile) {
        const up = await uploadFileToStorage(answerFile, `submissions/${myStudent.teacherId}`);
        fileUrl = up.storageUrl || up.inlinePreview;
        fileName = answerFile.name;
        fileType = (answerFile.name.split('.').pop() || 'PDF').toUpperCase();
      }

      // Auto-grade objective quiz questions if present!
      let answers: SubmissionAnswer[] = [];
      let autoScore = 0;
      const hasObjective = (activeActivity.questions || []).length > 0;
      if (hasObjective) {
        answers = activeActivity.questions.map((q) => {
          const picked = quizChoices[q.id];
          const isCorrect = picked === q.correctOptionIndex;
          const pts = isCorrect ? q.points : 0;
          autoScore += pts;
          return {
            questionId: q.id,
            selectedOptionIndex: picked,
            isCorrect,
            pointsAwarded: pts,
          };
        });
      }

      const existingSub = mySubmissions.find((s) => s.activityId === activeActivity.id);
      if (existingSub && existingSub.status !== 'completed') {
        await resubmitStudentWork(existingSub, {
          originalText: essayAnswer || existingSub.originalText,
          originalFileName: answerFile ? fileName : existingSub.originalFileName,
          originalFileType: answerFile ? fileType : existingSub.originalFileType,
          originalFileUrl: answerFile ? fileUrl : existingSub.originalFileUrl,
          answers,
        });
        notify('success', 'Reenvio registrado com sucesso!');
      } else {
        await createSubmission(
          {
            teacherId: activeActivity.teacherId,
            activityId: activeActivity.id,
            activityTitle: activeActivity.title,
            studentId: myStudent.id,
            studentName: myStudent.fullName,
            studentEmail: myStudent.studentEmail,
            classId: activeActivity.classId || '',
            originalFileName: fileName,
            originalFileType: fileType,
            originalFileUrl: fileUrl,
            originalText: essayAnswer,
            status: hasObjective ? 'corrected' : 'submitted',
            score: hasObjective ? Math.min(activeActivity.maxScore, autoScore) : 0,
            maxScore: activeActivity.maxScore,
            generalFeedback: hasObjective
              ? `Correção automática concluída: ${autoScore}/${activeActivity.maxScore} pontos.`
              : '',
            annotations: [],
            pageComments: [],
            answers,
            revisionHistory: [
              {
                version: 1,
                action: hasObjective ? 'Quiz respondido e autocorrigido' : 'Enviado pelo aluno',
                actor: myStudent.fullName,
                status: hasObjective ? 'corrected' : 'submitted',
                score: hasObjective ? autoScore : undefined,
                timestamp: new Date().toISOString(),
              },
            ],
            attemptNumber: 1,
          },
          'student'
        );
        notify(
          'success',
          hasObjective ? `Quiz corrigido automaticamente: ${autoScore}/${activeActivity.maxScore}` : 'Atividade enviada!'
        );
      }
      setActiveActivity(null);
      setEssayAnswer('');
      setAnswerFile(null);
      setQuizChoices({});
    } catch {
      notify('error', 'Falha ao enviar atividade');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendStudentMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim() || !myStudent || !firebaseUser) return;
    await sendMessage({
      teacherId: myStudent.teacherId,
      studentId: myStudent.id,
      studentName: myStudent.fullName,
      studentEmail: myStudent.studentEmail,
      senderUid: firebaseUser.uid,
      senderName: myStudent.fullName,
      senderRole: 'student',
      body: msgText.trim(),
    });
    setMsgText('');
    notify('success', 'Mensagem enviada ao professor');
  };

  const radarData = [
    { skill: 'Listening', value: myStudent?.skills?.listening ?? 0 },
    { skill: 'Speaking', value: myStudent?.skills?.speaking ?? 0 },
    { skill: 'Reading', value: myStudent?.skills?.reading ?? 0 },
    { skill: 'Writing', value: myStudent?.skills?.writing ?? 0 },
    { skill: 'Grammar', value: myStudent?.skills?.grammar ?? 0 },
    { skill: 'Vocabulary', value: myStudent?.skills?.vocabulary ?? 0 },
    { skill: 'Pronunciation', value: myStudent?.skills?.pronunciation ?? 0 },
  ];

  return (
    <div className="space-y-5">
      {/* Admin Student Preview Selector (Only shown to Admin previewing Student Portal) */}
      {isSuperAdmin && students.filter((s) => !s.deleted).length > 0 && (
        <div className="rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-violet-700 dark:text-violet-300">
            Visualização do Portal do Aluno (isolado por estudante):
          </span>
          <select
            value={effectiveEmail}
            onChange={(e) => setPreviewStudentEmail(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#141933] border border-violet-500/40 font-semibold"
          >
            {students
              .filter((s) => !s.deleted)
              .map((s) => (
                <option key={s.id} value={s.studentEmail}>
                  {s.fullName} ({s.cefrLevel} — {s.studentEmail})
                </option>
              ))}
          </select>
        </div>
      )}

      {/* 1. STUDENT HOME */}
      {activeView === 'student_home' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button onClick={() => onNavigate('student_lessons')} className="text-left rounded-2xl p-4 bg-gradient-to-br from-violet-600 to-indigo-700 text-white">
              <p className="text-xs text-violet-100">Próxima Aula</p>
              <p className="font-display text-base font-bold mt-1 truncate">{myLessons[0]?.title || 'Sem aula agendada'}</p>
              <p className="text-xs text-violet-200 mt-0.5">{myLessons[0] ? `${formatDateBR(myLessons[0].date)} · ${myLessons[0].time}` : '—'}</p>
            </button>
            <button onClick={() => onNavigate('student_activities')} className="text-left rounded-2xl p-4 bg-gradient-to-br from-blue-600 to-indigo-700 text-white">
              <p className="text-xs text-blue-100">Atividades Publicadas</p>
              <p className="font-display text-2xl font-extrabold tabular-nums mt-1">{myActivities.length}</p>
              <p className="text-xs text-blue-200 mt-0.5">{mySubmissions.length} entregues</p>
            </button>
            <button onClick={() => onNavigate('student_materials')} className="text-left rounded-2xl p-4 bg-gradient-to-br from-indigo-600 to-slate-800 text-white">
              <p className="text-xs text-indigo-100">Pastas & Materiais</p>
              <p className="font-display text-2xl font-extrabold tabular-nums mt-1">
                {studentFolderCards.length} pastas · {trackingSummary.total} itens
              </p>
              <p className="text-xs text-indigo-200 mt-0.5">
                {trackingSummary.pending} pendentes · {trackingSummary.inProgress} iniciados · {trackingSummary.completed} finalizados
              </p>
            </button>
            <button onClick={() => onNavigate('student_progress')} className="text-left rounded-2xl p-4 bg-gradient-to-br from-emerald-600 to-teal-700 text-white">
              <p className="text-xs text-emerald-100">Meu Progresso ({myStudent?.cefrLevel || 'CEFR'})</p>
              <p className="font-display text-2xl font-extrabold tabular-nums mt-1">{myStudent?.overallProgress ?? 0}%</p>
              <p className="text-xs text-emerald-200 mt-0.5">Frequência: {myStudent?.attendanceRate ?? 100}%</p>
            </button>
          </div>

          {studentFolderCards.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-violet-500" /> Pastas Compartilhadas pelo Professor
                </h2>
                <button
                  onClick={() => onNavigate('student_materials')}
                  className="text-xs font-semibold text-violet-500 hover:underline"
                >
                  Abrir painel completo →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {studentFolderCards.slice(0, 3).map((fc) => {
                  const meta = TRACKING_STATUS_META[fc.derivedStatus];
                  return (
                    <button
                      key={fc.name}
                      onClick={() => {
                        setSelectedFolderName(fc.name);
                        onNavigate('student_materials');
                      }}
                      className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-violet-500 bg-slate-50/70 dark:bg-[#19203E] transition-colors space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold truncate">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: fc.color }} />
                          <span className="truncate">{fc.name}</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {fc.materials.length} arquivo(s) · {fc.links.length} link(s)
                        {fc.dueDate ? ` · Prazo ${formatDateBR(fc.dueDate)}` : ''}
                      </p>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${fc.progressPct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
              <h2 className="font-display text-base font-bold mb-3">Evolução por Habilidade</h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="#334155" />
                    <PolarAngleAxis dataKey="skill" tick={{ fill: '#94a3b8', fontSize: 12 }} />
                    <Radar dataKey="value" stroke="#10b981" fill="#10b981" fillOpacity={0.35} />
                    <Tooltip />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-3">
              <h2 className="font-display text-base font-bold">Últimas Correções & Notificações</h2>
              {mySubmissions.slice(0, 3).map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => onNavigate('student_corrections')}
                  className="w-full text-left p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex items-center justify-between"
                >
                  <div>
                    <p className="text-sm font-bold">{sub.activityTitle}</p>
                    <p className="text-xs text-slate-500">{sub.annotations?.length || 0} anotações do professor</p>
                  </div>
                  <span className="font-display font-bold text-emerald-500 tabular-nums">{sub.score ?? '—'}/{sub.maxScore}</span>
                </button>
              ))}
              {notifications.slice(0, 2).map((n) => (
                <div key={n.id} className="p-3 rounded-xl bg-violet-500/10 text-xs">
                  <p className="font-bold">{n.title}</p>
                  <p className="text-slate-500">{n.message}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. MY PROFILE */}
      {activeView === 'student_profile' && (
        <div className="max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-6 space-y-4">
          <h1 className="font-display text-xl font-bold">Meu Perfil</h1>
          {myStudent ? (
            <>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-xs text-slate-500 block">Nome</span><strong>{myStudent.fullName}</strong></div>
                <div><span className="text-xs text-slate-500 block">Nível CEFR</span><strong>{myStudent.cefrLevel}</strong></div>
                <div><span className="text-xs text-slate-500 block">E-mail</span><strong>{myStudent.email}</strong></div>
                <div><span className="text-xs text-slate-500 block">Curso</span><strong>{myStudent.course}</strong></div>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="text-xs font-semibold block mb-1">Telefone</label>
                  <input type="text" value={phoneInput} onChange={(e) => setPhoneInput(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">WhatsApp</label>
                  <input type="text" value={whatsappInput} onChange={(e) => setWhatsappInput(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
              </div>
              <button
                onClick={async () => {
                  await updateStudent(myStudent.id, { phone: phoneInput, whatsapp: whatsappInput }, 'student');
                  notify('success', 'Contato atualizado');
                }}
                className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
              >
                Atualizar Contato
              </button>
            </>
          ) : (
            <p className="text-sm text-slate-500">Perfil de estudante não vinculado a este e-mail ainda.</p>
          )}
        </div>
      )}

      {/* 3. MY CLASSES (CLICKABLE TO ENTER CLASS / FOLDER) */}
      {activeView === 'student_classes' && (() => {
        const openedClass = openedClassId ? myClasses.find((c) => c.id === openedClassId) || null : null;

        if (openedClass) {
          const clsMaterials = myMaterials.filter(
            (m) => (m.assignedClassIds || []).includes(openedClass.id) || (m.folder || '') === openedClass.name
          );
          const clsLinks = myLinks.filter(
            (l) =>
              l.classId === openedClass.id ||
              (l.assignedClassIds || []).includes(openedClass.id) ||
              (l.folder || l.collectionName || '') === openedClass.name
          );
          const clsLessons = myLessons.filter((l) => l.classId === openedClass.id);
          const clsActivities = myActivities.filter((a) => a.classId === openedClass.id);

          return (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={() => setOpenedClassId(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131830] text-xs font-semibold hover:border-violet-500"
                >
                  <ArrowLeft className="w-4 h-4" /> Voltar para Minhas Turmas
                </button>
                <span className="text-xs font-bold px-3 py-1 rounded-xl bg-violet-500/15 text-violet-500">
                  CEFR {openedClass.cefrLevel} · {openedClass.schedule}
                </span>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 flex flex-col md:flex-row gap-5 items-start">
                <ClassCoverIllustration
                  theme={openedClass.coverTheme}
                  cefrLevel={openedClass.cefrLevel}
                  className="h-32 w-full md:w-56 shrink-0"
                />
                <div className="space-y-2 flex-1">
                  <h1 className="font-display text-xl font-bold">{openedClass.name}</h1>
                  <p className="text-xs text-slate-500">
                    Professor {openedClass.teacherName} · {openedClass.course || 'Idiomas'}
                  </p>
                  {openedClass.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{openedClass.description}</p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      onClick={() => setClassInnerTab('materials')}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        classInnerTab === 'materials'
                          ? 'bg-violet-600 text-white'
                          : 'bg-slate-100 dark:bg-[#1B2242] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <FolderOpen className="w-3.5 h-3.5" /> Materiais ({clsMaterials.length})
                    </button>
                    <button
                      onClick={() => setClassInnerTab('links')}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        classInnerTab === 'links'
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-[#1B2242] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" /> Links ({clsLinks.length})
                    </button>
                    <button
                      onClick={() => setClassInnerTab('lessons')}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        classInnerTab === 'lessons'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-[#1B2242] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" /> Aulas ({clsLessons.length})
                    </button>
                    <button
                      onClick={() => setClassInnerTab('activities')}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        classInnerTab === 'activities'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-[#1B2242] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <FileCheck2 className="w-3.5 h-3.5" /> Atividades ({clsActivities.length})
                    </button>
                  </div>
                </div>
              </div>

              {classInnerTab === 'materials' && (
                clsMaterials.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                    Nenhum material liberado nesta turma ainda.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {clsMaterials.map((m) => {
                      const trk = findTracking('material', m.id);
                      const st: MaterialTrackingStatus = trk?.status || 'pending';
                      const meta = TRACKING_STATUS_META[st];
                      const isHtml = m.fileType === 'HTML' || Boolean(m.htmlContent);
                      return (
                        <div key={m.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-500">
                                {isHtml ? <Code2 className="w-4 h-4 text-fuchsia-500" /> : <FileText className="w-4 h-4" />}
                                {m.fileType} · v{m.version}
                              </span>
                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>{meta.label}</span>
                            </div>
                            <h4 className="text-sm font-bold">{m.title}</h4>
                            {m.description && <p className="text-xs text-slate-500 line-clamp-2">{m.description}</p>}
                            {trk?.teacherNotes && (
                              <div className="p-2 rounded-xl bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
                                <strong>Professor:</strong> {trk.teacherNotes}
                              </div>
                            )}
                          </div>
                          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <div className="grid grid-cols-2 gap-2">
                              <button onClick={() => handleOpenMaterial(m)} className="py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1">
                                <Eye className="w-3.5 h-3.5" /> {isHtml ? 'Abrir HTML' : 'Visualizar'}
                              </button>
                              <button onClick={() => handleDownloadMaterial(m)} className="py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1">
                                <Download className="w-3.5 h-3.5" /> Baixar
                              </button>
                            </div>
                            <button
                              disabled={savingTrackingId === m.id}
                              onClick={() => {
                                setCompleteModalItem({
                                  targetKind: 'material',
                                  targetId: m.id,
                                  targetTitle: m.title,
                                  folderName: m.folder || openedClass.name,
                                  teacherId: m.teacherId,
                                  existingTracking: trk,
                                });
                                setStudentNoteInput(trk?.studentNote || '');
                              }}
                              className={`w-full py-1.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                                st === 'completed'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> {st === 'completed' ? 'Realizado ✓' : 'Marcar Realizado'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              {classInnerTab === 'links' && (
                clsLinks.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                    Nenhum link liberado nesta turma ainda.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {clsLinks.map((lnk) => {
                      const trk = findTracking('link', lnk.id);
                      const st: MaterialTrackingStatus = trk?.status || 'pending';
                      const meta = TRACKING_STATUS_META[st];
                      return (
                        <div key={lnk.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-sky-500">{lnk.category}</span>
                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>{meta.label}</span>
                            </div>
                            <p className="text-sm font-bold">{lnk.title}</p>
                            {lnk.description && <p className="text-xs text-slate-500">{lnk.description}</p>}
                          </div>
                          <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <a
                              href={lnk.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                void recordProgress({
                                  targetKind: 'link',
                                  targetId: lnk.id,
                                  targetTitle: lnk.title,
                                  folderName: lnk.folder || openedClass.name,
                                  teacherId: lnk.teacherId,
                                  status: st === 'completed' ? 'completed' : 'in_progress',
                                  silent: true,
                                })
                              }
                              className="flex-1 py-1.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> Abrir Link
                            </a>
                            <button
                              disabled={savingTrackingId === lnk.id}
                              onClick={() => {
                                setCompleteModalItem({
                                  targetKind: 'link',
                                  targetId: lnk.id,
                                  targetTitle: lnk.title,
                                  folderName: lnk.folder || openedClass.name,
                                  teacherId: lnk.teacherId,
                                  existingTracking: trk,
                                });
                                setStudentNoteInput(trk?.studentNote || '');
                              }}
                              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                                st === 'completed'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> {st === 'completed' ? 'Realizado ✓' : 'Marcar Realizado'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              {classInnerTab === 'lessons' && (
                clsLessons.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                    Nenhuma aula agendada nesta turma.
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] divide-y divide-slate-100 dark:divide-slate-800">
                    {clsLessons.map((l) => (
                      <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold">{l.title}</p>
                          <p className="text-xs text-slate-500">{formatDateBR(l.date)} às {l.time} · {l.topic || 'Aula da turma'}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={() => downloadLessonIcs(l)} className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1">
                            <CalendarPlus className="w-3.5 h-3.5 text-violet-500" /> .ics
                          </button>
                          {l.meetingUrl && (
                            <a href={l.meetingUrl} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1">
                              Entrar <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {classInnerTab === 'activities' && (
                clsActivities.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                    Nenhuma atividade publicada nesta turma.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {clsActivities.map((act) => (
                      <div key={act.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold">{act.title}</p>
                          <p className="text-xs text-slate-500">Prazo: {formatDateBR(act.dueDate)} · Valor: {act.maxScore} pts</p>
                        </div>
                        <button
                          onClick={() => {
                            setActiveActivity(act);
                            onNavigate(act.type === 'quiz' || act.type === 'assessment' ? 'student_assessments' : 'student_activities');
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                        >
                          Abrir atividade
                        </button>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          );
        }

        return (
          <div className="space-y-4">
            <div>
              <h1 className="font-display text-xl font-bold">Minhas Turmas</h1>
              <p className="text-xs text-slate-500">
                Clique em uma turma para entrar na pasta e acessar apenas os materiais, links e aulas autorizados para você.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {myClasses.length === 0 ? (
                <p className="text-sm text-slate-500">Você ainda não está matriculado em turmas.</p>
              ) : (
                myClasses.map((c) => {
                  const matCount = myMaterials.filter(
                    (m) => (m.assignedClassIds || []).includes(c.id) || (m.folder || '') === c.name
                  ).length;
                  const lnkCount = myLinks.filter(
                    (l) =>
                      l.classId === c.id ||
                      (l.assignedClassIds || []).includes(c.id) ||
                      (l.folder || l.collectionName || '') === c.name
                  ).length;
                  const lesCount = myLessons.filter((l) => l.classId === c.id).length;

                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        setOpenedClassId(c.id);
                        setClassInnerTab(matCount > 0 ? 'materials' : lnkCount > 0 ? 'links' : 'lessons');
                      }}
                      className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-violet-500 bg-white dark:bg-[#131830] p-4 space-y-2.5 transition-all group"
                    >
                      <ClassCoverIllustration theme={c.coverTheme} cefrLevel={c.cefrLevel} className="h-28 w-full" />
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-base font-bold group-hover:text-violet-500 transition-colors">{c.name}</h3>
                        <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-violet-500 shrink-0" />
                      </div>
                      <p className="text-xs text-slate-500">{c.schedule} · Professor {c.teacherName}</p>
                      {c.description && <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{c.description}</p>}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-semibold">
                        <span className="text-slate-500">
                          {matCount} arquivo(s) · {lnkCount} link(s) · {lesCount} aula(s)
                        </span>
                        <span className="text-violet-500">Entrar →</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      })()}

      {/* 4. LESSONS & CALENDAR */}
      {(activeView === 'student_lessons' || activeView === 'student_calendar') && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-xl font-bold">
                {activeView === 'student_calendar' ? 'Meu Calendário de Aulas' : 'Minhas Aulas'}
              </h1>
              <p className="text-xs text-slate-500">
                Acompanhe suas aulas agendadas e fixas semanais e salve diretamente na sua agenda.
              </p>
            </div>
            {myLessons.length > 0 && (
              <button
                onClick={() => {
                  downloadScheduleCollectionIcs(myStudent?.fullName || 'minhas-aulas', myLessons);
                  notify('success', 'Agenda completa (.ics) baixada!');
                }}
                className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <CalendarPlus className="w-3.5 h-3.5" /> Baixar Toda Agenda (.ics)
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] divide-y divide-slate-100 dark:divide-slate-800">
            {myLessons.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">Nenhuma aula agendada.</p>
            ) : (
              myLessons.map((l) => {
                const lessonMats = myMaterials.filter((m) => (l.materialIds || []).includes(m.id));
                const lessonLinks = myLinks.filter((lnk) => (l.linkIds || []).includes(lnk.id));
                const lessonActs = myActivities.filter((a) => (l.activityIds || []).includes(a.id));

                return (
                  <div key={l.id} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Calendar className="w-5 h-5 text-violet-500 shrink-0" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold">{l.title}</p>
                            {l.scheduleType === 'weekly_fixed' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-500 text-[10px] font-bold">
                                <Repeat className="w-3 h-3" /> Semanal Fixa
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            {formatDateBR(l.date)} às {l.time} · {l.durationMin || 60} min · {l.className || 'Aula Individual'}
                            {l.topic ? ` · ${l.topic}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => {
                            downloadLessonIcs(l);
                            notify('info', 'Arquivo .ics da aula baixado');
                          }}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-violet-500 text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <CalendarPlus className="w-3.5 h-3.5 text-violet-500" /> Salvar (.ics)
                        </button>
                        {l.meetingUrl && (
                          <a
                            href={l.meetingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            Entrar na aula <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {l.notes && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 pl-8">{l.notes}</p>
                    )}

                    {(lessonMats.length > 0 || lessonLinks.length > 0 || lessonActs.length > 0) && (
                      <div className="flex flex-wrap items-center gap-2 pl-8">
                        {lessonMats.map((m) => (
                          <button
                            key={m.id}
                            onClick={() => handleOpenMaterial(m)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/10 text-violet-500 text-xs font-semibold hover:bg-violet-500/20"
                          >
                            <FolderOpen className="w-3.5 h-3.5" /> {m.title}
                          </button>
                        ))}
                        {lessonLinks.map((lnk) => (
                          <a
                            key={lnk.id}
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              const existing = findTracking('link', lnk.id);
                              void recordProgress({
                                targetKind: 'link',
                                targetId: lnk.id,
                                targetTitle: lnk.title,
                                folderName: lnk.folder || lnk.collectionName || 'Geral',
                                teacherId: lnk.teacherId,
                                status: existing?.status === 'completed' ? 'completed' : 'in_progress',
                                silent: true,
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/10 text-sky-500 text-xs font-semibold hover:bg-sky-500/20"
                          >
                            <Link2 className="w-3.5 h-3.5" /> {lnk.title}
                          </a>
                        ))}
                        {lessonActs.map((act) => (
                          <button
                            key={act.id}
                            onClick={() =>
                              onNavigate(
                                act.type === 'quiz' || act.type === 'assessment'
                                  ? 'student_assessments'
                                  : 'student_activities'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-500 text-xs font-semibold hover:bg-emerald-500/20"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" /> {act.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 5. STUDENT FOLDERS & MATERIALS TRACKING DASHBOARD */}
      {activeView === 'student_materials' && (() => {
        const activeFolderObj =
          selectedFolderName === 'ALL'
            ? null
            : studentFolderCards.find((fc) => fc.name === selectedFolderName) || null;

        const searchLower = materialSearch.trim().toLowerCase();

        const visibleMaterials = myMaterials.filter((m) => {
          const fName = m.folder || 'Geral';
          if (selectedFolderName !== 'ALL' && fName !== selectedFolderName) return false;
          const trk = findTracking('material', m.id);
          const st: MaterialTrackingStatus = trk?.status || 'pending';
          if (statusFilter !== 'ALL' && st !== statusFilter) return false;
          if (
            searchLower &&
            !`${m.title} ${m.description} ${m.fileName} ${fName}`.toLowerCase().includes(searchLower)
          ) {
            return false;
          }
          return true;
        });

        const visibleLinks = myLinks.filter((lnk) => {
          const fName = lnk.folder || lnk.collectionName || 'Geral';
          if (selectedFolderName !== 'ALL' && fName !== selectedFolderName) return false;
          const trk = findTracking('link', lnk.id);
          const st: MaterialTrackingStatus = trk?.status || 'pending';
          if (statusFilter !== 'ALL' && st !== statusFilter) return false;
          if (
            searchLower &&
            !`${lnk.title} ${lnk.description} ${lnk.category} ${fName}`.toLowerCase().includes(searchLower)
          ) {
            return false;
          }
          return true;
        });

        return (
          <div className="space-y-5">
            {/* Header & Color-coded Status KPIs */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold">Minhas Pastas & Materiais</h1>
                <p className="text-xs text-slate-500">
                  Acesse suas pastas compartilhadas, leia conteúdos interativos, confira anotações do professor e marque o que já realizou.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  onClick={() => setStatusFilter(statusFilter === 'pending' ? 'ALL' : 'pending')}
                  className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 border transition-colors ${
                    statusFilter === 'pending'
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-amber-500/10 text-amber-600 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" /> Pendentes: {trackingSummary.pending}
                </button>
                <button
                  onClick={() => setStatusFilter(statusFilter === 'in_progress' ? 'ALL' : 'in_progress')}
                  className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 border transition-colors ${
                    statusFilter === 'in_progress'
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-sky-500/10 text-sky-600 dark:text-sky-300 border-sky-500/30'
                  }`}
                >
                  <PlayCircle className="w-3.5 h-3.5" /> Iniciados: {trackingSummary.inProgress}
                </button>
                <button
                  onClick={() => setStatusFilter(statusFilter === 'completed' ? 'ALL' : 'completed')}
                  className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 border transition-colors ${
                    statusFilter === 'completed'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Finalizados: {trackingSummary.completed}
                </button>
              </div>
            </div>

            {/* Shared Folders Selector Grid */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Pastas Compartilhadas ({studentFolderCards.length})
                </h2>
                {selectedFolderName !== 'ALL' && (
                  <button
                    onClick={() => setSelectedFolderName('ALL')}
                    className="text-xs font-semibold text-violet-500 hover:underline"
                  >
                    Ver todas as pastas
                  </button>
                )}
              </div>

              {studentFolderCards.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                  Nenhuma pasta ou material compartilhado ainda. Assim que seu professor enviar conteúdos, eles aparecerão aqui.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <button
                    onClick={() => setSelectedFolderName('ALL')}
                    className={`text-left rounded-2xl p-4 border transition-all ${
                      selectedFolderName === 'ALL'
                        ? 'border-violet-500 bg-violet-500/10 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] hover:border-violet-400'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <FolderOpen className="w-5 h-5 text-violet-500" />
                      <span className="text-[11px] font-bold text-slate-500">{trackingSummary.total} itens</span>
                    </div>
                    <p className="font-display text-sm font-bold mt-2">Todas as Pastas</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {trackingSummary.completed}/{trackingSummary.total} concluídos
                    </p>
                  </button>

                  {studentFolderCards.map((fc) => {
                    const isSelected = selectedFolderName === fc.name;
                    const meta = TRACKING_STATUS_META[fc.derivedStatus];
                    return (
                      <button
                        key={fc.name}
                        onClick={() => {
                          setSelectedFolderName(fc.name);
                          if (fc.folderDoc) {
                            void recordProgress({
                              targetKind: 'folder',
                              targetId: fc.folderDoc.id,
                              targetTitle: `Pasta: ${fc.name}`,
                              folderName: fc.name,
                              teacherId: fc.folderDoc.teacherId,
                              status: fc.folderTracking?.status === 'completed' ? 'completed' : 'in_progress',
                              silent: true,
                            });
                          }
                        }}
                        className={`text-left rounded-2xl p-4 border transition-all space-y-2 ${
                          isSelected
                            ? 'border-violet-500 bg-violet-500/10 shadow-sm'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] hover:border-violet-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0" style={{ backgroundColor: fc.color }}>
                            <FolderOpen className="w-4 h-4" />
                          </span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </div>
                        <div>
                          <p className="font-display text-sm font-bold truncate">{fc.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {fc.materials.length} arquivo(s) · {fc.links.length} link(s)
                          </p>
                        </div>
                        {(fc.sentDate || fc.dueDate) && (
                          <p className="text-[10px] text-slate-500">
                            {fc.sentDate ? `Envio: ${formatDateBR(fc.sentDate)}` : ''}
                            {fc.sentDate && fc.dueDate ? ' · ' : ''}
                            {fc.dueDate ? `Prazo: ${formatDateBR(fc.dueDate)}` : ''}
                          </p>
                        )}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-semibold text-slate-500">
                            <span>Progresso</span>
                            <span className="tabular-nums">{fc.progressPct}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${fc.progressPct}%` }} />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active Folder Banner with Teacher Notes & Folder Completion Action */}
            {activeFolderObj && (
              <div className="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: activeFolderObj.color }} />
                    <h3 className="font-display text-base font-bold">{activeFolderObj.name}</h3>
                    {activeFolderObj.sentDate && (
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        Enviada em {formatDateBR(activeFolderObj.sentDate)}
                      </span>
                    )}
                    {activeFolderObj.dueDate && (
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold">
                        Prazo: {formatDateBR(activeFolderObj.dueDate)}
                      </span>
                    )}
                  </div>
                  {activeFolderObj.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{activeFolderObj.description}</p>
                  )}
                  {activeFolderObj.folderTracking?.teacherNotes && (
                    <div className="mt-1.5 inline-flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-200">
                      <MessageSquareText className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                      <span>
                        <strong>Recado do Professor:</strong> {activeFolderObj.folderTracking.teacherNotes}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeFolderObj.totalItems > 0 && activeFolderObj.completed < activeFolderObj.totalItems && (
                    <button
                      disabled={savingTrackingId === `bulk-${activeFolderObj.name}`}
                      onClick={async () => {
                        setSavingTrackingId(`bulk-${activeFolderObj.name}`);
                        try {
                          for (const m of activeFolderObj.materials) {
                            if (findTracking('material', m.id)?.status !== 'completed') {
                              await recordProgress({
                                targetKind: 'material',
                                targetId: m.id,
                                targetTitle: m.title,
                                folderName: activeFolderObj.name,
                                teacherId: m.teacherId,
                                status: 'completed',
                                silent: true,
                              });
                            }
                          }
                          for (const lnk of activeFolderObj.links) {
                            if (findTracking('link', lnk.id)?.status !== 'completed') {
                              await recordProgress({
                                targetKind: 'link',
                                targetId: lnk.id,
                                targetTitle: lnk.title,
                                folderName: activeFolderObj.name,
                                teacherId: lnk.teacherId,
                                status: 'completed',
                                silent: true,
                              });
                            }
                          }
                          if (activeFolderObj.folderDoc) {
                            await recordProgress({
                              targetKind: 'folder',
                              targetId: activeFolderObj.folderDoc.id,
                              targetTitle: `Pasta: ${activeFolderObj.name}`,
                              folderName: activeFolderObj.name,
                              teacherId: activeFolderObj.folderDoc.teacherId,
                              status: 'completed',
                              silent: true,
                            });
                          }
                          notify('success', `Todos os itens da pasta "${activeFolderObj.name}" foram concluídos!`);
                        } finally {
                          setSavingTrackingId(null);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Concluir Pasta Inteira ({activeFolderObj.completed}/{activeFolderObj.totalItems})
                    </button>
                  )}
                  {activeFolderObj.folderDoc && (
                    <button
                      disabled={savingTrackingId === activeFolderObj.folderDoc.id}
                      onClick={() => {
                        setCompleteModalItem({
                          targetKind: 'folder',
                          targetId: activeFolderObj.folderDoc!.id,
                          targetTitle: `Pasta: ${activeFolderObj.name}`,
                          folderName: activeFolderObj.name,
                          teacherId: activeFolderObj.folderDoc!.teacherId,
                          existingTracking: activeFolderObj.folderTracking,
                        });
                        setStudentNoteInput(activeFolderObj.folderTracking?.studentNote || '');
                      }}
                      className="px-3.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <MessageSquareText className="w-4 h-4" />
                      {activeFolderObj.folderTracking?.status === 'completed'
                        ? 'Editar Comentário da Pasta'
                        : 'Enviar Comentário / Concluir'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Search & Filter Row */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={materialSearch}
                  onChange={(e) => setMaterialSearch(e.target.value)}
                  placeholder="Buscar material, conteúdo HTML ou link..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | MaterialTrackingStatus)}
                className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
              >
                <option value="ALL">Todos os status</option>
                <option value="pending">Pendentes</option>
                <option value="in_progress">Iniciados / Abertos</option>
                <option value="completed">Finalizados</option>
              </select>
            </div>

            {/* Materials & HTML Files Cards */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Arquivos & Páginas Interativas ({visibleMaterials.length})
              </h3>
              {visibleMaterials.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">Nenhum arquivo encontrado com os filtros atuais.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {visibleMaterials.map((m) => {
                    const trk = findTracking('material', m.id);
                    const status: MaterialTrackingStatus = trk?.status || 'pending';
                    const meta = TRACKING_STATUS_META[status];
                    const isHtml = m.fileType === 'HTML' || Boolean(m.htmlContent);

                    return (
                      <div
                        key={m.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-500">
                              {isHtml ? <Code2 className="w-4 h-4 text-fuchsia-500" /> : <FileText className="w-4 h-4" />}
                              {m.fileType} · v{m.version} · {m.folder || 'Geral'}
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                          </div>

                          <div>
                            <h4 className="text-sm font-bold">{m.title}</h4>
                            {m.description && <p className="text-xs text-slate-500 mt-1 line-clamp-2">{m.description}</p>}
                          </div>

                          {/* Dates & Tracking Timestamps */}
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                            {(trk?.sentDate || m.sentDate) && (
                              <span>Envio: <strong>{formatDateBR(trk?.sentDate || m.sentDate)}</strong></span>
                            )}
                            {trk?.dueDate && (
                              <span className="text-amber-600 dark:text-amber-300">
                                Prazo: <strong>{formatDateBR(trk.dueDate)}</strong>
                              </span>
                            )}
                            {trk?.resentCount ? (
                              <span className="inline-flex items-center gap-0.5 text-violet-500 font-semibold">
                                <RefreshCw className="w-3 h-3" /> Reenviado {trk.resentCount}x
                              </span>
                            ) : null}
                          </div>

                          {(trk?.openedAt || trk?.completedAt) && (
                            <div className="text-[10px] text-slate-400 space-y-0.5">
                              {trk.openedAt && <p>Abriu em: {formatIsoShortBR(trk.openedAt)}</p>}
                              {trk.completedAt && <p className="text-emerald-500 font-semibold">Finalizado em: {formatIsoShortBR(trk.completedAt)}</p>}
                            </div>
                          )}

                          {/* Teacher Notes Highlight */}
                          {trk?.teacherNotes && (
                            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-200">
                              <strong className="block text-[10px] uppercase tracking-wide text-amber-600 dark:text-amber-400">
                                Anotação do Professor
                              </strong>
                              {trk.teacherNotes}
                            </div>
                          )}

                          {trk?.studentNote && (
                            <div className="p-2 rounded-xl bg-emerald-500/10 text-[11px] text-emerald-700 dark:text-emerald-300">
                              <strong>Minha nota:</strong> {trk.studentNote}
                            </div>
                          )}
                        </div>

                        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              onClick={() => handleOpenMaterial(m)}
                              className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                            >
                              <Eye className="w-3.5 h-3.5" /> {isHtml ? 'Abrir HTML' : 'Visualizar'}
                            </button>
                            <button
                              onClick={() => handleDownloadMaterial(m)}
                              className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-violet-500 text-xs font-semibold"
                            >
                              <Download className="w-3.5 h-3.5" /> Baixar
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            {status === 'pending' && (
                              <button
                                disabled={savingTrackingId === m.id}
                                onClick={() =>
                                  void recordProgress({
                                    targetKind: 'material',
                                    targetId: m.id,
                                    targetTitle: m.title,
                                    folderName: m.folder || 'Geral',
                                    teacherId: m.teacherId,
                                    status: 'in_progress',
                                  })
                                }
                                className="flex-1 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1"
                              >
                                <PlayCircle className="w-3.5 h-3.5" /> Iniciar
                              </button>
                            )}
                            <button
                              disabled={savingTrackingId === m.id}
                              onClick={() => {
                                setCompleteModalItem({
                                  targetKind: 'material',
                                  targetId: m.id,
                                  targetTitle: m.title,
                                  folderName: m.folder || 'Geral',
                                  teacherId: m.teacherId,
                                  existingTracking: trk,
                                });
                                setStudentNoteInput(trk?.studentNote || '');
                              }}
                              className={`flex-1 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                                status === 'completed'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {status === 'completed' ? 'Realizado ✓' : 'Marcar Realizado'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Links inside Folder */}
            {visibleLinks.length > 0 && (
              <div className="space-y-3 pt-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Links de Estudo na Pasta ({visibleLinks.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {visibleLinks.map((lnk) => {
                    const trk = findTracking('link', lnk.id);
                    const status: MaterialTrackingStatus = trk?.status || 'pending';
                    const meta = TRACKING_STATUS_META[status];

                    return (
                      <div
                        key={lnk.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-sky-500 inline-flex items-center gap-1">
                              <Link2 className="w-3.5 h-3.5" /> {lnk.folder || lnk.collectionName} · {lnk.category}
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                          </div>
                          <p className="text-sm font-bold">{lnk.title}</p>
                          {lnk.description && <p className="text-xs text-slate-500">{lnk.description}</p>}
                          {trk?.teacherNotes && (
                            <p className="text-xs p-2 rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-200">
                              <strong>Professor:</strong> {trk.teacherNotes}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <a
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              void recordProgress({
                                targetKind: 'link',
                                targetId: lnk.id,
                                targetTitle: lnk.title,
                                folderName: lnk.folder || lnk.collectionName || 'Geral',
                                teacherId: lnk.teacherId,
                                status: status === 'completed' ? 'completed' : 'in_progress',
                                silent: true,
                              })
                            }
                            className="flex-1 py-1.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Abrir Link
                          </a>
                          <button
                            disabled={savingTrackingId === lnk.id}
                            onClick={() => {
                              setCompleteModalItem({
                                targetKind: 'link',
                                targetId: lnk.id,
                                targetTitle: lnk.title,
                                folderName: lnk.folder || lnk.collectionName || 'Geral',
                                teacherId: lnk.teacherId,
                                existingTracking: trk,
                              });
                              setStudentNoteInput(trk?.studentNote || '');
                            }}
                            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                              status === 'completed'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {status === 'completed' ? 'Realizado ✓' : 'Marcar Realizado'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 6 & 8. ACTIVITIES & ASSESSMENTS (RUN QUIZZES OR SUBMIT WORK) */}
      {(activeView === 'student_activities' || activeView === 'student_assessments') && (
        <div className="space-y-4">
          {myActivities
            .filter((a) =>
              activeView === 'student_assessments'
                ? a.type === 'quiz' || a.type === 'assessment'
                : a.type === 'task' || a.type === 'exercise'
            )
            .map((act) => {
              const sub = mySubmissions.find((s) => s.activityId === act.id);
              return (
                <div key={act.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold text-violet-500 uppercase">{act.type} · CEFR {act.cefrLevel}</p>
                    <h3 className="font-display text-base font-bold mt-0.5">{act.title}</h3>
                    <p className="text-xs text-slate-500 mt-1">{act.description}</p>
                    <p className="text-xs text-slate-400 mt-1">Prazo: {formatDateBR(act.dueDate)} · Valor: {act.maxScore} pts</p>
                  </div>
                  <div className="flex items-center gap-3">
                    {sub && (
                      <span className="text-xs font-bold text-emerald-500">
                        Status: {sub.status} ({sub.score ?? '—'}/{sub.maxScore})
                      </span>
                    )}
                    {(!sub || sub.status !== 'completed') && (
                      <button
                        onClick={() => {
                          setActiveActivity(act);
                          setEssayAnswer(sub?.originalText || '');
                        }}
                        className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                      >
                        {sub ? 'Reenviar / Responder' : act.questions?.length ? 'Iniciar Quiz' : 'Enviar Resposta'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

          {activeActivity && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 overflow-y-auto">
              <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
                <h2 className="font-display text-lg font-bold">{activeActivity.title}</h2>
                <form onSubmit={handleSubmitActivity} className="space-y-4">
                  {activeActivity.questions && activeActivity.questions.length > 0 ? (
                    <div className="space-y-4">
                      {activeActivity.questions.map((q, idx) => (
                        <div key={q.id} className="p-4 rounded-xl bg-slate-50 dark:bg-[#19203E] space-y-2">
                          <p className="text-sm font-bold">{idx + 1}. {q.prompt} ({q.points} pts)</p>
                          {(q.options || []).map((opt, oIdx) => (
                            <label key={oIdx} className="flex items-center gap-2 text-xs cursor-pointer py-1">
                              <input
                                type="radio"
                                required
                                name={`ans-${q.id}`}
                                checked={quizChoices[q.id] === oIdx}
                                onChange={() => setQuizChoices({ ...quizChoices, [q.id]: oIdx })}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <textarea
                        rows={6}
                        value={essayAnswer}
                        onChange={(e) => setEssayAnswer(e.target.value)}
                        placeholder="Escreva sua redação ou resposta aqui..."
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                      />
                      <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-400 text-xs cursor-pointer">
                        <Upload className="w-4 h-4 text-violet-500" />
                        <span>{answerFile ? answerFile.name : 'Anexar arquivo opcional (PDF, JPG, PNG)'}</span>
                        <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setAnswerFile(e.target.files?.[0] || null)} className="hidden" />
                      </label>
                    </>
                  )}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setActiveActivity(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                    <button type="submit" disabled={submitting} className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                      {submitting ? 'Enviando...' : 'Confirmar Entrega'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7 & 9. MY CORRECTIONS & GRADES */}
      {(activeView === 'student_corrections' || activeView === 'student_grades') && (
        <div className="space-y-4">
          {mySubmissions.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhuma correção ou nota disponível ainda.</p>
          ) : (
            mySubmissions.map((sub) => (
              <div key={sub.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-bold">{sub.activityTitle}</h3>
                    <p className="text-xs text-slate-500">Status: <strong>{sub.status}</strong> · Tentativa #{sub.attemptNumber}</p>
                  </div>
                  <div className="font-display text-2xl font-extrabold text-emerald-500 tabular-nums">
                    {sub.score ?? '—'}/{sub.maxScore}
                  </div>
                </div>
                {sub.generalFeedback && (
                  <div className="p-3.5 rounded-xl bg-violet-500/10 text-xs leading-relaxed">
                    <strong>Feedback do Professor:</strong> {sub.generalFeedback}
                  </div>
                )}
                {sub.annotations && sub.annotations.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-slate-500">Anotações no documento ({sub.annotations.length}):</p>
                    {sub.annotations.map((ann, idx) => (
                      <div key={ann.id} className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-[#19203E] flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ann.color }} />
                        <span>
                          <strong>#{idx + 1} (Pág {ann.page} · {ann.tool}):</strong> {ann.text || 'Marcação visual no texto'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* 10. PROGRESS */}
      {activeView === 'student_progress' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-6 space-y-4">
          <h1 className="font-display text-xl font-bold">Meu Progresso Pedagógico ({myStudent?.cefrLevel || 'CEFR'})</h1>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke="#334155" />
                  <PolarAngleAxis dataKey="skill" tick={{ fill: '#94a3b8', fontSize: 12 }} />
                  <Radar dataKey="value" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.35} />
                  <Tooltip />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-3">
              {radarData.map((r) => (
                <div key={r.skill} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{r.skill}</span>
                    <span className="tabular-nums">{r.value}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${r.value}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 12. STUDY LINKS */}
      {activeView === 'student_links' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {myLinks.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum link de estudo compartilhado ainda.</p>
          ) : (
            myLinks.map((lnk) => {
              const trk = findTracking('link', lnk.id);
              const status: MaterialTrackingStatus = trk?.status || 'pending';
              const meta = TRACKING_STATUS_META[status];
              return (
                <div
                  key={lnk.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold text-violet-500">{lnk.collectionName} · {lnk.category}</p>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-sm font-bold">{lnk.title}</p>
                    <p className="text-xs text-slate-500">{lnk.description}</p>
                    {trk?.teacherNotes && (
                      <p className="text-xs p-2 rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-200 mt-1">
                        <strong>Professor:</strong> {trk.teacherNotes}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <a
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        void recordProgress({
                          targetKind: 'link',
                          targetId: lnk.id,
                          targetTitle: lnk.title,
                          folderName: lnk.folder || lnk.collectionName || 'Geral',
                          teacherId: lnk.teacherId,
                          status: status === 'completed' ? 'completed' : 'in_progress',
                          silent: true,
                        })
                      }
                      className="flex-1 py-1.5 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      Abrir link <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      disabled={savingTrackingId === lnk.id}
                      onClick={() => {
                        setCompleteModalItem({
                          targetKind: 'link',
                          targetId: lnk.id,
                          targetTitle: lnk.title,
                          folderName: lnk.folder || lnk.collectionName || 'Geral',
                          teacherId: lnk.teacherId,
                          existingTracking: trk,
                        });
                        setStudentNoteInput(trk?.studentNote || '');
                      }}
                      className={`py-1.5 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 ${
                        status === 'completed'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {status === 'completed' ? 'Realizado' : 'Finalizar'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 13. STUDENT MESSAGES */}
      {activeView === 'student_messages' && (
        <div className="max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm font-bold">
            Mensagens com seu Professor
          </div>
          <div className="p-5 space-y-3 max-h-96 overflow-y-auto">
            {myMessages.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-8">Envie sua primeira dúvida ao professor.</p>
            ) : (
              myMessages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3 rounded-2xl max-w-md text-xs ${
                    m.senderRole === 'student'
                      ? 'bg-violet-600 text-white ml-auto'
                      : 'bg-slate-100 dark:bg-[#1B2242] mr-auto'
                  }`}
                >
                  <p className="font-bold opacity-80 mb-0.5">{m.senderName}</p>
                  <p>{m.body}</p>
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleSendStudentMsg} className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex gap-2">
            <input
              type="text"
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              placeholder="Escreva sua mensagem..."
              className="flex-1 px-3.5 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold inline-flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5" /> Enviar
            </button>
          </form>
        </div>
      )}

      {/* SANDBOXED HTML & FILE PREVIEW MODAL */}
      {previewMaterial && (() => {
        const trk = findTracking('material', previewMaterial.id);
        const isHtml = previewMaterial.fileType === 'HTML' || Boolean(previewMaterial.htmlContent);
        const fileSrc = previewMaterial.storageUrl || previewMaterial.inlinePreview;
        const isImage = ['JPG', 'JPEG', 'PNG', 'WEBP'].includes(previewMaterial.fileType.toUpperCase());
        const isPdf = previewMaterial.fileType.toUpperCase() === 'PDF';

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 overflow-y-auto">
            <div className="w-full max-w-4xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold text-violet-500">
                    {previewMaterial.folder || 'Geral'} · {previewMaterial.fileType} · v{previewMaterial.version}
                  </span>
                  <h2 className="font-display text-lg font-bold">{previewMaterial.title}</h2>
                  {previewMaterial.description && (
                    <p className="text-xs text-slate-500 mt-0.5">{previewMaterial.description}</p>
                  )}
                </div>
                <button
                  onClick={() => setPreviewMaterial(null)}
                  className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Fechar visualização"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {trk?.teacherNotes && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-200">
                  <strong>Anotação do Professor:</strong> {trk.teacherNotes}
                </div>
              )}

              {isHtml ? (
                <iframe
                  title={previewMaterial.title}
                  sandbox=""
                  srcDoc={sanitizeHtmlForSandbox(previewMaterial.htmlContent || '')}
                  className="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
                />
              ) : isImage && fileSrc ? (
                <div className="flex justify-center bg-slate-100 dark:bg-[#0f1428] rounded-xl p-3 max-h-[60vh] overflow-auto">
                  <img src={fileSrc} alt={previewMaterial.title} className="max-h-[55vh] rounded-lg object-contain" />
                </div>
              ) : isPdf && fileSrc ? (
                <iframe
                  title={previewMaterial.title}
                  src={fileSrc}
                  className="w-full h-[60vh] rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
                />
              ) : (
                <div className="p-8 rounded-xl bg-slate-50 dark:bg-[#19203E] text-center space-y-2">
                  <FileText className="w-10 h-10 text-violet-500 mx-auto" />
                  <p className="text-sm font-bold">{previewMaterial.fileName}</p>
                  <p className="text-xs text-slate-500">
                    Clique em "Baixar arquivo" abaixo para abrir este material no seu dispositivo.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => handleDownloadMaterial(previewMaterial)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar arquivo
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPreviewMaterial(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Fechar
                  </button>
                  <button
                    onClick={() => {
                      const target = previewMaterial;
                      setPreviewMaterial(null);
                      setCompleteModalItem({
                        targetKind: 'material',
                        targetId: target.id,
                        targetTitle: target.title,
                        folderName: target.folder || 'Geral',
                        teacherId: target.teacherId,
                        existingTracking: trk,
                      });
                      setStudentNoteInput(trk?.studentNote || '');
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {trk?.status === 'completed' ? 'Já Realizado (Editar nota)' : 'Marcar como Realizado'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* STUDENT COMPLETE / NOTE MODAL */}
      {completeModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold text-emerald-500 uppercase">Confirmar Conclusão</p>
                <h3 className="font-display text-base font-bold mt-0.5">{completeModalItem.targetTitle}</h3>
              </div>
              <button
                onClick={() => setCompleteModalItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">
                Comentário ou dúvida para o professor (opcional)
              </label>
              <textarea
                rows={3}
                value={studentNoteInput}
                onChange={(e) => setStudentNoteInput(e.target.value)}
                placeholder="Ex.: Concluí todos os exercícios e revisei o vocabulário."
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {completeModalItem.existingTracking?.status === 'completed' && (
                <button
                  type="button"
                  onClick={async () => {
                    await recordProgress({
                      targetKind: completeModalItem.targetKind,
                      targetId: completeModalItem.targetId,
                      targetTitle: completeModalItem.targetTitle,
                      folderName: completeModalItem.folderName,
                      teacherId: completeModalItem.teacherId,
                      status: 'in_progress',
                      studentNote: studentNoteInput,
                    });
                    setCompleteModalItem(null);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-sky-500/40 text-sky-500 text-xs font-semibold"
                >
                  Voltar p/ Iniciado
                </button>
              )}
              <button
                type="button"
                onClick={() => setCompleteModalItem(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingTrackingId === completeModalItem.targetId}
                onClick={async () => {
                  await recordProgress({
                    targetKind: completeModalItem.targetKind,
                    targetId: completeModalItem.targetId,
                    targetTitle: completeModalItem.targetTitle,
                    folderName: completeModalItem.folderName,
                    teacherId: completeModalItem.teacherId,
                    status: 'completed',
                    studentNote: studentNoteInput,
                  });
                  setCompleteModalItem(null);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" /> Confirmar Finalizado
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
