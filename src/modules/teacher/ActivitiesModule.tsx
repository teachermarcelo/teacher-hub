import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Edit3, FileCheck2, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { createActivity, updateActivity } from '../../services/firestoreService';
import { ActivityRecord, CEFRLevel, EnglishSkills, QuizQuestion } from '../../types/lms';
import { formatDateBR, generateSafeId } from '../../utils/security';

interface Props {
  mode: 'activities' | 'assessments';
}

const CEFR_LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const ActivitiesModule: React.FC<Props> = ({ mode }) => {
  const { firebaseUser, isSuperAdmin } = useAuth();
  const { activities, classes, students, submissions } = useData();
  const { notify, confirmAction } = useToast();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ActivityRecord | null>(null);

  const [form, setForm] = useState({
    title: '',
    type: (mode === 'assessments' ? 'quiz' : 'task') as ActivityRecord['type'],
    description: '',
    classId: '',
    cefrLevel: 'B1' as CEFRLevel,
    skill: 'general' as keyof EnglishSkills | 'general',
    dueDate: new Date().toISOString().slice(0, 10),
    maxScore: 100,
    maxAttempts: 2,
    status: 'published' as ActivityRecord['status'],
    questions: [] as QuizQuestion[],
  });

  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted), [classes]);
  const activeStudents = useMemo(() => students.filter((s) => !s.deleted), [students]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities
      .filter((a) => !a.deleted)
      .filter((a) =>
        mode === 'assessments'
          ? a.type === 'quiz' || a.type === 'assessment'
          : a.type === 'task' || a.type === 'exercise'
      )
      .filter((a) => !q || a.title.toLowerCase().includes(q) || (a.className || '').toLowerCase().includes(q));
  }, [activities, mode, search]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      title: '',
      type: mode === 'assessments' ? 'quiz' : 'task',
      description: '',
      classId: activeClasses[0]?.id || '',
      cefrLevel: 'B1',
      skill: 'general',
      dueDate: new Date().toISOString().slice(0, 10),
      maxScore: 100,
      maxAttempts: 2,
      status: 'published',
      questions:
        mode === 'assessments'
          ? [
              {
                id: generateSafeId('q'),
                prompt: '',
                type: 'objective',
                options: ['', '', '', ''],
                correctOptionIndex: 0,
                points: 50,
              },
            ]
          : [],
    });
    setModalOpen(true);
  };

  const openEdit = (act: ActivityRecord) => {
    setEditing(act);
    setForm({
      title: act.title,
      type: act.type,
      description: act.description || '',
      classId: act.classId || '',
      cefrLevel: act.cefrLevel,
      skill: act.skill,
      dueDate: act.dueDate || '',
      maxScore: act.maxScore,
      maxAttempts: act.maxAttempts,
      status: act.status,
      questions: act.questions || [],
    });
    setModalOpen(true);
  };

  const handleAddQuestion = () => {
    setForm((prev) => ({
      ...prev,
      questions: [
        ...prev.questions,
        {
          id: generateSafeId('q'),
          prompt: '',
          type: 'objective',
          options: ['', '', '', ''],
          correctOptionIndex: 0,
          points: 25,
        },
      ],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !form.title.trim()) return;
    const cls = activeClasses.find((c) => c.id === form.classId);
    const studentIds = cls ? cls.studentIds : activeStudents.map((s) => s.id);
    const studentEmails = cls ? cls.studentEmails : activeStudents.map((s) => s.studentEmail);
    const role = isSuperAdmin ? 'admin' : 'teacher';

    try {
      if (editing) {
        await updateActivity(
          editing.id,
          { ...form, className: cls?.name || 'Todos', studentIds, studentEmails },
          role
        );
        notify('success', 'Atualizado com sucesso');
      } else {
        await createActivity(
          firebaseUser.uid,
          { ...form, className: cls?.name || 'Todos', studentIds, studentEmails },
          role
        );
        notify('success', mode === 'assessments' ? 'Avaliação publicada' : 'Atividade publicada', 'Alunos notificados.');
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Erro ao salvar');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {mode === 'assessments' ? 'Avaliações e Quizzes (Correção Automática)' : 'Atividades e Exercícios'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {mode === 'assessments'
              ? 'Crie quizzes objetivos com correção instantânea e avaliações formais por habilidade CEFR.'
              : 'Atribua tarefas, redações e exercícios com prazos, pontuação e controle de tentativas.'}
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          {mode === 'assessments' ? 'Criar Avaliação / Quiz' : 'Criar Atividade'}
        </button>
      </div>

      <div className="relative max-w-xs">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por título ou turma..."
          className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-12 text-center">
          {mode === 'assessments' ? (
            <Award className="w-10 h-10 text-violet-500 mx-auto mb-3 opacity-70" />
          ) : (
            <FileCheck2 className="w-10 h-10 text-violet-500 mx-auto mb-3 opacity-70" />
          )}
          <p className="text-sm font-semibold">Nenhum registro publicado ainda.</p>
          <button onClick={openCreate} className="mt-3 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
            + Criar agora
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((act) => {
            const subCount = submissions.filter((s) => !s.deleted && s.activityId === act.id).length;
            return (
              <div
                key={act.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-violet-500 uppercase">
                      {act.type} · CEFR {act.cefrLevel}
                    </span>
                    <span className="font-semibold text-emerald-500 capitalize">{act.status}</span>
                  </div>
                  <h3 className="font-display text-base font-bold mt-2">{act.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                    {act.description || 'Sem descrição.'}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-500">
                    <span>Turma: <strong>{act.className || 'Todos'}</strong></span>
                    <span>Prazo: <strong>{formatDateBR(act.dueDate)}</strong></span>
                    <span>Valor: <strong className="tabular-nums">{act.maxScore} pts</strong></span>
                    <span>Questões: <strong className="tabular-nums">{act.questions?.length || 0}</strong></span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold tabular-nums">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {subCount} entrega(s)
                  </span>
                  <div className="flex items-center gap-1">
                    <button onClick={() => openEdit(act)} className="p-1.5 text-slate-400 hover:text-blue-500">
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Mover para Lixeira?',
                          message: `"${act.title}" será movida para a Lixeira.`,
                          confirmLabel: 'Mover',
                          danger: true,
                        });
                        if (ok) {
                          await updateActivity(act.id, { deleted: true }, isSuperAdmin ? 'admin' : 'teacher');
                          notify('success', 'Movido para Lixeira');
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Builder */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">
                {editing ? 'Editar' : mode === 'assessments' ? 'Nova Avaliação / Quiz' : 'Nova Atividade'}
              </h2>
              <button onClick={() => setModalOpen(false)}><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold block mb-1">Título *</label>
                  <input required type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Tipo</label>
                  <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ActivityRecord['type'] })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    {mode === 'assessments' ? (
                      <>
                        <option value="quiz">Quiz (Correção Automática)</option>
                        <option value="assessment">Avaliação Formal</option>
                      </>
                    ) : (
                      <>
                        <option value="task">Tarefa / Redação</option>
                        <option value="exercise">Exercício Prático</option>
                      </>
                    )}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Turma</label>
                  <select value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="">Todos os alunos</option>
                    {activeClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Nível CEFR</label>
                  <select value={form.cefrLevel} onChange={(e) => setForm({ ...form, cefrLevel: e.target.value as CEFRLevel })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    {CEFR_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Habilidade</label>
                  <select value={form.skill} onChange={(e) => setForm({ ...form, skill: e.target.value as keyof EnglishSkills | 'general' })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="general">Geral</option>
                    <option value="listening">Listening</option>
                    <option value="speaking">Speaking</option>
                    <option value="reading">Reading</option>
                    <option value="writing">Writing</option>
                    <option value="grammar">Grammar</option>
                    <option value="vocabulary">Vocabulary</option>
                    <option value="pronunciation">Pronunciation</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Prazo</label>
                  <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold block mb-1">Pontuação</label>
                    <input type="number" min={1} max={1000} value={form.maxScore} onChange={(e) => setForm({ ...form, maxScore: Number(e.target.value) })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1">Tentativas</label>
                    <input type="number" min={1} max={20} value={form.maxAttempts} onChange={(e) => setForm({ ...form, maxAttempts: Number(e.target.value) })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Instruções</label>
                <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>

              {/* Objective Questions Builder */}
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Questões Objetivas (Correção Automática)</span>
                  <button
                    type="button"
                    onClick={handleAddQuestion}
                    className="text-xs font-semibold text-violet-500 hover:underline"
                  >
                    + Adicionar Questão
                  </button>
                </div>

                {form.questions.map((q, qIdx) => (
                  <div key={q.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">Questão #{qIdx + 1}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setForm({ ...form, questions: form.questions.filter((x) => x.id !== q.id) })
                        }
                        className="text-rose-500 text-xs"
                      >
                        Remover
                      </button>
                    </div>
                    <input
                      type="text"
                      value={q.prompt}
                      onChange={(e) => {
                        const copy = [...form.questions];
                        copy[qIdx] = { ...q, prompt: e.target.value };
                        setForm({ ...form, questions: copy });
                      }}
                      placeholder="Enunciado da questão..."
                      className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(q.options || ['', '', '', '']).map((opt, oIdx) => (
                        <div key={oIdx} className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={`correct-${q.id}`}
                            checked={q.correctOptionIndex === oIdx}
                            onChange={() => {
                              const copy = [...form.questions];
                              copy[qIdx] = { ...q, correctOptionIndex: oIdx };
                              setForm({ ...form, questions: copy });
                            }}
                          />
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => {
                              const copy = [...form.questions];
                              const nextOpts = [...(q.options || ['', '', '', ''])];
                              nextOpts[oIdx] = e.target.value;
                              copy[qIdx] = { ...q, options: nextOpts };
                              setForm({ ...form, questions: copy });
                            }}
                            placeholder={`Alternativa ${String.fromCharCode(65 + oIdx)}`}
                            className="flex-1 px-2.5 py-1 text-xs rounded-lg bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar e Publicar</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
