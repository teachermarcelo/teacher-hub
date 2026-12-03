import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  ExternalLink,
  FileCheck2,
  FolderOpen,
  Link2,
  Repeat,
  Send,
  Upload,
} from 'lucide-react';
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createSubmission,
  resubmitStudentWork,
  sendMessage,
  updateStudent,
  uploadFileToStorage,
} from '../../services/firestoreService';
import { ActivityRecord, StudentNavKey, SubmissionAnswer } from '../../types/lms';
import { ClassCoverIllustration } from '../../components/ClassCoverIllustration';
import { formatDateBR, normalizeEmail } from '../../utils/security';

interface Props {
  activeView: StudentNavKey;
  onNavigate: (nav: StudentNavKey) => void;
}

export const StudentPortal: React.FC<Props> = ({ activeView, onNavigate }) => {
  const { firebaseUser, isSuperAdmin, previewStudentEmail, setPreviewStudentEmail } = useAuth();
  const { students, classes, lessons, materials, activities, submissions, links, messages, notifications } = useData();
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
    () => classes.filter((c) => !c.deleted && (c.studentEmails || []).includes(effectiveEmail)),
    [classes, effectiveEmail]
  );
  const myLessons = useMemo(
    () =>
      lessons
        .filter((l) => !l.deleted && (l.studentEmails || []).includes(effectiveEmail))
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)),
    [lessons, effectiveEmail]
  );
  const myMaterials = useMemo(
    () => materials.filter((m) => !m.deleted && (m.studentEmails || []).includes(effectiveEmail)),
    [materials, effectiveEmail]
  );
  const myActivities = useMemo(
    () => activities.filter((a) => !a.deleted && a.status === 'published' && (a.studentEmails || []).includes(effectiveEmail)),
    [activities, effectiveEmail]
  );
  const mySubmissions = useMemo(
    () => submissions.filter((s) => !s.deleted && normalizeEmail(s.studentEmail) === effectiveEmail),
    [submissions, effectiveEmail]
  );
  const myLinks = useMemo(
    () => links.filter((l) => !l.deleted && l.status === 'active' && (l.studentEmails || []).includes(effectiveEmail)),
    [links, effectiveEmail]
  );
  const myMessages = useMemo(
    () =>
      messages
        .filter((m) => normalizeEmail(m.studentEmail) === effectiveEmail)
        .sort((a, b) => String(a.id).localeCompare(String(b.id))),
    [messages, effectiveEmail]
  );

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
              <p className="text-xs text-indigo-100">Materiais Disponíveis</p>
              <p className="font-display text-2xl font-extrabold tabular-nums mt-1">{myMaterials.length}</p>
              <p className="text-xs text-indigo-200 mt-0.5">Prontos para download</p>
            </button>
            <button onClick={() => onNavigate('student_progress')} className="text-left rounded-2xl p-4 bg-gradient-to-br from-emerald-600 to-teal-700 text-white">
              <p className="text-xs text-emerald-100">Meu Progresso ({myStudent?.cefrLevel || 'CEFR'})</p>
              <p className="font-display text-2xl font-extrabold tabular-nums mt-1">{myStudent?.overallProgress ?? 0}%</p>
              <p className="text-xs text-emerald-200 mt-0.5">Frequência: {myStudent?.attendanceRate ?? 100}%</p>
            </button>
          </div>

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

      {/* 3. MY CLASSES */}
      {activeView === 'student_classes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {myClasses.length === 0 ? (
            <p className="text-sm text-slate-500">Você ainda não está matriculado em turmas.</p>
          ) : (
            myClasses.map((c) => (
              <div key={c.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 space-y-2.5">
                <ClassCoverIllustration theme={c.coverTheme} cefrLevel={c.cefrLevel} className="h-28 w-full" />
                <h3 className="font-display text-base font-bold">{c.name}</h3>
                <p className="text-xs text-slate-500">{c.schedule} · Professor {c.teacherName}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">{c.description}</p>
              </div>
            ))
          )}
        </div>
      )}

      {/* 4. LESSONS & CALENDAR */}
      {(activeView === 'student_lessons' || activeView === 'student_calendar') && (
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
                  <div className="flex flex-wrap items-center justify-between gap-4">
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
                          {formatDateBR(l.date)} às {l.time} · {l.className || 'Individual'}
                          {l.topic ? ` · ${l.topic}` : ''}
                        </p>
                      </div>
                    </div>
                    {l.meetingUrl && (
                      <a
                        href={l.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        Entrar na aula <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  {l.notes && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 pl-8">{l.notes}</p>
                  )}

                  {(lessonMats.length > 0 || lessonLinks.length > 0 || lessonActs.length > 0) && (
                    <div className="flex flex-wrap items-center gap-2 pl-8">
                      {lessonMats.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => onNavigate('student_materials')}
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
      )}

      {/* 5. MATERIALS */}
      {activeView === 'student_materials' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {myMaterials.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum material recebido ainda.</p>
          ) : (
            myMaterials.map((m) => (
              <div key={m.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-violet-500 text-xs font-bold"><FolderOpen className="w-4 h-4" /> {m.fileType} · v{m.version}</div>
                  <h3 className="text-sm font-bold mt-1.5">{m.title}</h3>
                  <p className="text-xs text-slate-500 mt-1">{m.description}</p>
                </div>
                <button
                  onClick={() => {
                    const src = m.storageUrl || m.inlinePreview;
                    if (src) {
                      const a = document.createElement('a');
                      a.href = src;
                      a.download = m.fileName;
                      a.target = '_blank';
                      a.rel = 'noopener noreferrer';
                      a.click();
                    } else {
                      const blob = new Blob([`${m.title}\n\n${m.description || ''}`], { type: 'text/plain' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${m.title}.txt`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }
                    notify('info', 'Material baixado');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar {m.fileName}
                </button>
              </div>
            ))
          )}
        </div>
      )}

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
            myLinks.map((lnk) => (
              <a
                key={lnk.id}
                href={lnk.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 hover:border-violet-500 transition-colors flex items-start justify-between gap-3"
              >
                <div>
                  <p className="text-[11px] font-bold text-violet-500">{lnk.collectionName} · {lnk.category}</p>
                  <p className="text-sm font-bold mt-0.5">{lnk.title}</p>
                  <p className="text-xs text-slate-500 mt-1">{lnk.description}</p>
                </div>
                <ExternalLink className="w-4 h-4 text-violet-500 shrink-0 mt-1" />
              </a>
            ))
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
    </div>
  );
};
