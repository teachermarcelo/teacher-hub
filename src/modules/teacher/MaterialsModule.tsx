import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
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
  Plus,
  Search,
  Send,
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
  updateMaterial,
  updateMaterialFolder,
  updateResourceLink,
  uploadFileToStorage,
} from '../../services/firestoreService';
import { MaterialFolderRecord, MaterialRecord, ResourceLink } from '../../types/lms';
import { formatDateBR, sanitizeUrl } from '../../utils/security';

interface Props {
  initialMode?: 'library' | 'send';
}

const ACCEPTED_EXT = '.pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.jpg,.jpeg,.png,.mp3,.mp4,.zip';
const FILE_TYPES = ['PDF', 'DOCX', 'DOC', 'PPTX', 'PPT', 'XLSX', 'XLS', 'JPG', 'PNG', 'MP3', 'MP4', 'ZIP'];
const FOLDER_COLORS = ['#7c3aed', '#2563eb', '#059669', '#d97706', '#e11d48', '#0891b2'];

export const MaterialsModule: React.FC<Props> = ({ initialMode = 'library' }) => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const { materials, materialAssignments, classes, students, folders: dbFolders, links } = useData();
  const { notify, confirmAction } = useToast();
  const role = isSuperAdmin ? 'admin' : 'teacher';

  const [mode, setMode] = useState<'library' | 'multi_links' | 'send'>(initialMode);
  const [search, setSearch] = useState('');
  const [filterFolder, setFilterFolder] = useState('all');
  const [filterKind, setFilterKind] = useState<'all' | 'files' | 'links'>('all');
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

  // Multi-links batch builder state
  const [batchFolder, setBatchFolder] = useState('Geral');
  const [batchClassId, setBatchClassId] = useState('');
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

  // Edit Link Modal
  const [editingLink, setEditingLink] = useState<ResourceLink | null>(null);
  const [editLinkForm, setEditLinkForm] = useState({
    title: '',
    url: '',
    folder: 'Geral',
    category: 'Geral',
    description: '',
    assignedClassIds: [] as string[],
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Send Material state
  const [sendMatId, setSendMatId] = useState('');
  const [targetType, setTargetType] = useState<'class' | 'student' | 'students'>('class');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState('');
  const [sending, setSending] = useState(false);

  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted && c.status === 'active'), [classes]);
  const activeStudents = useMemo(() => students.filter((s) => !s.deleted), [students]);
  const activeDbFolders = useMemo(() => dbFolders.filter((f) => !f.deleted), [dbFolders]);
  const activeMaterialsAll = useMemo(() => materials.filter((m) => !m.deleted), [materials]);
  const activeLinksAll = useMemo(() => links.filter((l) => !l.deleted), [links]);

  // Unified folder list combining persisted Firestore folders + any folder names used on files/links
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
      const fileCount = activeMaterialsAll.filter((m) => m.status === 'active' && m.folder === name).length;
      const linkCount = activeLinksAll.filter(
        (l) => l.status === 'active' && (l.folder || l.collectionName || 'Geral') === name
      ).length;
      return {
        name,
        dbRec,
        color: dbRec?.color || '#7c3aed',
        description: dbRec?.description || '',
        total: fileCount + linkCount,
        fileCount,
        linkCount,
      };
    });
  }, [allFolderNames, activeDbFolders, activeMaterialsAll, activeLinksAll]);

  const filteredMaterials = useMemo(() => {
    if (filterKind === 'links') return [];
    const q = search.trim().toLowerCase();
    return activeMaterialsAll
      .filter((m) => (showArchived ? m.status === 'archived' : m.status === 'active'))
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
    if (filterKind === 'files' || filterType !== 'all') return [];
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

  // ==================== FOLDER CRUD ====================
  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !folderForm.name.trim()) return;
    const trimmed = folderForm.name.trim();
    try {
      if (editingFolder) {
        const oldName = editingFolder.name;
        await updateMaterialFolder(editingFolder.id, {
          name: trimmed,
          description: folderForm.description,
          color: folderForm.color,
        }, role);

        // Propagate renamed folder to matching materials and links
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
        await createMaterialFolder(firebaseUser.uid, {
          name: trimmed,
          description: folderForm.description,
          color: folderForm.color,
        }, role);
        setUploadFolder(trimmed);
        setBatchFolder(trimmed);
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
      // Support "Title | https://..." or plain "https://..."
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
    const emails = cls ? cls.studentEmails || [] : activeStudents.map((s) => s.studentEmail);
    const targetFolder = batchFolder.trim() || 'Geral';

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
            targetLabel: cls ? `Turma ${cls.name}` : 'Todos os alunos',
            studentEmails: emails,
            orderIndex: activeLinksAll.length + count,
            status: 'active',
          },
          role
        );
        count++;
      }
      if (count > 0) {
        notify('success', `${count} link(s) inserido(s) com sucesso`, `Salvos na pasta "${targetFolder}".`);
        setLinkRows([{ title: '', url: '', category: 'Vídeo', description: '' }]);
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
        classId: lnk.classId,
        className: lnk.className,
        assignedClassIds: lnk.assignedClassIds || [],
        targetLabel: lnk.targetLabel,
        studentEmails: lnk.studentEmails || [],
        orderIndex: activeLinksAll.length + 1,
        status: 'active',
      },
      role
    );
    notify('success', 'Link duplicado');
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
      .flatMap((c) => c.studentEmails || []);
    const mergedEmails = Array.from(new Set([...(editing.studentEmails || []), ...classEmails]));
    await updateMaterial(
      editing.id,
      {
        title: editTitle,
        description: editDesc,
        folder: editFolder.trim() || 'Geral',
        category: editCategory,
        assignedClassIds: editClassIds,
        studentEmails: mergedEmails,
      },
      role
    );
    setEditing(null);
    notify('success', 'Material atualizado');
  };

  const handleSaveEditLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLink) return;
    const classEmails = activeClasses
      .filter((c) => editLinkForm.assignedClassIds.includes(c.id))
      .flatMap((c) => c.studentEmails || []);
    const mergedEmails =
      editLinkForm.assignedClassIds.length > 0
        ? Array.from(new Set(classEmails))
        : editingLink.studentEmails || [];
    const primaryCls = activeClasses.find((c) => c.id === editLinkForm.assignedClassIds[0]);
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
          targetLabel:
            editLinkForm.assignedClassIds.length > 0
              ? `${editLinkForm.assignedClassIds.length} turma(s)`
              : 'Todos os alunos',
          studentEmails: mergedEmails,
        },
        role
      );
      setEditingLink(null);
      notify('success', 'Link atualizado');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'URL inválida');
    }
  };

  const handleDownload = (m: MaterialRecord) => {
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

  const handleSendMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const mat = materials.find((m) => m.id === sendMatId);
    if (!mat) {
      notify('error', 'Selecione um material para enviar');
      return;
    }

    let emails: string[] = [];
    let targetName = '';
    let classIdsToAppend: string[] = [];
    let studentIdsToAppend: string[] = [];

    if (targetType === 'class') {
      const cls = activeClasses.find((c) => c.id === selectedClassId);
      if (!cls) {
        notify('error', 'Selecione uma turma');
        return;
      }
      emails = cls.studentEmails || [];
      targetName = `Turma ${cls.name}`;
      classIdsToAppend = [cls.id];
      studentIdsToAppend = cls.studentIds || [];
    } else {
      const picked = activeStudents.filter((s) => selectedStudentIds.includes(s.id));
      if (picked.length === 0) {
        notify('error', 'Selecione ao menos um aluno');
        return;
      }
      emails = picked.map((s) => s.studentEmail);
      targetName = picked.length === 1 ? picked[0].fullName : `${picked.length} alunos selecionados`;
      studentIdsToAppend = picked.map((s) => s.id);
    }

    setSending(true);
    try {
      await dispatchMaterialAssignment(
        firebaseUser.uid,
        {
          senderName: profile?.displayName || 'Teacher',
          material: mat,
          targetType,
          targetName,
          studentEmails: emails,
          classIdsToAppend,
          studentIdsToAppend,
          dueDate,
        },
        role
      );
      notify('success', 'Material enviado com sucesso', `Entregue para ${targetName} com notificação automática.`);
      setSelectedStudentIds([]);
      setDueDate('');
    } catch {
      notify('error', 'Falha ao enviar material');
    } finally {
      setSending(false);
    }
  };

  const getFileIcon = (type: string) => {
    const t = type.toUpperCase();
    if (['JPG', 'PNG'].includes(t)) return <FileImage className="w-5 h-5 text-sky-500" />;
    if (t === 'MP3') return <FileAudio className="w-5 h-5 text-amber-500" />;
    if (t === 'MP4') return <FileVideo className="w-5 h-5 text-rose-500" />;
    if (['XLSX', 'XLS'].includes(t)) return <FileSpreadsheet className="w-5 h-5 text-emerald-500" />;
    if (t === 'PDF') return <FileText className="w-5 h-5 text-violet-500" />;
    return <File className="w-5 h-5 text-blue-500" />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {mode === 'send'
              ? 'Enviar Material'
              : mode === 'multi_links'
                ? 'Inserir Links Múltiplos'
                : 'Central de Materiais & Links'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Crie pastas, faça upload múltiplo, insira vários links de uma vez, edite, atribua a turmas e remova quando precisar.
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
            <Send className="w-3.5 h-3.5" /> Enviar ({materialAssignments.length})
          </button>
        </div>
      </div>

      {/* ==================== LIBRARY MODE ==================== */}
      {mode === 'library' && (
        <>
          {/* Folders Management Bar */}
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
                    </button>

                    {fc.dbRec && (
                      <div className="flex items-center gap-0.5 ml-1 pl-1 border-l border-current/20">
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
                      </div>
                    )}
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
                  Suporta PDF, DOCX, DOC, PPTX, PPT, XLSX, XLS, JPG, PNG, MP3, MP4 e ZIP.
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
                  placeholder="Buscar arquivo ou link..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800">
                {[
                  { k: 'all', l: 'Todos' },
                  { k: 'files', l: 'Arquivos' },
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

          {/* Unified Grid: Files + Links */}
          {filteredMaterials.length === 0 && filteredLinks.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-12 text-center text-sm text-slate-500">
              Nenhum arquivo ou link encontrado nesta pasta. Faça upload acima ou clique em "Links Múltiplos".
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* File Cards */}
              {filteredMaterials.map((m) => (
                <div
                  key={`file-${m.id}`}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#1B2242] flex items-center justify-center shrink-0">
                          {getFileIcon(m.fileType)}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold truncate">{m.title}</h3>
                          <p className="text-xs text-slate-500 truncate">
                            {m.fileName} · {m.fileSizeKb} KB · v{m.version}
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-violet-500 shrink-0">{m.fileType}</span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 line-clamp-2">
                      {m.description || 'Sem descrição.'}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-2 flex items-center gap-2">
                      <Folder className="w-3.5 h-3.5" /> {m.folder} · {m.category} · {(m.assignedClassIds || []).length} turma(s)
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
                          setEditing(m);
                          setEditTitle(m.title);
                          setEditDesc(m.description || '');
                          setEditFolder(m.folder);
                          setEditCategory(m.category || 'Apostila');
                          setEditClassIds(m.assignedClassIds || []);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                        title="Editar"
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
              ))}

              {/* Link Cards */}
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
                    <p className="text-[11px] text-slate-500 mt-2 flex items-center gap-2">
                      <Folder className="w-3.5 h-3.5" /> {lnk.folder || lnk.collectionName || 'Geral'} · {lnk.category} ·{' '}
                      {lnk.targetLabel || 'Todos'}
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
                          });
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                        title="Editar link"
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
              <label className="text-xs font-semibold block mb-1">Atribuir à Turma (opcional)</label>
              <select
                value={batchClassId}
                onChange={(e) => setBatchClassId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                <option value="">Todos os alunos</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.studentIds?.length || 0} alunos)</option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick Bulk Paste Box */}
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

          {/* Dynamic Link Rows */}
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
              {savingLinks ? 'Salvando...' : `Salvar Todos os Links`}
            </button>
          </div>
        </form>
      )}

      {/* ==================== SEND MATERIAL MODE ==================== */}
      {mode === 'send' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSendMaterial}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4"
          >
            <h2 className="font-display text-base font-bold">Novo Envio Direcionado</h2>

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

            <div>
              <label className="text-xs font-semibold block mb-1">Destinatário</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { value: 'class', label: 'Turma inteira' },
                  { value: 'student', label: 'Um aluno' },
                  { value: 'students', label: 'Vários alunos' },
                ].map((opt) => (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => {
                      setTargetType(opt.value as 'class' | 'student' | 'students');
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

            {targetType === 'class' ? (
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
            ) : (
              <div>
                <label className="text-xs font-semibold block mb-1.5">Selecionar Aluno(s) *</label>
                <div className="max-h-40 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-700">
                  {activeStudents.map((st) => {
                    const checked = selectedStudentIds.includes(st.id);
                    return (
                      <label key={st.id} className="flex items-center gap-2 text-xs cursor-pointer py-1">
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
                        <span>{st.fullName} ({st.cefrLevel})</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-semibold block mb-1">Prazo de leitura / estudo (opcional)</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              />
            </div>

            <button
              type="submit"
              disabled={sending}
              className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              {sending ? 'Enviando e notificando...' : 'Registrar Envio Agora'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
            <h2 className="font-display text-base font-bold mb-4">Histórico de Envios ({materialAssignments.length})</h2>
            {materialAssignments.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">Nenhum envio registrado ainda.</p>
            ) : (
              <div className="space-y-2.5">
                {materialAssignments.map((asg) => (
                  <div
                    key={asg.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#19203E] flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold">{asg.materialTitle}</p>
                      <p className="text-xs text-slate-500">
                        Para: <strong>{asg.targetName}</strong> · Remetente: {asg.senderName || 'Professor'} · Prazo:{' '}
                        {formatDateBR(asg.dueDate)}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-emerald-500 capitalize">{asg.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODALS ==================== */}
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
                <label className="text-xs font-semibold block mb-1.5">Turmas com acesso</label>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">Editar Link</h3>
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
                <label className="text-xs font-semibold block mb-1.5">Atribuir a Turmas</label>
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
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingLink(null)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar Link</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold">{previewItem.title}</h3>
                <p className="text-xs text-slate-500">{previewItem.fileName} · v{previewItem.version} · {previewItem.fileType}</p>
              </div>
              <button onClick={() => setPreviewItem(null)}><X className="w-5 h-5" /></button>
            </div>
            {(previewItem.storageUrl || previewItem.inlinePreview) && ['JPG', 'PNG'].includes(previewItem.fileType) ? (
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
