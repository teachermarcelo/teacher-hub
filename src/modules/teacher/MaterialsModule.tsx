import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  File,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  FolderUp,
  History,
  Link2,
  Lock,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  StickyNote,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createMaterial,
  createMaterialFolder,
  createResourceLink,
  dispatchMaterialAssignment,
  reassignFolderAccess,
  resendMaterialTracking,
  shareFolderWithRecipients,
  updateMaterial,
  updateMaterialFolder,
  updateResourceLink,
  updateTeacherTrackingNotes,
  uploadFileToStorage,
} from '../../services/firestoreService';
import {
  MaterialFolderRecord,
  MaterialRecord,
  MaterialTrackingRecord,
  MaterialTrackingStatus,
  ResourceLink,
} from '../../types/lms';
import {
  buildWhatsAppUrl,
  formatDateBR,
  formatIsoShortBR,
  normalizeEmail,
  sanitizeHtmlForSandbox,
  sanitizeUrl,
} from '../../utils/security';
import { runAccessAudit } from '../../utils/accessAudit';
import { AccessLogisticsPanel } from './AccessLogisticsPanel';

interface Props {
  initialMode?: 'library' | 'send';
}

const ACCEPTED_EXT = '.pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.jpg,.jpeg,.png,.mp3,.mp4,.zip';
const FILE_TYPES = ['PDF', 'HTML', 'DOCX', 'DOC', 'PPTX', 'PPT', 'XLSX', 'XLS', 'JPG', 'PNG', 'MP3', 'MP4', 'ZIP'];
const FOLDER_COLORS = ['#7c3aed', '#2563eb', '#059669', '#d97706', '#e11d48', '#0891b2'];

const HTML_TEMPLATES: { label: string; title: string; html: string }[] = [
  {
    label: 'Guia de Aula',
    title: 'Guia de Estudo — Present Perfect',
    html: `<div style="max-width:760px;margin:0 auto;">
  <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:#ede9fe;color:#6d28d9;font-size:12px;font-weight:700;">GRAMÁTICA · B1</span>
  <h1 style="margin:12px 0 8px;">Present Perfect — Guia Prático</h1>
  <p style="color:#475569;">Use o <strong>Present Perfect</strong> (have/has + particípio) para conectar experiências passadas ao presente.</p>
  <div class="card">
    <h3>Estrutura</h3>
    <ul>
      <li><strong>Afirmativa:</strong> I have visited London twice.</li>
      <li><strong>Negativa:</strong> She hasn't finished her homework yet.</li>
      <li><strong>Interrogativa:</strong> Have you ever tried Thai food?</li>
    </ul>
  </div>
  <div class="box">
    <h3>Exercício Rápido</h3>
    <ol>
      <li>Complete: They ______ (live) here since 2021.</li>
      <li>Crie 2 frases sobre experiências marcantes da sua vida.</li>
    </ol>
  </div>
</div>`,
  },
  {
    label: 'Tabela Vocabulário',
    title: 'Vocabulário — Viagens e Aeroporto',
    html: `<div style="max-width:760px;margin:0 auto;">
  <h1>Vocabulário Essencial: Travel &amp; Airport</h1>
  <p>Leia os termos em voz alta e pratique a tradução em contexto:</p>
  <table>
    <thead>
      <tr><th>Expressão</th><th>Tradução</th><th>Exemplo</th></tr>
    </thead>
    <tbody>
      <tr><td><strong>Boarding pass</strong></td><td>Cartão de embarque</td><td>Keep your boarding pass ready at the gate.</td></tr>
      <tr><td><strong>Carry-on luggage</strong></td><td>Bagagem de mão</td><td>My carry-on luggage fits overhead.</td></tr>
      <tr><td><strong>Layover / Connection</strong></td><td>Conexão / Escala</td><td>We have a two-hour layover in Madrid.</td></tr>
    </tbody>
  </table>
</div>`,
  },
  {
    label: 'Checklist Tarefa',
    title: 'Checklist Semanal de Estudos',
    html: `<div style="max-width:760px;margin:0 auto;">
  <h1>Checklist de Estudo da Semana</h1>
  <div class="card">
    <h3>Etapas obrigatórias</h3>
    <p>☐ 1. Assistir ao vídeo principal e anotar 5 palavras novas.</p>
    <p>☐ 2. Fazer a leitura em voz alta do diálogo (2 vezes).</p>
    <p>☐ 3. Enviar um áudio curto respondendo às perguntas da aula.</p>
  </div>
  <p style="font-size:13px;color:#64748b;">Ao concluir todas as etapas, clique em <strong>Marcar como Realizado</strong> no seu painel!</p>
</div>`,
  },
];

export const MaterialsModule: React.FC<Props> = ({ initialMode = 'library' }) => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const {
    materials,
    materialAssignments,
    materialTrackings,
    classes,
    students,
    folders: dbFolders,
    links,
  } = useData();
  const { notify, confirmAction } = useToast();
  const role = isSuperAdmin ? 'admin' : 'teacher';
  const todayIso = new Date().toISOString().slice(0, 10);

  const [mode, setMode] = useState<'library' | 'html_creator' | 'multi_links' | 'send' | 'tracking' | 'audit'>(initialMode);
  // Folder Permissions Manager Modal state
  const [permFolderName, setPermFolderName] = useState<string | null>(null);
  const [permClassIds, setPermClassIds] = useState<string[]>([]);
  const [permStudentEmails, setPermStudentEmails] = useState<string[]>([]);
  const [savingFolderPerm, setSavingFolderPerm] = useState(false);
  const [search, setSearch] = useState('');
  const [filterFolder, setFilterFolder] = useState('all');
  const [filterKind, setFilterKind] = useState<'all' | 'files' | 'html' | 'links'>('all');
  const [filterType, setFilterType] = useState('all');
  const [showArchived, setShowArchived] = useState(false);

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadFolder, setUploadFolder] = useState('Geral');
  const [uploadCategory, setUploadCategory] = useState('Apostila');
  const [uploadAccess, setUploadAccess] = useState<'private' | 'class' | 'public'>('class');
  const [uploadClassId, setUploadClassId] = useState('');

  // Folder Modal
  const [folderModal, setFolderModal] = useState(false);
  const [editingFolder, setEditingFolder] = useState<MaterialFolderRecord | null>(null);
  const [folderForm, setFolderForm] = useState({ name: '', description: '', color: '#7c3aed' });

  // HTML Material Creator state
  const [editingHtmlId, setEditingHtmlId] = useState<string | null>(null);
  const [htmlForm, setHtmlForm] = useState({
    title: '',
    folder: 'Geral',
    category: 'Material HTML',
    description: '',
    classId: '',
    sentDate: todayIso,
    htmlContent: HTML_TEMPLATES[0].html,
  });
  const [savingHtml, setSavingHtml] = useState(false);

  // Multi-links batch builder state
  const [batchFolder, setBatchFolder] = useState('Geral');
  const [batchClassId, setBatchClassId] = useState('');
  const [batchStudentEmails, setBatchStudentEmails] = useState<string[]>([]);
  const [bulkPasteText, setBulkPasteText] = useState('');
  const [linkRows, setLinkRows] = useState<{ title: string; url: string; category: string; description: string }[]>([
    { title: '', url: '', category: 'Vídeo', description: '' },
    { title: '', url: '', category: 'Atividade', description: '' },
  ]);
  const [savingLinks, setSavingLinks] = useState(false);

  // Edit Material Modal
  const [editing, setEditing] = useState<MaterialRecord | null>(null);
  const [previewItem, setPreviewItem] = useState<MaterialRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editFolder, setEditFolder] = useState('');
  const [editCategory, setEditCategory] = useState('Apostila');
  const [editClassIds, setEditClassIds] = useState<string[]>([]);
  const [editStudentEmails, setEditStudentEmails] = useState<string[]>([]);

  // Edit Link Modal
  const [editingLink, setEditingLink] = useState<ResourceLink | null>(null);
  const [editLinkForm, setEditLinkForm] = useState({
    title: '',
    url: '',
    folder: 'Geral',
    category: 'Geral',
    description: '',
    assignedClassIds: [] as string[],
    studentEmails: [] as string[],
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Send / Share Folder or Material state
  const [sendScope, setSendScope] = useState<'folder' | 'material'>('folder');
  const [sendFolderName, setSendFolderName] = useState('Geral');
  const [sendMatId, setSendMatId] = useState('');
  const [targetType, setTargetType] = useState<'class' | 'student' | 'students' | 'all_students'>('class');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [sendDate, setSendDate] = useState(todayIso);
  const [dueDate, setDueDate] = useState('');
  const [sendTeacherNotes, setSendTeacherNotes] = useState('');
  const [sending, setSending] = useState(false);

  // Teacher Progress Tracking state
  const [trkSearch, setTrkSearch] = useState('');
  const [trkStudentEmail, setTrkStudentEmail] = useState('all');
  const [trkFolder, setTrkFolder] = useState('all');
  const [trkStatus, setTrkStatus] = useState<'all' | MaterialTrackingStatus>('all');
  const [noteModalTracking, setNoteModalTracking] = useState<MaterialTrackingRecord | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteStatusDraft, setNoteStatusDraft] = useState<MaterialTrackingStatus>('pending');
  const [resendModalTracking, setResendModalTracking] = useState<MaterialTrackingRecord | null>(null);
  const [resendDueDate, setResendDueDate] = useState('');
  const [resendResetStatus, setResendResetStatus] = useState(true);
  const [resendNote, setResendNote] = useState('');
  const [savingTrackingAction, setSavingTrackingAction] = useState(false);

  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted && c.status === 'active'), [classes]);
  const activeStudents = useMemo(
    () => students.filter((s) => !s.deleted).sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR')),
    [students]
  );
  const activeDbFolders = useMemo(() => dbFolders.filter((f) => !f.deleted), [dbFolders]);
  const activeMaterialsAll = useMemo(() => materials.filter((m) => !m.deleted), [materials]);
  const activeLinksAll = useMemo(() => links.filter((l) => !l.deleted), [links]);

  const allFolderNames = useMemo(() => {
    const set = new Set<string>(['Geral']);
    activeDbFolders.forEach((f) => f.name && set.add(f.name));
    activeMaterialsAll.forEach((m) => m.folder && set.add(m.folder));
    activeLinksAll.forEach((l) => (l.folder || l.collectionName) && set.add(l.folder || l.collectionName));
    return Array.from(set);
  }, [activeDbFolders, activeMaterialsAll, activeLinksAll]);

  const folderCards = useMemo(() => {
    return allFolderNames.map((name) => {
      const dbRec = activeDbFolders.find((f) => f.name.toLowerCase() === name.toLowerCase()) || null;
      const fMats = activeMaterialsAll.filter((m) => m.status === 'active' && m.folder === name);
      const fLinks = activeLinksAll.filter(
        (l) => l.status === 'active' && (l.folder || l.collectionName || 'Geral') === name
      );
      const effectiveEmails = new Set<string>([
        ...(dbRec?.sharedStudentEmails || []).map(normalizeEmail),
        ...fMats.flatMap((m) => (m.studentEmails || []).map(normalizeEmail)),
        ...fLinks.flatMap((l) => (l.studentEmails || []).map(normalizeEmail)),
      ].filter(Boolean));
      return {
        name,
        dbRec,
        color: dbRec?.color || '#7c3aed',
        description: dbRec?.description || '',
        total: fMats.length + fLinks.length,
        fileCount: fMats.length,
        linkCount: fLinks.length,
        sharedCount: effectiveEmails.size,
        sentDate: dbRec?.sentDate || '',
        dueDate: dbRec?.dueDate || '',
      };
    });
  }, [allFolderNames, activeDbFolders, activeMaterialsAll, activeLinksAll]);

  const auditIssues = useMemo(
    () =>
      runAccessAudit({
        students: activeStudents,
        classes,
        folders: activeDbFolders,
        materials: activeMaterialsAll,
        links: activeLinksAll,
      }),
    [activeStudents, classes, activeDbFolders, activeMaterialsAll, activeLinksAll]
  );

  const openFolderPermissionsModal = (folderName: string) => {
    const dbRec = activeDbFolders.find((f) => f.name.toLowerCase() === folderName.toLowerCase()) || null;
    const fMats = activeMaterialsAll.filter((m) => m.status === 'active' && (m.folder || 'Geral') === folderName);
    const fLinks = activeLinksAll.filter(
      (l) => l.status === 'active' && (l.folder || l.collectionName || 'Geral') === folderName
    );
    const currentEmails = Array.from(
      new Set(
        [
          ...(dbRec?.sharedStudentEmails || []).map(normalizeEmail),
          ...fMats.flatMap((m) => (m.studentEmails || []).map(normalizeEmail)),
          ...fLinks.flatMap((l) => (l.studentEmails || []).map(normalizeEmail)),
        ].filter(Boolean)
      )
    );
    const currentClassIds = Array.from(
      new Set([
        ...(dbRec?.sharedClassIds || []),
        ...fMats.flatMap((m) => m.assignedClassIds || []),
        ...fLinks.flatMap((l) => l.assignedClassIds || (l.classId ? [l.classId] : [])),
      ])
    );
    setPermFolderName(folderName);
    setPermClassIds(currentClassIds);
    setPermStudentEmails(currentEmails);
  };

  const handleSaveFolderPermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !permFolderName) return;
    setSavingFolderPerm(true);
    try {
      const dbRec = activeDbFolders.find((f) => f.name.toLowerCase() === permFolderName.toLowerCase()) || null;
      const fMats = activeMaterialsAll.filter((m) => m.status === 'active' && (m.folder || 'Geral') === permFolderName);
      const fLinks = activeLinksAll.filter(
        (l) => l.status === 'active' && (l.folder || l.collectionName || 'Geral') === permFolderName
      );
      const classEmails = activeClasses
        .filter((c) => permClassIds.includes(c.id))
        .flatMap((c) => [
          ...(c.studentEmails || []).map(normalizeEmail),
          ...activeStudents
            .filter((s) => (c.studentIds || []).includes(s.id))
            .map((s) => normalizeEmail(s.studentEmail || s.email)),
        ]);
      const finalEmails = Array.from(new Set([...permStudentEmails.map(normalizeEmail), ...classEmails].filter(Boolean)));
      const finalStudentIds = activeStudents
        .filter((s) => finalEmails.includes(normalizeEmail(s.studentEmail || s.email)))
        .map((s) => s.id);
      const primaryCls = activeClasses.find((c) => c.id === permClassIds[0]);
      const targetLabel =
        permClassIds.length > 0
          ? permClassIds.length === 1 && primaryCls
            ? `Turma ${primaryCls.name}`
            : `${permClassIds.length} turmas`
          : finalEmails.length > 0
            ? `${finalEmails.length} aluno(s) autorizado(s)`
            : 'Privado (Só Professor)';

      await reassignFolderAccess(
        firebaseUser.uid,
        {
          folderName: permFolderName,
          folderDoc: dbRec,
          folderMaterials: fMats,
          folderLinks: fLinks,
          classIds: permClassIds,
          studentIds: finalStudentIds,
          studentEmails: finalEmails,
          targetLabel,
        },
        role
      );
      notify(
        'success',
        `Permissões da pasta "${permFolderName}" salvas`,
        finalEmails.length === 0
          ? 'Pasta e todos os seus itens agora são Privados (Só Professor).'
          : `Sincronizado para ${finalEmails.length} aluno(s) autorizado(s).`
      );
      setPermFolderName(null);
    } catch {
      notify('error', 'Erro ao atualizar permissões da pasta');
    } finally {
      setSavingFolderPerm(false);
    }
  };

  const filteredMaterials = useMemo(() => {
    if (filterKind === 'links') return [];
    const q = search.trim().toLowerCase();
    return activeMaterialsAll
      .filter((m) => (showArchived ? m.status === 'archived' : m.status === 'active'))
      .filter((m) => (filterKind === 'html' ? m.fileType.toUpperCase() === 'HTML' : true))
      .filter((m) => (filterFolder === 'all' ? true : m.folder === filterFolder))
      .filter((m) => (filterType === 'all' ? true : m.fileType.toUpperCase() === filterType))
      .filter(
        (m) =>
          !q ||
          m.title.toLowerCase().includes(q) ||
          m.fileName.toLowerCase().includes(q) ||
          (m.description || '').toLowerCase().includes(q)
      );
  }, [activeMaterialsAll, filterKind, search, filterFolder, filterType, showArchived]);

  const filteredLinks = useMemo(() => {
    if (filterKind === 'files' || filterKind === 'html' || filterType !== 'all') return [];
    const q = search.trim().toLowerCase();
    return activeLinksAll
      .filter((l) => (showArchived ? l.status === 'archived' : l.status === 'active'))
      .filter((l) => (filterFolder === 'all' ? true : (l.folder || l.collectionName || 'Geral') === filterFolder))
      .filter(
        (l) =>
          !q ||
          l.title.toLowerCase().includes(q) ||
          l.url.toLowerCase().includes(q) ||
          (l.description || '').toLowerCase().includes(q) ||
          (l.category || '').toLowerCase().includes(q)
      );
  }, [activeLinksAll, filterKind, filterType, search, filterFolder, showArchived]);

  // Tracking KPIs & filtered list
  const trackingStats = useMemo(() => {
    const pending = materialTrackings.filter((t) => t.status === 'pending').length;
    const inProgress = materialTrackings.filter((t) => t.status === 'in_progress').length;
    const completed = materialTrackings.filter((t) => t.status === 'completed').length;
    return { pending, inProgress, completed, total: materialTrackings.length };
  }, [materialTrackings]);

  const filteredTrackings = useMemo(() => {
    const q = trkSearch.trim().toLowerCase();
    return materialTrackings
      .filter((t) => (trkStudentEmail === 'all' ? true : normalizeEmail(t.studentEmail) === normalizeEmail(trkStudentEmail)))
      .filter((t) => (trkFolder === 'all' ? true : (t.folderName || 'Geral') === trkFolder))
      .filter((t) => (trkStatus === 'all' ? true : t.status === trkStatus))
      .filter(
        (t) =>
          !q ||
          t.targetTitle.toLowerCase().includes(q) ||
          (t.studentName || '').toLowerCase().includes(q) ||
          t.studentEmail.toLowerCase().includes(q) ||
          (t.folderName || '').toLowerCase().includes(q) ||
          (t.teacherNotes || '').toLowerCase().includes(q)
      )
      .sort((a, b) => (b.sentDate || '').localeCompare(a.sentDate || ''));
  }, [materialTrackings, trkSearch, trkStudentEmail, trkFolder, trkStatus]);

  // ==================== FOLDER CRUD ====================
  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !folderForm.name.trim()) return;
    const trimmed = folderForm.name.trim();
    try {
      if (editingFolder) {
        const oldName = editingFolder.name;
        await updateMaterialFolder(
          editingFolder.id,
          {
            name: trimmed,
            description: folderForm.description,
            color: folderForm.color,
          },
          role
        );

        if (oldName !== trimmed) {
          for (const m of activeMaterialsAll.filter((x) => x.folder === oldName)) {
            await updateMaterial(m.id, { folder: trimmed }, role);
          }
          for (const l of activeLinksAll.filter((x) => (x.folder || x.collectionName) === oldName)) {
            await updateResourceLink(l.id, { folder: trimmed, collectionName: trimmed }, role);
          }
          if (filterFolder === oldName) setFilterFolder(trimmed);
        }
        notify('success', 'Pasta atualizada', `Todos os itens foram sincronizados para "${trimmed}".`);
      } else {
        await createMaterialFolder(
          firebaseUser.uid,
          {
            name: trimmed,
            description: folderForm.description,
            color: folderForm.color,
          },
          role
        );
        setUploadFolder(trimmed);
        setBatchFolder(trimmed);
        setHtmlForm((prev) => ({ ...prev, folder: trimmed }));
        setSendFolderName(trimmed);
        notify('success', 'Pasta criada', trimmed);
      }
      setFolderModal(false);
      setEditingFolder(null);
    } catch {
      notify('error', 'Erro ao salvar pasta');
    }
  };

  const handleDeleteFolder = async (dbRec: MaterialFolderRecord) => {
    const ok = await confirmAction({
      title: `Remover pasta "${dbRec.name}"?`,
      message: 'A pasta irá para a Lixeira e os arquivos/links dentro dela serão movidos para "Geral".',
      confirmLabel: 'Remover Pasta',
      danger: true,
    });
    if (!ok) return;
    for (const m of activeMaterialsAll.filter((x) => x.folder === dbRec.name)) {
      await updateMaterial(m.id, { folder: 'Geral' }, role);
    }
    for (const l of activeLinksAll.filter((x) => (x.folder || x.collectionName) === dbRec.name)) {
      await updateResourceLink(l.id, { folder: 'Geral', collectionName: 'Geral' }, role);
    }
    await updateMaterialFolder(dbRec.id, { deleted: true }, role);
    if (filterFolder === dbRec.name) setFilterFolder('all');
    notify('success', 'Pasta movida para a Lixeira');
  };

  // ==================== HTML MATERIAL CREATOR ====================
  const handleSaveHtmlMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !htmlForm.title.trim() || !htmlForm.htmlContent.trim()) {
      notify('error', 'Preencha o título e o conteúdo HTML.');
      return;
    }
    const targetCls = activeClasses.find((c) => c.id === htmlForm.classId);
    const safeSlug =
      htmlForm.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 48) || 'material_html';
    const sanitized = sanitizeHtmlForSandbox(htmlForm.htmlContent);

    setSavingHtml(true);
    try {
      if (editingHtmlId) {
        const existing = activeMaterialsAll.find((m) => m.id === editingHtmlId);
        const mergedEmails = targetCls
          ? Array.from(new Set([...(existing?.studentEmails || []), ...(targetCls.studentEmails || [])]))
          : existing?.studentEmails || [];
        const mergedClasses = targetCls
          ? Array.from(new Set([...(existing?.assignedClassIds || []), targetCls.id]))
          : existing?.assignedClassIds || [];
        await updateMaterial(
          editingHtmlId,
          {
            title: htmlForm.title.trim(),
            description: htmlForm.description.trim() || 'Material interativo em HTML.',
            fileName: `${safeSlug}.html`,
            fileType: 'HTML',
            fileSizeKb: Math.max(1, Math.round(new Blob([sanitized]).size / 1024)),
            folder: htmlForm.folder.trim() || 'Geral',
            category: htmlForm.category.trim() || 'Material HTML',
            htmlContent: sanitized,
            sentDate: htmlForm.sentDate || todayIso,
            version: (existing?.version || 1) + 1,
            assignedClassIds: mergedClasses,
            studentEmails: mergedEmails,
          },
          role
        );
        notify('success', 'Material HTML atualizado com sucesso');
      } else {
        await createMaterial(
          firebaseUser.uid,
          {
            title: htmlForm.title.trim(),
            description: htmlForm.description.trim() || 'Material pedagógico criado em HTML.',
            fileName: `${safeSlug}.html`,
            fileType: 'HTML',
            fileSizeKb: Math.max(1, Math.round(new Blob([sanitized]).size / 1024)),
            folder: htmlForm.folder.trim() || 'Geral',
            category: htmlForm.category.trim() || 'Material HTML',
            version: 1,
            storageUrl: '',
            inlinePreview: '',
            htmlContent: sanitized,
            sentDate: htmlForm.sentDate || todayIso,
            accessLevel: 'class',
            assignedClassIds: targetCls ? [targetCls.id] : [],
            assignedStudentIds: targetCls ? targetCls.studentIds || [] : [],
            studentEmails: targetCls ? targetCls.studentEmails || [] : [],
            status: 'active',
          },
          role
        );
        notify('success', 'Material HTML criado e salvo na pasta!', htmlForm.folder);
      }
      setEditingHtmlId(null);
      setFilterFolder(htmlForm.folder);
      setMode('library');
    } catch {
      notify('error', 'Erro ao salvar material HTML');
    } finally {
      setSavingHtml(false);
    }
  };

  // ==================== FILE UPLOAD ====================
  const handleMultiFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0 || !firebaseUser) return;
    setUploading(true);
    let uploadedCount = 0;
    const targetCls = activeClasses.find((c) => c.id === uploadClassId);
    const targetFolder = uploadFolder.trim() || 'Geral';

    try {
      for (const file of Array.from(files)) {
        const ext = (file.name.split('.').pop() || 'PDF').toUpperCase();
        const normalizedExt = ext === 'JPEG' ? 'JPG' : ext;
        if (!FILE_TYPES.includes(normalizedExt)) {
          notify('error', `Formato não suportado: ${file.name}`, 'Envie PDF, Office, JPG, PNG, MP3, MP4 ou ZIP.');
          continue;
        }
        const { storageUrl, inlinePreview } = await uploadFileToStorage(file, `materials/${firebaseUser.uid}`);
        const baseTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        await createMaterial(
          firebaseUser.uid,
          {
            title: baseTitle,
            description: `Arquivo ${normalizedExt} carregado na pasta ${targetFolder}.`,
            fileName: file.name,
            fileType: normalizedExt,
            fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
            folder: targetFolder,
            category: uploadCategory,
            version: 1,
            storageUrl,
            inlinePreview,
            sentDate: todayIso,
            accessLevel: uploadAccess,
            assignedClassIds: targetCls ? [targetCls.id] : [],
            assignedStudentIds: targetCls ? targetCls.studentIds || [] : [],
            studentEmails: targetCls ? targetCls.studentEmails || [] : [],
            status: 'active',
          },
          role
        );
        uploadedCount++;
      }
      if (uploadedCount > 0) {
        notify(
          'success',
          `${uploadedCount} arquivo(s) salvo(s)`,
          targetCls ? `Disponível na pasta "${targetFolder}" e na turma ${targetCls.name}.` : `Salvo na pasta "${targetFolder}".`
        );
      }
    } catch {
      notify('error', 'Falha ao enviar arquivo');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ==================== MULTIPLE LINKS INSERT ====================
  const handleParseBulkPaste = () => {
    const lines = bulkPasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const parsed: { title: string; url: string; category: string; description: string }[] = [];
    for (const line of lines) {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 2 && /^https?:\/\//i.test(parts[1])) {
        parsed.push({ title: parts[0], url: parts[1], category: 'Geral', description: '' });
      } else if (/^https?:\/\//i.test(line)) {
        try {
          const u = new URL(line);
          parsed.push({
            title: u.hostname.replace(/^www\./, ''),
            url: line,
            category: 'Geral',
            description: '',
          });
        } catch {
          // ignore malformed line
        }
      }
    }
    if (parsed.length === 0) {
      notify('error', 'Nenhuma URL válida detectada', 'Use uma URL por linha (começando com https://) ou "Título | https://...".');
      return;
    }
    setLinkRows((prev) => {
      const nonEmpty = prev.filter((r) => r.title.trim() || r.url.trim());
      return [...nonEmpty, ...parsed];
    });
    setBulkPasteText('');
    notify('success', `${parsed.length} link(s) adicionado(s) à lista`, 'Revise os títulos e clique em Salvar Todos.');
  };

  const handleSaveBatchLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const validRows = linkRows.filter((r) => r.title.trim() && r.url.trim());
    if (validRows.length === 0) {
      notify('error', 'Preencha pelo menos um link com título e URL');
      return;
    }

    const cls = activeClasses.find((c) => c.id === batchClassId);
    const clsEmails = cls
      ? Array.from(
          new Set([
            ...(cls.studentEmails || []).map(normalizeEmail),
            ...activeStudents
              .filter((s) => (cls.studentIds || []).includes(s.id))
              .map((s) => normalizeEmail(s.studentEmail || s.email)),
          ].filter(Boolean))
        )
      : [];
    const emails = Array.from(new Set([...clsEmails, ...batchStudentEmails.map(normalizeEmail)].filter(Boolean)));
    const targetFolder = batchFolder.trim() || 'Geral';
    const targetLabel = cls
      ? `Turma ${cls.name}`
      : emails.length > 0
        ? `${emails.length} aluno(s) autorizado(s)`
        : 'Privado (Só Professor)';

    setSavingLinks(true);
    let count = 0;
    try {
      for (const row of validRows) {
        const safe = sanitizeUrl(row.url);
        if (!safe) {
          notify('error', `URL inválida ignorada: ${row.url}`);
          continue;
        }
        await createResourceLink(
          firebaseUser.uid,
          {
            collectionName: targetFolder,
            folder: targetFolder,
            title: row.title.trim(),
            url: safe,
            description: row.description.trim(),
            category: row.category || 'Geral',
            icon: 'globe',
            classId: cls?.id || '',
            className: cls?.name || '',
            assignedClassIds: cls ? [cls.id] : [],
            targetLabel,
            studentEmails: emails,
            orderIndex: activeLinksAll.length + count,
            status: 'active',
          },
          role
        );
        count++;
      }
      if (count > 0) {
        notify(
          'success',
          `${count} link(s) salvo(s) na pasta "${targetFolder}"`,
          emails.length === 0
            ? 'Salvos como Privados (só aparecerão aos alunos quando você autorizar).'
            : `Autorizados para ${targetLabel}.`
        );
        setLinkRows([{ title: '', url: '', category: 'Vídeo', description: '' }]);
        setBatchStudentEmails([]);
        setFilterFolder(targetFolder);
        setMode('library');
      }
    } catch {
      notify('error', 'Erro ao salvar links');
    } finally {
      setSavingLinks(false);
    }
  };

  // ==================== FILE & LINK ACTIONS ====================
  const handleDuplicate = async (m: MaterialRecord) => {
    if (!firebaseUser) return;
    await createMaterial(
      firebaseUser.uid,
      {
        title: `${m.title} (Cópia)`,
        description: m.description,
        fileName: m.fileName,
        fileType: m.fileType,
        fileSizeKb: m.fileSizeKb,
        folder: m.folder,
        category: m.category,
        version: 1,
        storageUrl: m.storageUrl,
        inlinePreview: m.inlinePreview,
        htmlContent: m.htmlContent,
        sentDate: todayIso,
        accessLevel: m.accessLevel,
        assignedClassIds: [],
        assignedStudentIds: [],
        studentEmails: [],
        status: 'active',
      },
      role
    );
    notify('success', 'Material duplicado');
  };

  const handleDuplicateLink = async (lnk: ResourceLink) => {
    if (!firebaseUser) return;
    await createResourceLink(
      firebaseUser.uid,
      {
        collectionName: lnk.collectionName,
        folder: lnk.folder || lnk.collectionName || 'Geral',
        title: `${lnk.title} (Cópia)`,
        url: lnk.url,
        description: lnk.description,
        category: lnk.category,
        icon: lnk.icon,
        classId: '',
        className: '',
        assignedClassIds: [],
        targetLabel: 'Privado (Só Professor)',
        studentEmails: [],
        orderIndex: activeLinksAll.length + 1,
        status: 'active',
      },
      role
    );
    notify('success', 'Link duplicado como Privado');
  };

  const handleNewVersion = async (m: MaterialRecord) => {
    await updateMaterial(m.id, { version: (m.version || 1) + 1 }, role);
    notify('success', `Nova versão v${(m.version || 1) + 1} registrada`);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const classEmails = activeClasses
      .filter((c) => editClassIds.includes(c.id))
      .flatMap((c) => [
        ...(c.studentEmails || []).map(normalizeEmail),
        ...activeStudents
          .filter((s) => (c.studentIds || []).includes(s.id))
          .map((s) => normalizeEmail(s.studentEmail || s.email)),
      ]);
    const finalEmails = Array.from(new Set([...editStudentEmails.map(normalizeEmail), ...classEmails].filter(Boolean)));
    const assignedStudentIds = activeStudents
      .filter((s) => finalEmails.includes(normalizeEmail(s.studentEmail || s.email)))
      .map((s) => s.id);
    await updateMaterial(
      editing.id,
      {
        title: editTitle,
        description: editDesc,
        folder: editFolder.trim() || 'Geral',
        category: editCategory,
        assignedClassIds: editClassIds,
        assignedStudentIds,
        studentEmails: finalEmails,
        accessLevel: finalEmails.length === 0 ? 'private' : 'class',
      },
      role
    );
    setEditing(null);
    notify(
      'success',
      'Material e permissões atualizados',
      finalEmails.length === 0 ? 'Agora está Privado (somente professor).' : `Autorizado para ${finalEmails.length} aluno(s).`
    );
  };

  const handleSaveEditLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLink) return;
    const classEmails = activeClasses
      .filter((c) => editLinkForm.assignedClassIds.includes(c.id))
      .flatMap((c) => [
        ...(c.studentEmails || []).map(normalizeEmail),
        ...activeStudents
          .filter((s) => (c.studentIds || []).includes(s.id))
          .map((s) => normalizeEmail(s.studentEmail || s.email)),
      ]);
    const finalEmails = Array.from(
      new Set([...editLinkForm.studentEmails.map(normalizeEmail), ...classEmails].filter(Boolean))
    );
    const primaryCls = activeClasses.find((c) => c.id === editLinkForm.assignedClassIds[0]);
    const targetLabel =
      editLinkForm.assignedClassIds.length > 0
        ? editLinkForm.assignedClassIds.length === 1 && primaryCls
          ? `Turma ${primaryCls.name}`
          : `${editLinkForm.assignedClassIds.length} turmas`
        : finalEmails.length > 0
          ? `${finalEmails.length} aluno(s) autorizado(s)`
          : 'Privado (Só Professor)';

    try {
      await updateResourceLink(
        editingLink.id,
        {
          title: editLinkForm.title,
          url: editLinkForm.url,
          folder: editLinkForm.folder.trim() || 'Geral',
          collectionName: editLinkForm.folder.trim() || 'Geral',
          category: editLinkForm.category,
          description: editLinkForm.description,
          assignedClassIds: editLinkForm.assignedClassIds,
          classId: primaryCls?.id || '',
          className: primaryCls?.name || '',
          targetLabel,
          studentEmails: finalEmails,
        },
        role
      );
      setEditingLink(null);
      notify(
        'success',
        'Link e permissões atualizados',
        finalEmails.length === 0 ? 'Link privado (somente professor).' : `Autorizado para ${finalEmails.length} aluno(s).`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'URL inválida');
    }
  };

  const handleDownload = (m: MaterialRecord) => {
    if (m.htmlContent) {
      const blob = new Blob([sanitizeHtmlForSandbox(m.htmlContent)], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = m.fileName.endsWith('.html') ? m.fileName : `${m.title.replace(/\s+/g, '_')}.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      notify('info', 'Arquivo HTML baixado', m.fileName);
      return;
    }
    const src = m.storageUrl || m.inlinePreview;
    if (src) {
      const a = document.createElement('a');
      a.href = src;
      a.download = m.fileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else {
      const blob = new Blob(
        [`Teacher Hub Pro — Material\nTítulo: ${m.title}\nArquivo: ${m.fileName}\nVersão: v${m.version}\n\n${m.description || ''}`],
        { type: 'text/plain;charset=utf-8' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${m.title.replace(/\s+/g, '_')}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    }
    notify('info', 'Download iniciado', m.fileName);
  };

  // ==================== SHARE FOLDER OR SEND SINGLE MATERIAL ====================
  const handleSendOrShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;

    let recipients: Array<{ id?: string; fullName: string; email: string }> = [];
    let targetName = '';
    let classIdsToAppend: string[] = [];

    if (targetType === 'all_students') {
      recipients = activeStudents.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        email: s.studentEmail || s.email,
      }));
      targetName = `Todos os alunos (${recipients.length})`;
    } else if (targetType === 'class') {
      const cls = activeClasses.find((c) => c.id === selectedClassId);
      if (!cls) {
        notify('error', 'Selecione uma turma');
        return;
      }
      const clsStudents = activeStudents.filter(
        (s) =>
          (cls.studentIds || []).includes(s.id) ||
          (s.classIds || []).includes(cls.id) ||
          (cls.studentEmails || []).map(normalizeEmail).includes(normalizeEmail(s.studentEmail || s.email))
      );
      recipients =
        clsStudents.length > 0
          ? clsStudents.map((s) => ({ id: s.id, fullName: s.fullName, email: s.studentEmail || s.email }))
          : (cls.studentEmails || []).map((em) => ({ id: '', fullName: em.split('@')[0], email: em }));
      targetName = `Turma ${cls.name}`;
      classIdsToAppend = [cls.id];
    } else {
      const picked = activeStudents.filter((s) => selectedStudentIds.includes(s.id));
      if (picked.length === 0) {
        notify('error', 'Selecione ao menos um aluno');
        return;
      }
      recipients = picked.map((s) => ({ id: s.id, fullName: s.fullName, email: s.studentEmail || s.email }));
      targetName = picked.length === 1 ? picked[0].fullName : `${picked.length} alunos selecionados`;
    }

    if (recipients.length === 0) {
      notify('error', 'Nenhum destinatário com e-mail encontrado.');
      return;
    }

    setSending(true);
    try {
      if (sendScope === 'folder') {
        const fName = sendFolderName.trim() || 'Geral';
        let dbFolder = activeDbFolders.find((f) => f.name.toLowerCase() === fName.toLowerCase());
        if (!dbFolder) {
          const newId = await createMaterialFolder(
            firebaseUser.uid,
            {
              name: fName,
              description: `Pasta compartilhada com ${targetName}.`,
              color: '#7c3aed',
            },
            role
          );
          dbFolder = {
            id: newId,
            teacherId: firebaseUser.uid,
            name: fName,
            description: `Pasta compartilhada com ${targetName}.`,
            color: '#7c3aed',
            deleted: false,
          };
        }
        const folderMaterials = activeMaterialsAll.filter((m) => m.status === 'active' && m.folder === fName);
        const folderLinks = activeLinksAll.filter(
          (l) => l.status === 'active' && (l.folder || l.collectionName || 'Geral') === fName
        );

        await shareFolderWithRecipients(
          firebaseUser.uid,
          {
            senderName: profile?.displayName || 'Teacher',
            folder: dbFolder,
            folderMaterials,
            folderLinks,
            recipients,
            classIdsToAppend,
            className: targetType === 'class' ? targetName : '',
            sentDate: sendDate || todayIso,
            dueDate,
            teacherNotes: sendTeacherNotes,
            existingTrackings: materialTrackings,
          },
          role
        );
        notify(
          'success',
          `Pasta "${fName}" compartilhada com sucesso!`,
          `${folderMaterials.length} material(is) e ${folderLinks.length} link(s) liberados no painel de ${targetName} com rastreamento ativo.`
        );
        setSelectedStudentIds([]);
        setSendTeacherNotes('');
        setMode('tracking');
      } else {
        const mat = materials.find((m) => m.id === sendMatId);
        if (!mat) {
          notify('error', 'Selecione um material para enviar');
          setSending(false);
          return;
        }
        await dispatchMaterialAssignment(
          firebaseUser.uid,
          {
            senderName: profile?.displayName || 'Teacher',
            material: mat,
            targetType: targetType === 'all_students' ? 'students' : targetType,
            targetName,
            studentEmails: recipients.map((r) => r.email),
            recipients,
            classIdsToAppend,
            studentIdsToAppend: recipients.map((r) => r.id).filter(Boolean) as string[],
            sentDate: sendDate || todayIso,
            dueDate,
            teacherNotes: sendTeacherNotes,
            existingTrackings: materialTrackings,
          },
          role
        );
        notify('success', 'Material enviado com rastreamento ativo', `Entregue para ${targetName}.`);
        setSelectedStudentIds([]);
        setSendTeacherNotes('');
        setMode('tracking');
      }
    } catch {
      notify('error', 'Falha ao enviar / compartilhar');
    } finally {
      setSending(false);
    }
  };

  // ==================== TRACKING TEACHER ACTIONS ====================
  const handleSaveTrackingNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteModalTracking) return;
    setSavingTrackingAction(true);
    try {
      await updateTeacherTrackingNotes(noteModalTracking.id, noteDraft, noteStatusDraft, role);
      notify('success', 'Anotações e status salvos');
      setNoteModalTracking(null);
    } catch {
      notify('error', 'Erro ao salvar anotações');
    } finally {
      setSavingTrackingAction(false);
    }
  };

  const handleConfirmResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resendModalTracking) return;
    setSavingTrackingAction(true);
    try {
      await resendMaterialTracking(
        resendModalTracking,
        profile?.displayName || 'Professor',
        {
          dueDate: resendDueDate,
          resetToPending: resendResetStatus,
          note: resendNote,
        },
        role
      );
      notify('success', 'Reenviado com sucesso', 'O aluno foi notificado no portal.');
      setResendModalTracking(null);
    } catch {
      notify('error', 'Erro ao reenviar');
    } finally {
      setSavingTrackingAction(false);
    }
  };

  const getFileIcon = (type: string) => {
    const t = type.toUpperCase();
    if (t === 'HTML') return <Code2 className="w-5 h-5 text-fuchsia-500" />;
    if (['JPG', 'PNG'].includes(t)) return <FileImage className="w-5 h-5 text-sky-500" />;
    if (t === 'MP3') return <FileAudio className="w-5 h-5 text-amber-500" />;
    if (t === 'MP4') return <FileVideo className="w-5 h-5 text-rose-500" />;
    if (['XLSX', 'XLS'].includes(t)) return <FileSpreadsheet className="w-5 h-5 text-emerald-500" />;
    if (t === 'PDF') return <FileText className="w-5 h-5 text-violet-500" />;
    return <File className="w-5 h-5 text-blue-500" />;
  };

  const renderTrackingStatusBadge = (status: MaterialTrackingStatus) => {
    if (status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-500 text-xs font-bold">
          <CheckCircle2 className="w-3.5 h-3.5" /> Finalizado
        </span>
      );
    }
    if (status === 'in_progress') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-500 text-xs font-bold">
          <PlayCircle className="w-3.5 h-3.5" /> Iniciado / Abriu
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-500 text-xs font-bold">
        <Clock className="w-3.5 h-3.5" /> Pendente
      </span>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {mode === 'html_creator'
              ? editingHtmlId
                ? 'Editar Material HTML'
                : 'Criar Material HTML Interativo'
              : mode === 'multi_links'
                ? 'Inserir Links Múltiplos'
                : mode === 'send'
                  ? 'Compartilhar Pasta ou Enviar Material'
                  : mode === 'tracking'
                    ? 'Acompanhamento de Pastas & Materiais'
                    : mode === 'audit'
                      ? 'Auditoria & Logística de Acessos'
                      : 'Central de Materiais, HTML & Pastas'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Crie páginas HTML, adicione múltiplos links, compartilhe pastas inteiras com data de envio e audite quem vê cada conteúdo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#131830] border border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setMode('library')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold ${
              mode === 'library' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Biblioteca ({activeMaterialsAll.length + activeLinksAll.length})
          </button>
          <button
            onClick={() => {
              setEditingHtmlId(null);
              setMode('html_creator');
            }}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              mode === 'html_creator' ? 'bg-fuchsia-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" /> Criar HTML
          </button>
          <button
            onClick={() => setMode('multi_links')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              mode === 'multi_links' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" /> Links Múltiplos
          </button>
          <button
            onClick={() => setMode('send')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              mode === 'send' ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Share2 className="w-3.5 h-3.5" /> Compartilhar Pasta
          </button>
          <button
            onClick={() => setMode('tracking')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              mode === 'tracking' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> Acompanhamento ({trackingStats.total})
          </button>
          <button
            onClick={() => setMode('audit')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
              mode === 'audit'
                ? 'bg-rose-600 text-white'
                : auditIssues.length > 0
                  ? 'bg-rose-500/15 text-rose-500'
                  : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {auditIssues.length > 0 ? <ShieldAlert className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            Auditoria & Logística
            {auditIssues.length > 0 && (
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${mode === 'audit' ? 'bg-white/25 text-white' : 'bg-rose-600 text-white'}`}>
                {auditIssues.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Automatic Access Error Alert Banner visible in Library/Send/Tracking */}
      {mode !== 'audit' && auditIssues.length > 0 && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
            <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Detectamos {auditIssues.length} alerta(s) de acesso (ex: pasta com nome de outro aluno ou link público antigo).
              </p>
              <p className="opacity-90 mt-0.5">
                Abra a aba <strong>Auditoria & Logística</strong> para ver exatamente quem está recebendo o quê e deslinkar, transferir ou corrigir em 1 clique.
              </p>
            </div>
          </div>
          <button
            onClick={() => setMode('audit')}
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0"
          >
            Revisar e Corrigir Agora
          </button>
        </div>
      )}

      {/* ==================== LIBRARY MODE ==================== */}
      {mode === 'library' && (
        <>
          {/* Folders Management Bar with Direct Share Button */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Folder className="w-4 h-4 text-violet-500" /> Pastas da Central ({folderCards.length})
              </p>
              <button
                onClick={() => {
                  setEditingFolder(null);
                  setFolderForm({ name: '', description: '', color: '#7c3aed' });
                  setFolderModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
              >
                <FolderPlus className="w-3.5 h-3.5" /> Nova Pasta
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setFilterFolder('all')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  filterFolder === 'all'
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-slate-50 dark:bg-[#19203E] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                Todas ({activeMaterialsAll.length + activeLinksAll.length})
              </button>

              {folderCards.map((fc) => {
                const active = filterFolder === fc.name;
                return (
                  <div
                    key={fc.name}
                    className={`inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-slate-50 dark:bg-[#19203E] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <button
                      onClick={() => {
                        setFilterFolder(fc.name);
                        setUploadFolder(fc.name);
                        setBatchFolder(fc.name);
                        setHtmlForm((prev) => ({ ...prev, folder: fc.name }));
                      }}
                      className="inline-flex items-center gap-2"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: active ? '#ffffff' : fc.color }}
                      />
                      <span>{fc.name}</span>
                      <span className={`text-[10px] tabular-nums ${active ? 'text-violet-100' : 'text-slate-400'}`}>
                        ({fc.total})
                      </span>
                      {fc.sharedCount > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            active ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-500'
                          }`}
                        >
                          {fc.sharedCount} aluno(s)
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-0.5 ml-1 pl-1 border-l border-current/20">
                      <button
                        onClick={() => openFolderPermissionsModal(fc.name)}
                        className="p-1 rounded hover:bg-black/15"
                        title="Gerenciar / revogar alunos com acesso a esta pasta"
                      >
                        <ShieldCheck className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => {
                          setSendScope('folder');
                          setSendFolderName(fc.name);
                          setMode('send');
                        }}
                        className="p-1 rounded hover:bg-black/15"
                        title="Compartilhar somente esta pasta com alunos/turma"
                      >
                        <Share2 className="w-3 h-3" />
                      </button>
                      {fc.dbRec && (
                        <>
                          <button
                            onClick={() => {
                              setEditingFolder(fc.dbRec);
                              setFolderForm({
                                name: fc.dbRec!.name,
                                description: fc.dbRec!.description || '',
                                color: fc.dbRec!.color || '#7c3aed',
                              });
                              setFolderModal(true);
                            }}
                            className="p-1 rounded hover:bg-black/15"
                            title="Renomear / editar pasta"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleDeleteFolder(fc.dbRec!)}
                            className="p-1 rounded hover:bg-black/15"
                            title="Remover pasta"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Upload Dropzone Card */}
          <div className="rounded-2xl border border-dashed border-violet-500/40 bg-violet-500/5 dark:bg-[#141A36] p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-violet-600/20 text-violet-500 flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold">Upload múltiplo de arquivos pedagógicos</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Suporta PDF, DOCX, DOC, PPTX, PPT, XLSX, XLS, JPG, PNG, MP3, MP4 e ZIP — ou crie páginas em HTML acima.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={uploadFolder}
                onChange={(e) => setUploadFolder(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                {allFolderNames.map((f) => (
                  <option key={f} value={f}>Pasta: {f}</option>
                ))}
              </select>
              <select
                value={uploadClassId}
                onChange={(e) => setUploadClassId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                <option value="">Turma: Nenhuma (só biblioteca)</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>Atribuir à {c.name}</option>
                ))}
              </select>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                <option value="Apostila">Apostila</option>
                <option value="Slides">Slides</option>
                <option value="Áudio">Áudio</option>
                <option value="Vídeo">Vídeo</option>
                <option value="Exercício">Exercício</option>
                <option value="Planilha">Planilha</option>
              </select>
              <select
                value={uploadAccess}
                onChange={(e) => setUploadAccess(e.target.value as 'private' | 'class' | 'public')}
                className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                <option value="class">Acesso: Turma</option>
                <option value="private">Acesso: Privado</option>
                <option value="public">Acesso: Aberto</option>
              </select>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_EXT}
                onChange={(e) => handleMultiFileUpload(e.target.files)}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-xs font-semibold"
              >
                <FolderUp className="w-4 h-4" />
                {uploading ? 'Enviando...' : 'Selecionar Arquivos'}
              </button>
            </div>
          </div>

          {/* Search & Kind Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar arquivo, HTML ou link..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800">
                {[
                  { k: 'all', l: 'Todos' },
                  { k: 'files', l: 'Arquivos' },
                  { k: 'html', l: 'HTML' },
                  { k: 'links', l: 'Links' },
                ].map((opt) => (
                  <button
                    key={opt.k}
                    onClick={() => setFilterKind(opt.k as typeof filterKind)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-lg ${
                      filterKind === opt.k ? 'bg-violet-600 text-white' : 'text-slate-500'
                    }`}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>

              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
              >
                <option value="all">Todos formatos</option>
                {FILE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <button
              onClick={() => setShowArchived((v) => !v)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] text-xs font-semibold"
            >
              {showArchived ? 'Ver Ativos' : 'Ver Arquivados'}
            </button>
          </div>

          {/* Unified Grid: Files + HTML + Links */}
          {filteredMaterials.length === 0 && filteredLinks.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-12 text-center text-sm text-slate-500">
              Nenhum material encontrado nesta pasta. Faça upload, clique em "Criar HTML" ou em "Links Múltiplos".
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredMaterials.map((m) => {
                const isHtml = m.fileType.toUpperCase() === 'HTML';
                return (
                  <div
                    key={`file-${m.id}`}
                    className={`rounded-2xl border ${
                      isHtml ? 'border-fuchsia-500/30' : 'border-slate-200 dark:border-slate-800'
                    } bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isHtml ? 'bg-fuchsia-500/15' : 'bg-slate-100 dark:bg-[#1B2242]'
                          }`}>
                            {getFileIcon(m.fileType)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-bold truncate">{m.title}</h3>
                            <p className="text-xs text-slate-500 truncate">
                              {m.fileName} · {m.fileSizeKb} KB · v{m.version}
                            </p>
                          </div>
                        </div>
                        <span className={`text-[11px] font-bold shrink-0 ${isHtml ? 'text-fuchsia-500' : 'text-violet-500'}`}>
                          {m.fileType}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 line-clamp-2">
                        {m.description || 'Sem descrição.'}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-2 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1"><Folder className="w-3.5 h-3.5" /> {m.folder}</span>
                        <span>· {m.category}</span>
                        <span>· {(m.studentEmails || []).length} aluno(s)</span>
                      </p>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button onClick={() => setPreviewItem(m)} className="p-1.5 rounded-lg text-slate-400 hover:text-violet-500" title="Visualizar">
                          <Eye className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleDownload(m)} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500" title="Download">
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            setSendScope('material');
                            setSendMatId(m.id);
                            setMode('send');
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                          title="Enviar para aluno ou turma"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button onClick={() => handleNewVersion(m)} className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500" title="Nova versão">
                          <History className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleDuplicate(m)} className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500" title="Duplicar">
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => {
                            if (isHtml) {
                              setEditingHtmlId(m.id);
                              setHtmlForm({
                                title: m.title,
                                folder: m.folder || 'Geral',
                                category: m.category || 'Material HTML',
                                description: m.description || '',
                                classId: m.assignedClassIds?.[0] || '',
                                sentDate: m.sentDate || todayIso,
                                htmlContent: m.htmlContent || '',
                              });
                              setMode('html_creator');
                            } else {
                              setEditing(m);
                              setEditTitle(m.title);
                              setEditDesc(m.description || '');
                              setEditFolder(m.folder);
                              setEditCategory(m.category || 'Apostila');
                              setEditClassIds(m.assignedClassIds || []);
                              setEditStudentEmails((m.studentEmails || []).map(normalizeEmail).filter(Boolean));
                            }
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                          title="Editar & Permissões"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() =>
                            updateMaterial(m.id, { status: m.status === 'active' ? 'archived' : 'active' }, role)
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500"
                          title="Arquivar / Desarquivar"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                        <button
                          onClick={async () => {
                            const ok = await confirmAction({
                              title: 'Mover material para Lixeira?',
                              message: `"${m.title}" poderá ser restaurado na Lixeira.`,
                              confirmLabel: 'Mover',
                              danger: true,
                            });
                            if (ok) {
                              await updateMaterial(m.id, { deleted: true }, role);
                              notify('success', 'Material movido para a Lixeira');
                            }
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                          title="Remover"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredLinks.map((lnk) => (
                <div
                  key={`link-${lnk.id}`}
                  className="rounded-2xl border border-sky-500/25 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                          <Link2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold truncate">{lnk.title}</h3>
                          <p className="text-xs text-sky-500 truncate">{lnk.url}</p>
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-sky-500 shrink-0">LINK</span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 line-clamp-2">
                      {lnk.description || 'Link externo pedagógico.'}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-2 flex flex-wrap items-center gap-2">
                      <Folder className="w-3.5 h-3.5" /> {lnk.folder || lnk.collectionName || 'Geral'} · {lnk.category} ·{' '}
                      {(lnk.studentEmails || []).length === 0 ? (
                        <span className="font-bold text-slate-400">Privado (Só Professor)</span>
                      ) : (
                        <span className="font-bold text-emerald-500">
                          {lnk.targetLabel || 'Autorizado'} ({(lnk.studentEmails || []).length})
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <a
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500"
                        title="Abrir link"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(lnk.url).catch(() => {});
                          setCopiedId(lnk.id);
                          setTimeout(() => setCopiedId(null), 1500);
                          notify('info', 'URL copiada');
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500"
                        title="Copiar link"
                      >
                        {copiedId === lnk.id ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => handleDuplicateLink(lnk)} className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500" title="Duplicar link">
                        <Plus className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          setEditingLink(lnk);
                          setEditLinkForm({
                            title: lnk.title,
                            url: lnk.url,
                            folder: lnk.folder || lnk.collectionName || 'Geral',
                            category: lnk.category || 'Geral',
                            description: lnk.description || '',
                            assignedClassIds: lnk.assignedClassIds || (lnk.classId ? [lnk.classId] : []),
                            studentEmails: (lnk.studentEmails || []).map(normalizeEmail).filter(Boolean),
                          });
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                        title="Editar link & Permissões"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() =>
                          updateResourceLink(lnk.id, { status: lnk.status === 'active' ? 'archived' : 'active' }, role)
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500"
                        title="Arquivar / Desarquivar"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                      <button
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: 'Mover link para Lixeira?',
                            message: `"${lnk.title}" poderá ser restaurado na Lixeira.`,
                            confirmLabel: 'Mover',
                            danger: true,
                          });
                          if (ok) {
                            await updateResourceLink(lnk.id, { deleted: true }, role);
                            notify('success', 'Link movido para a Lixeira');
                          }
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                        title="Remover link"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ==================== HTML MATERIAL CREATOR MODE ==================== */}
      {mode === 'html_creator' && (
        <form
          onSubmit={handleSaveHtmlMaterial}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <Code2 className="w-5 h-5 text-fuchsia-500" />
                {editingHtmlId ? 'Editando Material HTML' : 'Criador de Material em HTML com Preview Seguro'}
              </h2>
              <p className="text-xs text-slate-500">
                Cole ou edite seu código HTML (tabelas, cartões, exercícios formatados). O preview abaixo exibe exatamente como o aluno verá.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">Modelos prontos:</span>
              {HTML_TEMPLATES.map((tpl) => (
                <button
                  type="button"
                  key={tpl.label}
                  onClick={() =>
                    setHtmlForm((prev) => ({
                      ...prev,
                      title: prev.title || tpl.title,
                      htmlContent: tpl.html,
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg bg-fuchsia-500/15 text-fuchsia-500 hover:bg-fuchsia-500/25 text-xs font-semibold"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="text-xs font-semibold block mb-1">Título do Material HTML *</label>
              <input
                required
                type="text"
                value={htmlForm.title}
                onChange={(e) => setHtmlForm({ ...htmlForm, title: e.target.value })}
                placeholder="Ex: Guia Interativo — Present Perfect (B1)"
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Salvar na Pasta</label>
              <select
                value={htmlForm.folder}
                onChange={(e) => setHtmlForm({ ...htmlForm, folder: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                {allFolderNames.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Atribuir à Turma (opcional)</label>
              <select
                value={htmlForm.classId}
                onChange={(e) => setHtmlForm({ ...htmlForm, classId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                <option value="">Somente pasta</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="text-xs font-semibold block mb-1">Descrição curta</label>
              <input
                type="text"
                value={htmlForm.description}
                onChange={(e) => setHtmlForm({ ...htmlForm, description: e.target.value })}
                placeholder="Instruções de leitura ou objetivo do material..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Data de publicação</label>
              <input
                type="date"
                value={htmlForm.sentDate}
                onChange={(e) => setHtmlForm({ ...htmlForm, sentDate: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold block">Código HTML *</label>
              <textarea
                required
                rows={15}
                value={htmlForm.htmlContent}
                onChange={(e) => setHtmlForm({ ...htmlForm, htmlContent: e.target.value })}
                placeholder="<h1>Título da Aula</h1><p>Conteúdo formatado...</p>"
                className="w-full p-3 text-xs font-mono rounded-xl bg-slate-950 text-emerald-300 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-fuchsia-500"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold block">Pré-visualização em Tempo Real (Isolada e Segura)</label>
              <iframe
                sandbox=""
                title="Preview HTML"
                srcDoc={sanitizeHtmlForSandbox(htmlForm.htmlContent)}
                className="w-full h-[356px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setEditingHtmlId(null);
                setMode('library');
              }}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingHtml}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              <Save className="w-4 h-4" />
              {savingHtml ? 'Salvando...' : editingHtmlId ? 'Atualizar Material HTML' : 'Salvar Material HTML'}
            </button>
          </div>
        </form>
      )}

      {/* ==================== MULTI-LINKS BATCH MODE ==================== */}
      {mode === 'multi_links' && (
        <form
          onSubmit={handleSaveBatchLinks}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-6 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold block mb-1">Salvar na Pasta</label>
              <select
                value={batchFolder}
                onChange={(e) => setBatchFolder(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                {allFolderNames.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Autorizar Turma (opcional)</label>
              <select
                value={batchClassId}
                onChange={(e) => setBatchClassId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                <option value="">Somente Professor (Privado — liberar depois)</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.studentIds?.length || 0} alunos)</option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold block">
              Ou autorizar aluno(s) específico(s) (opcional — se não marcar ninguém, fica privado só para você)
            </label>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700">
              {activeStudents.map((s) => {
                const em = normalizeEmail(s.studentEmail || s.email);
                const active = batchStudentEmails.includes(em);
                return (
                  <button
                    type="button"
                    key={s.id}
                    onClick={() =>
                      setBatchStudentEmails(
                        active ? batchStudentEmails.filter((e) => e !== em) : [...batchStudentEmails, em]
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-[#131830] border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {s.fullName}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700 space-y-2">
            <p className="text-xs font-bold">Importar várias URLs de uma vez (opcional)</p>
            <textarea
              rows={3}
              value={bulkPasteText}
              onChange={(e) => setBulkPasteText(e.target.value)}
              placeholder={'Cole uma URL por linha ou "Título | https://..."\nEx: Listening Unit 4 | https://youtube.com/watch?v=...\nhttps://kahoot.it/...'}
              className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
            />
            <button
              type="button"
              onClick={handleParseBulkPaste}
              className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold"
            >
              Adicionar URLs coladas abaixo
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">Lista de Links ({linkRows.length})</h2>
              <button
                type="button"
                onClick={() => setLinkRows([...linkRows, { title: '', url: '', category: 'Geral', description: '' }])}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-violet-600/15 text-violet-500 text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Adicionar linha
              </button>
            </div>

            {linkRows.map((row, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700/60 space-y-2"
              >
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>Link #{idx + 1}</span>
                  {linkRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLinkRows(linkRows.filter((_, i) => i !== idx))}
                      className="text-rose-500 hover:underline"
                    >
                      Remover
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Título do link *"
                    value={row.title}
                    onChange={(e) =>
                      setLinkRows(linkRows.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r)))
                    }
                    className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                  />
                  <input
                    type="url"
                    placeholder="https://... *"
                    value={row.url}
                    onChange={(e) =>
                      setLinkRows(linkRows.map((r, i) => (i === idx ? { ...r, url: e.target.value } : r)))
                    }
                    className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                  />
                  <select
                    value={row.category}
                    onChange={(e) =>
                      setLinkRows(linkRows.map((r, i) => (i === idx ? { ...r, category: e.target.value } : r)))
                    }
                    className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                  >
                    <option value="Vídeo">Vídeo</option>
                    <option value="Atividade">Atividade</option>
                    <option value="Drive">Google Drive</option>
                    <option value="Canva">Canva</option>
                    <option value="Áudio">Áudio / Podcast</option>
                    <option value="Geral">Geral</option>
                  </select>
                </div>
                <input
                  type="text"
                  placeholder="Descrição / instrução para os alunos (opcional)"
                  value={row.description}
                  onChange={(e) =>
                    setLinkRows(linkRows.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)))
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMode('library')}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Voltar à Biblioteca
            </button>
            <button
              type="submit"
              disabled={savingLinks}
              className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {savingLinks ? 'Salvando...' : 'Salvar Todos os Links'}
            </button>
          </div>
        </form>
      )}

      {/* ==================== SHARE FOLDER / SEND MATERIAL MODE ==================== */}
      {mode === 'send' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSendOrShare}
            className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold">Compartilhar com Alunos / Turma</h2>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#19203E]">
                <button
                  type="button"
                  onClick={() => setSendScope('folder')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                    sendScope === 'folder' ? 'bg-violet-600 text-white' : 'text-slate-500'
                  }`}
                >
                  Pasta Inteira
                </button>
                <button
                  type="button"
                  onClick={() => setSendScope('material')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                    sendScope === 'material' ? 'bg-violet-600 text-white' : 'text-slate-500'
                  }`}
                >
                  Arquivo Único
                </button>
              </div>
            </div>

            {sendScope === 'folder' ? (
              <div className="space-y-2">
                <label className="text-xs font-semibold block">Selecionar Pasta para Compartilhar *</label>
                <select
                  value={sendFolderName}
                  onChange={(e) => setSendFolderName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                >
                  {folderCards.map((fc) => (
                    <option key={fc.name} value={fc.name}>
                      📁 {fc.name} ({fc.fileCount} arquivo(s) · {fc.linkCount} link(s))
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  Ao compartilhar a pasta, o aluno entra no painel dele, vê somente as pastas compartilhadas com ele e todos os arquivos, HTML e links dentro dela — com status Pendente / Iniciado / Finalizado rastreados!
                </p>
              </div>
            ) : (
              <div>
                <label className="text-xs font-semibold block mb-1">Material *</label>
                <select
                  required
                  value={sendMatId}
                  onChange={(e) => setSendMatId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                >
                  <option value="">Selecione um material...</option>
                  {activeMaterialsAll.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title} ({m.fileType} v{m.version})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="text-xs font-semibold block mb-1">Destinatário</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { value: 'class', label: 'Turma inteira' },
                  { value: 'student', label: 'Um aluno' },
                  { value: 'students', label: 'Vários alunos' },
                  { value: 'all_students', label: 'Todos alunos' },
                ].map((opt) => (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => {
                      setTargetType(opt.value as typeof targetType);
                      setSelectedStudentIds([]);
                    }}
                    className={`py-2 px-2 text-xs font-semibold rounded-xl border ${
                      targetType === opt.value
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {targetType === 'class' && (
              <div>
                <label className="text-xs font-semibold block mb-1">Selecionar Turma *</label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                >
                  <option value="">Escolha a turma...</option>
                  {activeClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.studentIds?.length || 0} alunos)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(targetType === 'student' || targetType === 'students') && (
              <div>
                <label className="text-xs font-semibold block mb-1.5">Selecionar Aluno(s) *</label>
                <div className="max-h-44 overflow-y-auto space-y-1.5 p-2.5 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700">
                  {activeStudents.map((st) => {
                    const checked = selectedStudentIds.includes(st.id);
                    return (
                      <label key={st.id} className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1 px-1.5 rounded hover:bg-slate-200/40 dark:hover:bg-slate-800/40">
                        <span className="flex items-center gap-2">
                          <input
                            type={targetType === 'student' ? 'radio' : 'checkbox'}
                            name="targetStudent"
                            checked={checked}
                            onChange={() => {
                              if (targetType === 'student') setSelectedStudentIds([st.id]);
                              else
                                setSelectedStudentIds((prev) =>
                                  prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id]
                                );
                            }}
                          />
                          <span className="font-semibold">{st.fullName}</span>
                        </span>
                        <span className="text-[10px] text-slate-400">{st.cefrLevel}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {targetType === 'all_students' && (
              <p className="text-xs text-emerald-500 font-semibold">
                Será compartilhado com todos os {activeStudents.length} aluno(s) cadastrados.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Data de envio</label>
                <input
                  type="date"
                  value={sendDate}
                  onChange={(e) => setSendDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Prazo de conclusão (opcional)</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold block mb-1">Orientações / Anotação do Professor (opcional)</label>
              <textarea
                rows={2}
                value={sendTeacherNotes}
                onChange={(e) => setSendTeacherNotes(e.target.value)}
                placeholder="Ex: Estudar os itens 1 e 2 antes da próxima aula e marcar como finalizado."
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              />
            </div>

            <button
              type="submit"
              disabled={sending}
              className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Share2 className="w-4 h-4" />
              {sending
                ? 'Compartilhando e registrando...'
                : sendScope === 'folder'
                  ? 'Compartilhar Pasta Agora'
                  : 'Enviar Material Agora'}
            </button>
          </form>

          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Pastas Compartilhadas & Envios Recentes</h2>
              <button
                onClick={() => setMode('tracking')}
                className="text-xs font-semibold text-violet-500 hover:underline"
              >
                Ver rastreamento completo →
              </button>
            </div>

            <div className="space-y-2.5">
              {folderCards
                .filter((fc) => fc.sharedCount > 0)
                .map((fc) => (
                  <div
                    key={`shared-fld-${fc.name}`}
                    className="p-3.5 rounded-xl bg-violet-500/10 border border-violet-500/20 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold flex items-center gap-1.5">
                        <Folder className="w-4 h-4 text-violet-500" /> Pasta: {fc.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {fc.sharedCount} aluno(s) com acesso · {fc.total} item(ns) · Enviada em {formatDateBR(fc.sentDate)}
                        {fc.dueDate ? ` · Prazo: ${formatDateBR(fc.dueDate)}` : ''}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setTrkFolder(fc.name);
                        setMode('tracking');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-violet-600 text-white text-[11px] font-semibold"
                    >
                      Acompanhar
                    </button>
                  </div>
                ))}

              {materialAssignments.slice(0, 8).map((asg) => (
                <div
                  key={asg.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-bold">{asg.materialTitle}</p>
                    <p className="text-[11px] text-slate-500">
                      Para: <strong>{asg.targetName}</strong> · Prazo: {formatDateBR(asg.dueDate)}
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-500 capitalize">{asg.status}</span>
                </div>
              ))}

              {folderCards.every((fc) => fc.sharedCount === 0) && materialAssignments.length === 0 && (
                <p className="text-sm text-slate-500 py-8 text-center">Nenhum compartilhamento registrado ainda.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TEACHER PROGRESS TRACKING DASHBOARD ==================== */}
      {mode === 'tracking' && (
        <div className="space-y-4">
          {/* Color-coded KPI cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              onClick={() => setTrkStatus(trkStatus === 'pending' ? 'all' : 'pending')}
              className={`p-4 rounded-2xl border text-left transition-all ${
                trkStatus === 'pending'
                  ? 'border-amber-500 bg-amber-500/15'
                  : 'border-amber-500/25 bg-white dark:bg-[#131830]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-500 uppercase">Pendente (Não abriu)</span>
                <Clock className="w-5 h-5 text-amber-500" />
              </div>
              <p className="font-display text-2xl font-extrabold text-amber-500 mt-1 tabular-nums">
                {trackingStats.pending}
              </p>
            </button>

            <button
              onClick={() => setTrkStatus(trkStatus === 'in_progress' ? 'all' : 'in_progress')}
              className={`p-4 rounded-2xl border text-left transition-all ${
                trkStatus === 'in_progress'
                  ? 'border-sky-500 bg-sky-500/15'
                  : 'border-sky-500/25 bg-white dark:bg-[#131830]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-sky-500 uppercase">Iniciado / Abriu</span>
                <PlayCircle className="w-5 h-5 text-sky-500" />
              </div>
              <p className="font-display text-2xl font-extrabold text-sky-500 mt-1 tabular-nums">
                {trackingStats.inProgress}
              </p>
            </button>

            <button
              onClick={() => setTrkStatus(trkStatus === 'completed' ? 'all' : 'completed')}
              className={`p-4 rounded-2xl border text-left transition-all ${
                trkStatus === 'completed'
                  ? 'border-emerald-500 bg-emerald-500/15'
                  : 'border-emerald-500/25 bg-white dark:bg-[#131830]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-500 uppercase">Finalizado / Realizado</span>
                <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              </div>
              <p className="font-display text-2xl font-extrabold text-emerald-500 mt-1 tabular-nums">
                {trackingStats.completed}
              </p>
            </button>
          </div>

          {/* Tracking Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={trkSearch}
                onChange={(e) => setTrkSearch(e.target.value)}
                placeholder="Buscar aluno, pasta ou material..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
              />
            </div>

            <select
              value={trkStudentEmail}
              onChange={(e) => setTrkStudentEmail(e.target.value)}
              className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
            >
              <option value="all">Todos os alunos</option>
              {activeStudents.map((st) => (
                <option key={st.id} value={st.studentEmail || st.email}>
                  {st.fullName}
                </option>
              ))}
            </select>

            <select
              value={trkFolder}
              onChange={(e) => setTrkFolder(e.target.value)}
              className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
            >
              <option value="all">Todas as pastas</option>
              {allFolderNames.map((f) => (
                <option key={f} value={f}>Pasta: {f}</option>
              ))}
            </select>

            <select
              value={trkStatus}
              onChange={(e) => setTrkStatus(e.target.value as typeof trkStatus)}
              className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
            >
              <option value="all">Todos os status</option>
              <option value="pending">Pendente (Âmbar)</option>
              <option value="in_progress">Iniciado / Abriu (Azul)</option>
              <option value="completed">Finalizado (Verde)</option>
            </select>
          </div>

          {/* Tracking Table / Cards */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTrackings.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <p className="text-sm text-slate-500">
                  Nenhum envio rastreado encontrado. Compartilhe uma pasta ou material na aba "Compartilhar Pasta" para monitorar se o aluno abriu e finalizou.
                </p>
                <button
                  onClick={() => setMode('send')}
                  className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                >
                  Compartilhar Pasta agora
                </button>
              </div>
            ) : (
              filteredTrackings.map((t) => {
                const studentObj = activeStudents.find(
                  (s) => normalizeEmail(s.studentEmail || s.email) === normalizeEmail(t.studentEmail)
                );
                const waMsg = `Olá ${t.studentName || studentObj?.fullName || ''}! 👋\nLembrete sobre o material "${t.targetTitle}" (Pasta: ${t.folderName || 'Geral'})${t.dueDate ? ` com prazo até ${formatDateBR(t.dueDate)}` : ''}.\nAcesse seu portal no Teacher Hub Pro e marque como finalizado ao concluir! 📚`;

                return (
                  <div key={t.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {renderTrackingStatusBadge(t.status)}
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1B2242] text-[10px] font-bold uppercase text-slate-500">
                          {t.targetKind === 'folder' ? 'Pasta' : t.targetKind === 'link' ? 'Link' : 'Material'}
                        </span>
                        <p className="text-sm font-bold truncate">{t.targetTitle}</p>
                        {(t.resentCount || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-500 text-[10px] font-bold">
                            Reenviado {t.resentCount}x
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500">
                        Aluno: <strong className="text-slate-700 dark:text-slate-200">{t.studentName || t.studentEmail}</strong>
                        {t.folderName ? ` · Pasta: ${t.folderName}` : ''}
                        {t.className ? ` · ${t.className}` : ''}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        <span>Enviado em: <strong>{formatDateBR(t.sentDate)}</strong></span>
                        {t.dueDate && <span>Prazo: <strong>{formatDateBR(t.dueDate)}</strong></span>}
                        <span className={t.openedAt ? 'text-sky-500 font-semibold' : ''}>
                          Abriu: {t.openedAt ? formatIsoShortBR(t.openedAt) : 'Ainda não abriu'}
                        </span>
                        <span className={t.completedAt ? 'text-emerald-500 font-semibold' : ''}>
                          Finalizou: {t.completedAt ? formatIsoShortBR(t.completedAt) : '—'}
                        </span>
                      </div>

                      {t.teacherNotes && (
                        <div className="mt-1.5 p-2 rounded-lg bg-violet-500/10 border border-violet-500/20 text-xs text-slate-700 dark:text-slate-200">
                          <strong className="text-violet-500">Nota do Professor:</strong> {t.teacherNotes}
                        </div>
                      )}
                      {t.studentNote && (
                        <div className="mt-1 p-2 rounded-lg bg-sky-500/10 border border-sky-500/20 text-xs text-slate-700 dark:text-slate-200">
                          <strong className="text-sky-500">Comentário do Aluno:</strong> {t.studentNote}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => {
                          setNoteModalTracking(t);
                          setNoteDraft(t.teacherNotes || '');
                          setNoteStatusDraft(t.status);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600/15 text-violet-500 hover:bg-violet-600/25 text-xs font-semibold"
                      >
                        <StickyNote className="w-3.5 h-3.5" /> Anotações / Status
                      </button>

                      <button
                        onClick={() => {
                          setResendModalTracking(t);
                          setResendDueDate(t.dueDate || '');
                          setResendResetStatus(true);
                          setResendNote(t.teacherNotes || '');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-500 hover:bg-amber-500/25 text-xs font-semibold"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Reenviar
                      </button>

                      <a
                        href={buildWhatsAppUrl(studentObj?.whatsapp || studentObj?.phone, waMsg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 text-xs font-semibold"
                      >
                        <Share2 className="w-3.5 h-3.5" /> WhatsApp
                      </a>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ==================== ACCESS AUDIT & LOGISTICS MODE ==================== */}
      {mode === 'audit' && (
        <AccessLogisticsPanel
          onEditMaterial={(m) => {
            setEditing(m);
            setEditTitle(m.title);
            setEditDesc(m.description || '');
            setEditFolder(m.folder || 'Geral');
            setEditCategory(m.category || 'Apostila');
            setEditClassIds(m.assignedClassIds || []);
            setEditStudentEmails((m.studentEmails || []).map(normalizeEmail).filter(Boolean));
          }}
          onEditLink={(lnk) => {
            setEditingLink(lnk);
            setEditLinkForm({
              title: lnk.title,
              url: lnk.url,
              folder: lnk.folder || lnk.collectionName || 'Geral',
              category: lnk.category || 'Geral',
              description: lnk.description || '',
              assignedClassIds: lnk.assignedClassIds || (lnk.classId ? [lnk.classId] : []),
              studentEmails: (lnk.studentEmails || []).map(normalizeEmail).filter(Boolean),
            });
          }}
          onManageFolderPermissions={(folderName) => openFolderPermissionsModal(folderName)}
        />
      )}

      {/* ==================== MODALS ==================== */}
      {/* Folder Permissions Manager Modal */}
      {permFolderName && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 my-8">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-violet-500" /> Acessos da Pasta: {permFolderName}
              </h3>
              <button onClick={() => setPermFolderName(null)}><X className="w-5 h-5" /></button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Defina exatamente quais turmas ou alunos podem ver esta pasta <strong>e todos os arquivos e links dentro dela</strong>. Quem for desmarcado perde o acesso na hora.
            </p>
            <form onSubmit={handleSaveFolderPermissions} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold">Turmas autorizadas</label>
                  <button
                    type="button"
                    onClick={() => {
                      setPermClassIds([]);
                      setPermStudentEmails([]);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-500 hover:underline"
                  >
                    <Lock className="w-3 h-3" /> Revogar Todos (Pasta Privada)
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeClasses.map((c) => {
                    const checked = permClassIds.includes(c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() =>
                          setPermClassIds(checked ? permClassIds.filter((id) => id !== c.id) : [...permClassIds, c.id])
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          checked ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {c.name} ({c.studentIds?.length || 0})
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1.5">
                  Alunos autorizados individualmente ({permStudentEmails.length})
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-2.5 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700">
                  {activeStudents.map((s) => {
                    const em = normalizeEmail(s.studentEmail || s.email);
                    const checked = permStudentEmails.includes(em);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() =>
                          setPermStudentEmails(
                            checked ? permStudentEmails.filter((e) => e !== em) : [...permStudentEmails, em]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          checked ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {s.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPermFolderName(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingFolderPerm}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-xs font-semibold"
                >
                  {savingFolderPerm ? 'Sincronizando...' : 'Aplicar Permissões na Pasta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Teacher Notes & Status Modal */}
      {noteModalTracking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">Anotações do Professor</h3>
              <button onClick={() => setNoteModalTracking(null)}><X className="w-5 h-5" /></button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              {noteModalTracking.targetTitle} · <strong>{noteModalTracking.studentName || noteModalTracking.studentEmail}</strong>
            </p>
            <form onSubmit={handleSaveTrackingNotes} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Status de acompanhamento</label>
                <select
                  value={noteStatusDraft}
                  onChange={(e) => setNoteStatusDraft(e.target.value as MaterialTrackingStatus)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                >
                  <option value="pending">Pendente (Âmbar)</option>
                  <option value="in_progress">Iniciado / Abriu (Azul)</option>
                  <option value="completed">Finalizado / Realizado (Verde)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Nota / Feedback / Anotação</label>
                <textarea
                  rows={4}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Escreva observações pedagógicas, nota ou orientações para este aluno..."
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setNoteModalTracking(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={savingTrackingAction} className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                  {savingTrackingAction ? 'Salvando...' : 'Salvar Anotação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resend Tracking Modal */}
      {resendModalTracking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-amber-500" /> Reenviar ao Aluno
              </h3>
              <button onClick={() => setResendModalTracking(null)}><X className="w-5 h-5" /></button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Item: <strong>{resendModalTracking.targetTitle}</strong><br />
              Destinatário: <strong>{resendModalTracking.studentName || resendModalTracking.studentEmail}</strong>
            </p>
            <form onSubmit={handleConfirmResend} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Novo prazo (opcional)</label>
                <input
                  type="date"
                  value={resendDueDate}
                  onChange={(e) => setResendDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Observação do reenvio</label>
                <textarea
                  rows={3}
                  value={resendNote}
                  onChange={(e) => setResendNote(e.target.value)}
                  placeholder="Ex: Reenviado para revisão antes da avaliação..."
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={resendResetStatus}
                  onChange={(e) => setResendResetStatus(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Voltar status para "Pendente" para o aluno refazer / confirmar leitura</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setResendModalTracking(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={savingTrackingAction} className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold">
                  {savingTrackingAction ? 'Reenviando...' : 'Confirmar Reenvio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Folder Create/Edit Modal */}
      {folderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">{editingFolder ? 'Editar Pasta' : 'Nova Pasta'}</h3>
              <button onClick={() => setFolderModal(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveFolder} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Nome da pasta *</label>
                <input
                  required
                  type="text"
                  value={folderForm.name}
                  onChange={(e) => setFolderForm({ ...folderForm, name: e.target.value })}
                  placeholder="Ex: Gramática B1, Listening, Preparatório IELTS..."
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Descrição (opcional)</label>
                <input
                  type="text"
                  value={folderForm.description}
                  onChange={(e) => setFolderForm({ ...folderForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">Cor da etiqueta</label>
                <div className="flex items-center gap-2">
                  {FOLDER_COLORS.map((c) => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => setFolderForm({ ...folderForm, color: c })}
                      className={`w-7 h-7 rounded-full border-2 ${folderForm.color === c ? 'border-white ring-2 ring-violet-500' : 'border-transparent'}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFolderModal(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar Pasta</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Material Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">Editar Material</h3>
              <button onClick={() => setEditing(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Título</label>
                <input required type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">Pasta</label>
                  <select value={editFolder} onChange={(e) => setEditFolder(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    {allFolderNames.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Categoria</label>
                  <input type="text" value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Descrição</label>
                <textarea rows={2} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold">Turmas autorizadas</label>
                  <button
                    type="button"
                    onClick={() => {
                      setEditClassIds([]);
                      setEditStudentEmails([]);
                    }}
                    className="text-[11px] font-semibold text-amber-500 hover:underline"
                  >
                    Tornar Privado (revogar todos)
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeClasses.map((c) => {
                    const active = editClassIds.includes(c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() =>
                          setEditClassIds(active ? editClassIds.filter((id) => id !== c.id) : [...editClassIds, c.id])
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          active ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">
                  Alunos autorizados individualmente ({editStudentEmails.length})
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700">
                  {activeStudents.map((s) => {
                    const em = normalizeEmail(s.studentEmail || s.email);
                    const active = editStudentEmails.includes(em);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() =>
                          setEditStudentEmails(
                            active ? editStudentEmails.filter((e) => e !== em) : [...editStudentEmails, em]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          active ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {s.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Link Modal */}
      {editingLink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">Editar Link & Permissões</h3>
              <button onClick={() => setEditingLink(null)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveEditLink} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Título *</label>
                <input required type="text" value={editLinkForm.title} onChange={(e) => setEditLinkForm({ ...editLinkForm, title: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">URL *</label>
                <input required type="url" value={editLinkForm.url} onChange={(e) => setEditLinkForm({ ...editLinkForm, url: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">Pasta</label>
                  <select value={editLinkForm.folder} onChange={(e) => setEditLinkForm({ ...editLinkForm, folder: e.target.value })} className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    {allFolderNames.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Categoria</label>
                  <input type="text" value={editLinkForm.category} onChange={(e) => setEditLinkForm({ ...editLinkForm, category: e.target.value })} className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Descrição</label>
                <textarea rows={2} value={editLinkForm.description} onChange={(e) => setEditLinkForm({ ...editLinkForm, description: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold">Turmas autorizadas</label>
                  <button
                    type="button"
                    onClick={() => setEditLinkForm({ ...editLinkForm, assignedClassIds: [], studentEmails: [] })}
                    className="text-[11px] font-semibold text-amber-500 hover:underline"
                  >
                    Tornar Privado (revogar todos)
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeClasses.map((c) => {
                    const active = editLinkForm.assignedClassIds.includes(c.id);
                    return (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() =>
                          setEditLinkForm({
                            ...editLinkForm,
                            assignedClassIds: active
                              ? editLinkForm.assignedClassIds.filter((id) => id !== c.id)
                              : [...editLinkForm.assignedClassIds, c.id],
                          })
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          active ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">
                  Alunos autorizados individualmente ({editLinkForm.studentEmails.length})
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700">
                  {activeStudents.map((s) => {
                    const em = normalizeEmail(s.studentEmail || s.email);
                    const active = editLinkForm.studentEmails.includes(em);
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() =>
                          setEditLinkForm({
                            ...editLinkForm,
                            studentEmails: active
                              ? editLinkForm.studentEmails.filter((e) => e !== em)
                              : [...editLinkForm.studentEmails, em],
                          })
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                          active ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {s.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingLink(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar Link</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Modal (with Strict Sandboxed HTML Preview) */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">{previewItem.title}</h3>
                <p className="text-xs text-slate-500">
                  {previewItem.fileName} · v{previewItem.version} · {previewItem.fileType}
                </p>
              </div>
              <button onClick={() => setPreviewItem(null)}><X className="w-5 h-5" /></button>
            </div>
            {previewItem.fileType.toUpperCase() === 'HTML' && previewItem.htmlContent ? (
              <iframe
                sandbox=""
                title={previewItem.title}
                srcDoc={sanitizeHtmlForSandbox(previewItem.htmlContent)}
                className="w-full h-[65vh] rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
              />
            ) : (previewItem.storageUrl || previewItem.inlinePreview) && ['JPG', 'PNG'].includes(previewItem.fileType) ? (
              <img
                src={previewItem.storageUrl || previewItem.inlinePreview}
                alt={previewItem.title}
                referrerPolicy="no-referrer"
                className="max-h-96 mx-auto rounded-xl object-contain"
              />
            ) : (previewItem.storageUrl || previewItem.inlinePreview) && previewItem.fileType === 'PDF' ? (
              <iframe
                src={previewItem.storageUrl || previewItem.inlinePreview}
                title={previewItem.title}
                className="w-full h-96 rounded-xl border border-slate-200 dark:border-slate-700"
              />
            ) : (previewItem.storageUrl || previewItem.inlinePreview) && previewItem.fileType === 'MP3' ? (
              <audio controls src={previewItem.storageUrl || previewItem.inlinePreview} className="w-full" />
            ) : (previewItem.storageUrl || previewItem.inlinePreview) && previewItem.fileType === 'MP4' ? (
              <video controls src={previewItem.storageUrl || previewItem.inlinePreview} className="w-full max-h-96 rounded-xl" />
            ) : (
              <div className="p-8 rounded-xl bg-slate-50 dark:bg-[#19203E] text-center space-y-2">
                <p className="text-sm font-semibold">{previewItem.fileName}</p>
                <p className="text-xs text-slate-500">{previewItem.description}</p>
                <button
                  onClick={() => handleDownload(previewItem)}
                  className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
                >
                  <Download className="w-4 h-4" /> Baixar arquivo
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
