import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  FileText,
  Highlighter,
  History,
  MessageSquarePlus,
  MousePointer,
  Pen,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createSubmission,
  saveTeacherCorrection,
  uploadFileToStorage,
} from '../../services/firestoreService';
import { AnnotationItem, PageComment, SubmissionRecord, SubmissionStatus } from '../../types/lms';
import { generateSafeId } from '../../utils/security';

type ToolMode = 'select' | 'highlight' | 'pen' | 'arrow' | 'circle' | 'comment';

const STATUS_LABELS: Record<SubmissionStatus, string> = {
  not_started: 'Não iniciado',
  submitted: 'Enviado pelo aluno',
  in_review: 'Em correção',
  corrected: 'Corrigido',
  returned_for_revision: 'Devolvido para revisão',
  resubmitted: 'Reenviado',
  completed: 'Concluído',
};

const COLORS = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#a855f7'];

export const CorrectionsModule: React.FC = () => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const { submissions, students, activities } = useData();
  const { notify } = useToast();

  const activeSubmissions = useMemo(() => submissions.filter((s) => !s.deleted), [submissions]);
  const [selectedId, setSelectedId] = useState<string>(activeSubmissions[0]?.id || '');
  const selectedSub = useMemo(
    () => activeSubmissions.find((s) => s.id === selectedId) || activeSubmissions[0] || null,
    [activeSubmissions, selectedId]
  );

  // Studio local editing state synced on selection
  const [tool, setTool] = useState<ToolMode>('highlight');
  const [color, setColor] = useState('#ef4444');
  const [currentPage, setCurrentPage] = useState(1);
  const [draftAnnotations, setDraftAnnotations] = useState<AnnotationItem[]>([]);
  const [draftPageComments, setDraftPageComments] = useState<PageComment[]>([]);
  const [draftScore, setDraftScore] = useState<number>(0);
  const [draftFeedback, setDraftFeedback] = useState<string>('');
  const [draftStatus, setDraftStatus] = useState<SubmissionStatus>('in_review');
  const [syncedSubId, setSyncedSubId] = useState<string>('');
  const [newPageComment, setNewPageComment] = useState('');
  const [commentDraftText, setCommentDraftText] = useState('');
  const [saving, setSaving] = useState(false);

  // Drawing pointer tracking (percent coordinates 0-100 so annotations scale across screen sizes!)
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [drawingAnn, setDrawingAnn] = useState<AnnotationItem | null>(null);

  // Sync draft state when selected submission changes
  if (selectedSub && selectedSub.id !== syncedSubId) {
    setSyncedSubId(selectedSub.id);
    setDraftAnnotations(selectedSub.annotations || []);
    setDraftPageComments(selectedSub.pageComments || []);
    setDraftScore(selectedSub.score ?? 0);
    setDraftFeedback(selectedSub.generalFeedback || '');
    setDraftStatus(selectedSub.status);
    setCurrentPage(1);
  }

  // Modal to register a new document submission manually (e.g. student sent via WhatsApp/PDF/image)
  const [newSubModal, setNewSubModal] = useState(false);
  const [newSubStudentId, setNewSubStudentId] = useState('');
  const [newSubTitle, setNewSubTitle] = useState('');
  const [newSubText, setNewSubText] = useState('');
  const [newSubFile, setNewSubFile] = useState<File | null>(null);

  const getRelCoords = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  };

  const handlePointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!selectedSub || tool === 'select') return;
    const { x, y } = getRelCoords(e);
    const author = profile?.displayName || 'Teacher';

    if (tool === 'comment') {
      const note = commentDraftText.trim() || 'Observação do professor';
      const item: AnnotationItem = {
        id: generateSafeId('ann'),
        tool: 'comment',
        page: currentPage,
        color,
        x,
        y,
        text: note,
        author,
        createdAt: new Date().toISOString(),
      };
      setDraftAnnotations((prev) => [...prev, item]);
      setCommentDraftText('');
      return;
    }

    const base: AnnotationItem = {
      id: generateSafeId('ann'),
      tool,
      page: currentPage,
      color,
      x,
      y,
      width: 0,
      height: 0,
      x2: x,
      y2: y,
      points: tool === 'pen' ? [{ x, y }] : undefined,
      text: commentDraftText.trim() || undefined,
      author,
      createdAt: new Date().toISOString(),
    };
    setDrawingAnn(base);
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!drawingAnn) return;
    const { x, y } = getRelCoords(e);
    if (drawingAnn.tool === 'pen') {
      setDrawingAnn((prev) =>
        prev ? { ...prev, points: [...(prev.points || []), { x, y }].slice(0, 80) } : null
      );
    } else if (drawingAnn.tool === 'arrow') {
      setDrawingAnn((prev) => (prev ? { ...prev, x2: x, y2: y } : null));
    } else {
      setDrawingAnn((prev) =>
        prev
          ? {
              ...prev,
              width: Number(Math.abs(x - prev.x).toFixed(2)),
              height: Number(Math.abs(y - prev.y).toFixed(2)),
              x2: Math.min(prev.x, x),
              y2: Math.min(prev.y, y),
            }
          : null
      );
    }
  };

  const handlePointerUp = () => {
    if (!drawingAnn) return;
    const finalized: AnnotationItem =
      drawingAnn.tool === 'highlight' || drawingAnn.tool === 'circle'
        ? {
            ...drawingAnn,
            x: drawingAnn.x2 ?? drawingAnn.x,
            y: drawingAnn.y2 ?? drawingAnn.y,
            width: Math.max(4, drawingAnn.width || 10),
            height: Math.max(3, drawingAnn.height || 5),
          }
        : drawingAnn;
    setDraftAnnotations((prev) => [...prev, finalized]);
    setDrawingAnn(null);
    setCommentDraftText('');
  };

  const handleAddPageComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPageComment.trim()) return;
    setDraftPageComments((prev) => [
      ...prev,
      {
        id: generateSafeId('pc'),
        page: currentPage,
        text: newPageComment.trim(),
        author: profile?.displayName || 'Teacher',
        createdAt: new Date().toISOString(),
      },
    ]);
    setNewPageComment('');
  };

  const handlePersistCorrection = async (overrideStatus?: SubmissionStatus) => {
    if (!selectedSub) return;
    setSaving(true);
    const finalStatus = overrideStatus || draftStatus;
    try {
      await saveTeacherCorrection(
        selectedSub,
        {
          status: finalStatus,
          score: draftScore,
          generalFeedback: draftFeedback,
          annotations: draftAnnotations,
          pageComments: draftPageComments,
          actorName: profile?.displayName || 'Teacher',
        },
        isSuperAdmin ? 'admin' : 'teacher'
      );
      setDraftStatus(finalStatus);
      notify(
        'success',
        'Correção salva com histórico',
        `Arquivo original preservado · Status: ${STATUS_LABELS[finalStatus]}.`
      );
    } catch {
      notify('error', 'Erro ao salvar correção');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateManualSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !newSubStudentId || !newSubTitle.trim()) return;
    const st = students.find((s) => s.id === newSubStudentId);
    if (!st) return;

    let fileUrl = '';
    let fileName = 'Redacao_Aluno.txt';
    let fileType = 'TEXT';

    if (newSubFile) {
      const uploaded = await uploadFileToStorage(newSubFile, `submissions/${firebaseUser.uid}`);
      fileUrl = uploaded.storageUrl || uploaded.inlinePreview;
      fileName = newSubFile.name;
      fileType = (newSubFile.name.split('.').pop() || 'PDF').toUpperCase();
    }

    const newId = await createSubmission(
      {
        teacherId: firebaseUser.uid,
        activityId: activities[0]?.id || 'manual_doc',
        activityTitle: newSubTitle.trim(),
        studentId: st.id,
        studentName: st.fullName,
        studentEmail: st.studentEmail,
        classId: st.classIds?.[0] || '',
        originalFileName: fileName,
        originalFileType: fileType,
        originalFileUrl: fileUrl,
        originalText: newSubText.trim(),
        status: 'submitted',
        score: 0,
        maxScore: 100,
        generalFeedback: '',
        annotations: [],
        pageComments: [],
        answers: [],
        revisionHistory: [
          {
            version: 1,
            action: 'Documento original registrado',
            actor: st.fullName,
            status: 'submitted',
            timestamp: new Date().toISOString(),
          },
        ],
        attemptNumber: 1,
      },
      isSuperAdmin ? 'admin' : 'teacher'
    );
    setSelectedId(newId);
    setNewSubModal(false);
    setNewSubTitle('');
    setNewSubText('');
    setNewSubFile(null);
    notify('success', 'Documento pronto para correção');
  };

  const visibleAnnotations = [
    ...draftAnnotations.filter((a) => a.page === currentPage),
    ...(drawingAnn ? [drawingAnn] : []),
  ];

  const isImageDoc =
    selectedSub?.originalFileUrl &&
    ['JPG', 'JPEG', 'PNG'].includes((selectedSub.originalFileType || '').toUpperCase());
  const isPdfDoc =
    selectedSub?.originalFileUrl &&
    (selectedSub.originalFileType || '').toUpperCase() === 'PDF';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Estúdio de Correções e Anotações</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Destaque erros, desenhe, insira setas, círculos e comentários por página preservando o arquivo original.
          </p>
        </div>
        <button
          onClick={() => setNewSubModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" /> Importar Documento p/ Correção
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Queue Sidebar */}
        <div className="xl:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 space-y-2.5 max-h-[780px] overflow-y-auto">
          <h2 className="font-display text-sm font-bold mb-2">Fila de Correções ({activeSubmissions.length})</h2>
          {activeSubmissions.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Nenhuma entrega registrada. Importe um documento ou aguarde envios dos alunos.
            </p>
          ) : (
            activeSubmissions.map((sub) => (
              <button
                key={sub.id}
                onClick={() => setSelectedId(sub.id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${
                  selectedSub?.id === sub.id
                    ? 'border-violet-500 bg-violet-500/10'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-[#19203E]'
                }`}
              >
                <p className="text-xs font-bold truncate">{sub.activityTitle}</p>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">{sub.studentName}</p>
                <div className="flex items-center justify-between mt-2 text-[11px]">
                  <span className="font-semibold text-violet-500">{STATUS_LABELS[sub.status]}</span>
                  <span className="font-bold tabular-nums">{sub.score ?? '—'}/{sub.maxScore}</span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Main Annotation Workspace */}
        {selectedSub ? (
          <div className="xl:col-span-9 space-y-4">
            {/* Toolbar */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'select', label: 'Selecionar', icon: MousePointer },
                  { id: 'highlight', label: 'Destacar', icon: Highlighter },
                  { id: 'pen', label: 'Desenhar', icon: Pen },
                  { id: 'arrow', label: 'Seta', icon: ArrowRight },
                  { id: 'circle', label: 'Circular erro', icon: Circle },
                  { id: 'comment', label: 'Comentário', icon: MessageSquarePlus },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setTool(t.id as ToolMode)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        tool === t.id
                          ? 'bg-violet-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C2344]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setColor(c)}
                    className={`w-5 h-5 rounded-full border-2 ${color === c ? 'border-white scale-110' : 'border-transparent'}`}
                    style={{ backgroundColor: c }}
                    aria-label={`Cor ${c}`}
                  />
                ))}
                <button
                  onClick={() => setDraftAnnotations((prev) => prev.slice(0, -1))}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500"
                  title="Desfazer última anotação"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Optional label before placing annotation */}
            {tool !== 'select' && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 shrink-0">Nota da marcação (opcional):</span>
                <input
                  type="text"
                  value={commentDraftText}
                  onChange={(e) => setCommentDraftText(e.target.value)}
                  placeholder="Digite o texto da dica ou correção antes de clicar/arrastar no documento..."
                  className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    Pág -
                  </button>
                  <span className="px-2 font-bold tabular-nums">Pág {currentPage}</span>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(20, p + 1))}
                    className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    Pág +
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Interactive Document + SVG Overlay Canvas */}
              <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1326] p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                    <FileText className="w-4 h-4 text-violet-500" />
                    Original imutável: {selectedSub.originalFileName || 'Texto enviado'}
                  </span>
                  <span>Tentativa #{selectedSub.attemptNumber} · {visibleAnnotations.length} marcações na pág. {currentPage}</span>
                </div>

                <div
                  ref={surfaceRef}
                  onMouseDown={handlePointerDown}
                  onMouseMove={handlePointerMove}
                  onMouseUp={handlePointerUp}
                  className={`relative min-h-[420px] rounded-xl bg-white text-slate-900 border border-slate-200 shadow-inner overflow-hidden select-none ${
                    tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
                  }`}
                >
                  {/* Base Document Content (Immutable Original) */}
                  {isImageDoc ? (
                    <img
                      src={selectedSub.originalFileUrl}
                      alt={selectedSub.activityTitle}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  ) : isPdfDoc ? (
                    <iframe
                      src={selectedSub.originalFileUrl}
                      title={selectedSub.activityTitle}
                      className="w-full h-[460px] pointer-events-none"
                    />
                  ) : (
                    <div className="p-8 font-serif text-[15px] leading-8 whitespace-pre-wrap text-slate-800">
                      {selectedSub.originalText || 'Sem conteúdo textual anexado.'}
                    </div>
                  )}

                  {/* Layered Vector Annotations SVG */}
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    <defs>
                      <marker id="arrowhead" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                        <polygon points="0 0, 6 3, 0 6" fill="#ef4444" />
                      </marker>
                    </defs>
                    {visibleAnnotations.map((ann) => {
                      if (ann.tool === 'highlight') {
                        return (
                          <rect
                            key={ann.id}
                            x={ann.x}
                            y={ann.y}
                            width={ann.width || 12}
                            height={ann.height || 4}
                            fill={ann.color}
                            fillOpacity={0.32}
                            rx={0.6}
                          />
                        );
                      }
                      if (ann.tool === 'circle') {
                        return (
                          <ellipse
                            key={ann.id}
                            cx={ann.x + (ann.width || 10) / 2}
                            cy={ann.y + (ann.height || 5) / 2}
                            rx={(ann.width || 10) / 2}
                            ry={(ann.height || 5) / 2}
                            fill="none"
                            stroke={ann.color}
                            strokeWidth={0.7}
                          />
                        );
                      }
                      if (ann.tool === 'arrow') {
                        return (
                          <line
                            key={ann.id}
                            x1={ann.x}
                            y1={ann.y}
                            x2={ann.x2 ?? ann.x + 8}
                            y2={ann.y2 ?? ann.y}
                            stroke={ann.color}
                            strokeWidth={0.7}
                            markerEnd="url(#arrowhead)"
                          />
                        );
                      }
                      if (ann.tool === 'pen' && ann.points && ann.points.length > 1) {
                        const d = ann.points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
                        return (
                          <path
                            key={ann.id}
                            d={d}
                            fill="none"
                            stroke={ann.color}
                            strokeWidth={0.6}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        );
                      }
                      return null;
                    })}
                  </svg>

                  {/* Comment Pin Markers */}
                  {visibleAnnotations
                    .filter((a) => a.tool === 'comment' || a.text)
                    .map((ann, idx) => (
                      <div
                        key={`pin-${ann.id}`}
                        style={{ left: `${ann.x}%`, top: `${ann.y}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 group z-10"
                      >
                        <div
                          className="w-5 h-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center shadow"
                          style={{ backgroundColor: ann.color }}
                        >
                          {idx + 1}
                        </div>
                        {ann.text && (
                          <div className="hidden group-hover:block absolute left-6 top-0 w-48 p-2 rounded-lg bg-slate-900 text-white text-[11px] shadow-xl z-20">
                            {ann.text}
                          </div>
                        )}
                      </div>
                    ))}
                </div>

                {/* Annotation Chips List (removable) */}
                {draftAnnotations.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    <p className="text-xs font-bold text-slate-500">Marcações registradas ({draftAnnotations.length})</p>
                    <div className="flex flex-wrap gap-2">
                      {draftAnnotations.map((ann, i) => (
                        <div
                          key={ann.id}
                          className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#19203E] text-xs"
                        >
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ann.color }} />
                          <span>
                            #{i + 1} {ann.tool} (p.{ann.page}){ann.text ? `: ${ann.text}` : ''}
                          </span>
                          <button
                            onClick={() => setDraftAnnotations((prev) => prev.filter((a) => a.id !== ann.id))}
                            className="text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Grading, Page Comments & Workflow Panel */}
              <div className="lg:col-span-4 space-y-4">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 space-y-3.5">
                  <h3 className="font-display text-sm font-bold">Avaliação e Devolutiva</h3>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold block mb-1">Nota (máx. {selectedSub.maxScore})</label>
                      <input
                        type="number"
                        min={0}
                        max={selectedSub.maxScore}
                        value={draftScore}
                        onChange={(e) => setDraftScore(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-bold tabular-nums rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold block mb-1">Status</label>
                      <select
                        value={draftStatus}
                        onChange={(e) => setDraftStatus(e.target.value as SubmissionStatus)}
                        className="w-full px-2.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                      >
                        {(Object.keys(STATUS_LABELS) as SubmissionStatus[]).map((st) => (
                          <option key={st} value={st}>{STATUS_LABELS[st]}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold block mb-1">Feedback geral ao aluno</label>
                    <textarea
                      rows={3}
                      value={draftFeedback}
                      onChange={(e) => setDraftFeedback(e.target.value)}
                      placeholder="Pontos fortes, melhorias e orientações..."
                      className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <button
                      onClick={() => handlePersistCorrection('corrected')}
                      disabled={saving}
                      className="w-full py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" /> Salvar Versão Corrigida & Devolver
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => handlePersistCorrection('completed')}
                        disabled={saving}
                        className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Aprovar
                      </button>
                      <button
                        onClick={() => handlePersistCorrection('returned_for_revision')}
                        disabled={saving}
                        className="py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <Send className="w-3.5 h-3.5" /> Pedir Revisão
                      </button>
                    </div>
                  </div>
                </div>

                {/* Page Comments */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 space-y-3">
                  <h3 className="font-display text-sm font-bold">Comentários da Página {currentPage}</h3>
                  <div className="space-y-2 max-h-36 overflow-y-auto">
                    {draftPageComments
                      .filter((pc) => pc.page === currentPage)
                      .map((pc) => (
                        <div key={pc.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#19203E] text-xs flex justify-between gap-2">
                          <div>
                            <p className="font-semibold">{pc.author}</p>
                            <p className="text-slate-600 dark:text-slate-300 mt-0.5">{pc.text}</p>
                          </div>
                          <button
                            onClick={() => setDraftPageComments((prev) => prev.filter((x) => x.id !== pc.id))}
                            className="text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                  </div>
                  <form onSubmit={handleAddPageComment} className="flex gap-1.5">
                    <input
                      type="text"
                      value={newPageComment}
                      onChange={(e) => setNewPageComment(e.target.value)}
                      placeholder="Observação nesta página..."
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                      Add
                    </button>
                  </form>
                </div>

                {/* Revision History */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4">
                  <h3 className="font-display text-sm font-bold flex items-center gap-1.5 mb-2">
                    <History className="w-4 h-4 text-violet-500" /> Histórico de Versões
                  </h3>
                  <div className="space-y-1.5 text-[11px] text-slate-500 dark:text-slate-400 max-h-32 overflow-y-auto">
                    {(selectedSub.revisionHistory || []).map((rev, i) => (
                      <p key={i}>
                        <strong>v{rev.version}</strong> · {rev.action} ({rev.actor})
                        {rev.score !== undefined ? ` — ${rev.score} pts` : ''}
                      </p>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="xl:col-span-9 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-12 text-center text-sm text-slate-500">
            Selecione ou importe um documento para abrir o Estúdio de Correção e Anotações.
          </div>
        )}
      </div>

      {/* Import Document Modal */}
      {newSubModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
            <h2 className="font-display text-lg font-bold">Registrar Documento para Correção</h2>
            <form onSubmit={handleCreateManualSubmission} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Aluno *</label>
                <select
                  required
                  value={newSubStudentId}
                  onChange={(e) => setNewSubStudentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                >
                  <option value="">Selecione o aluno...</option>
                  {students.filter((s) => !s.deleted).map((s) => (
                    <option key={s.id} value={s.id}>{s.fullName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Título da redação / atividade *</label>
                <input
                  required
                  type="text"
                  value={newSubTitle}
                  onChange={(e) => setNewSubTitle(e.target.value)}
                  placeholder="Ex: Essay – Travel Experience (B1)"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Arquivo PDF ou Imagem (opcional)</label>
                <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-400 cursor-pointer text-xs">
                  <Upload className="w-4 h-4 text-violet-500" />
                  <span>{newSubFile ? newSubFile.name : 'Anexar PDF, JPG ou PNG'}</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(e) => setNewSubFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Ou cole o texto original do aluno</label>
                <textarea
                  rows={5}
                  value={newSubText}
                  onChange={(e) => setNewSubText(e.target.value)}
                  placeholder="Cole a redação do aluno aqui..."
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setNewSubModal(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">
                  Cancelar
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                  Abrir no Estúdio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
