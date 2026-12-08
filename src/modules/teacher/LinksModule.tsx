import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Copy,
  Edit3,
  ExternalLink,
  Globe,
  Headphones,
  Link2,
  Lock,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { createResourceLink, updateResourceLink } from '../../services/firestoreService';
import { ResourceLink } from '../../types/lms';
import { normalizeEmail, sanitizeUrl } from '../../utils/security';

type LinkAccessScope = 'private' | 'classes' | 'students';

export const LinksModule: React.FC = () => {
  const { firebaseUser, isSuperAdmin } = useAuth();
  const { links, classes, students } = useData();
  const { notify, confirmAction } = useToast();

  const [search, setSearch] = useState('');
  const [selectedCollection, setSelectedCollection] = useState('all');
  const [accessFilter, setAccessFilter] = useState<'all' | 'private' | 'shared'>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ResourceLink | null>(null);
  const [cleaningLegacy, setCleaningLegacy] = useState(false);

  const [form, setForm] = useState({
    collectionName: 'Listening & Podcasts',
    title: '',
    url: '',
    description: '',
    category: 'Listening',
    icon: 'globe',
    accessScope: 'private' as LinkAccessScope,
    assignedClassIds: [] as string[],
    studentEmails: [] as string[],
  });

  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted && c.status === 'active'), [classes]);
  const activeStudents = useMemo(
    () => students.filter((s) => !s.deleted).sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR')),
    [students]
  );

  const collections = useMemo(() => {
    const set = new Set<string>();
    links.filter((l) => !l.deleted).forEach((l) => set.add(l.collectionName));
    return Array.from(set);
  }, [links]);

  // Detect legacy links created with old "Todos os alunos" default without any specific class
  const legacyBroadcastLinks = useMemo(
    () =>
      links.filter(
        (l) =>
          !l.deleted &&
          l.status === 'active' &&
          !l.classId &&
          (l.assignedClassIds || []).length === 0 &&
          (l.studentEmails || []).length > 0 &&
          (l.targetLabel === 'Todos os alunos' || !l.targetLabel)
      ),
    [links]
  );

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links
      .filter((l) => !l.deleted)
      .filter((l) => (showArchived ? l.status === 'archived' : l.status === 'active'))
      .filter((l) => (selectedCollection === 'all' ? true : l.collectionName === selectedCollection))
      .filter((l) => {
        const sharedCount = (l.studentEmails || []).length;
        if (accessFilter === 'private') return sharedCount === 0;
        if (accessFilter === 'shared') return sharedCount > 0;
        return true;
      })
      .filter(
        (l) =>
          !q ||
          l.title.toLowerCase().includes(q) ||
          l.url.toLowerCase().includes(q) ||
          l.collectionName.toLowerCase().includes(q)
      )
      .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
  }, [links, search, selectedCollection, accessFilter, showArchived]);

  const groupedByCollection = useMemo(() => {
    const map = new Map<string, ResourceLink[]>();
    filteredLinks.forEach((lnk) => {
      const list = map.get(lnk.collectionName) || [];
      list.push(lnk);
      map.set(lnk.collectionName, list);
    });
    return Array.from(map.entries());
  }, [filteredLinks]);

  const openCreate = (presetCollection?: string) => {
    setEditing(null);
    setForm({
      collectionName: presetCollection || collections[0] || 'Recursos Gerais',
      title: '',
      url: '',
      description: '',
      category: 'Listening',
      icon: 'globe',
      accessScope: 'private',
      assignedClassIds: [],
      studentEmails: [],
    });
    setModalOpen(true);
  };

  const openEdit = (lnk: ResourceLink) => {
    setEditing(lnk);
    const clsIds = lnk.assignedClassIds?.length ? lnk.assignedClassIds : lnk.classId ? [lnk.classId] : [];
    const emails = (lnk.studentEmails || []).map(normalizeEmail).filter(Boolean);
    let scope: LinkAccessScope = 'private';
    if (clsIds.length > 0) scope = 'classes';
    else if (emails.length > 0) scope = 'students';

    setForm({
      collectionName: lnk.collectionName,
      title: lnk.title,
      url: lnk.url,
      description: lnk.description || '',
      category: lnk.category || 'Geral',
      icon: lnk.icon || 'globe',
      accessScope: scope,
      assignedClassIds: clsIds,
      studentEmails: emails,
    });
    setModalOpen(true);
  };

  const resolveClassFreshEmails = (classIds: string[]) => {
    const selected = activeClasses.filter((c) => classIds.includes(c.id));
    const fromRoster = selected.flatMap((c) =>
      activeStudents
        .filter((s) => (c.studentIds || []).includes(s.id))
        .map((s) => normalizeEmail(s.studentEmail || s.email))
    );
    const fromClassDocs = selected.flatMap((c) => (c.studentEmails || []).map(normalizeEmail));
    return Array.from(new Set([...fromRoster, ...fromClassDocs].filter(Boolean)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const validUrl = sanitizeUrl(form.url);
    if (!validUrl) {
      notify('error', 'URL inválida', 'Informe um link válido começando com https:// ou http://');
      return;
    }

    let finalClassIds: string[] = [];
    let finalEmails: string[] = [];
    let primaryClassId = '';
    let primaryClassName = '';
    let targetLabel = 'Privado (Só Professor)';

    if (form.accessScope === 'classes' && form.assignedClassIds.length > 0) {
      finalClassIds = form.assignedClassIds;
      finalEmails = resolveClassFreshEmails(form.assignedClassIds);
      const firstCls = activeClasses.find((c) => c.id === form.assignedClassIds[0]);
      primaryClassId = firstCls?.id || '';
      primaryClassName = firstCls?.name || '';
      targetLabel =
        form.assignedClassIds.length === 1 && firstCls
          ? `Turma ${firstCls.name}`
          : `${form.assignedClassIds.length} turmas autorizadas`;
    } else if (form.accessScope === 'students' && form.studentEmails.length > 0) {
      finalEmails = Array.from(new Set(form.studentEmails.map(normalizeEmail).filter(Boolean)));
      targetLabel =
        finalEmails.length === 1
          ? `Aluno: ${activeStudents.find((s) => normalizeEmail(s.studentEmail || s.email) === finalEmails[0])?.fullName || finalEmails[0]}`
          : `${finalEmails.length} aluno(s) autorizado(s)`;
    }

    const role = isSuperAdmin ? 'admin' : 'teacher';

    try {
      if (editing) {
        await updateResourceLink(
          editing.id,
          {
            collectionName: form.collectionName,
            folder: form.collectionName,
            title: form.title,
            url: validUrl,
            description: form.description,
            category: form.category,
            icon: form.icon,
            classId: primaryClassId,
            className: primaryClassName,
            assignedClassIds: finalClassIds,
            targetLabel,
            studentEmails: finalEmails,
          },
          role
        );
        notify('success', 'Link e permissões atualizados');
      } else {
        await createResourceLink(
          firebaseUser.uid,
          {
            collectionName: form.collectionName,
            folder: form.collectionName,
            title: form.title,
            url: validUrl,
            description: form.description,
            category: form.category,
            icon: form.icon,
            classId: primaryClassId,
            className: primaryClassName,
            assignedClassIds: finalClassIds,
            targetLabel,
            studentEmails: finalEmails,
            orderIndex: links.length + 1,
            status: 'active',
          },
          role
        );
        notify(
          'success',
          'Link salvo',
          finalEmails.length === 0
            ? 'Salvo como Privado (somente você vê até autorizar alunos ou turmas).'
            : `Autorizado para ${targetLabel}.`
        );
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Erro ao salvar link');
    }
  };

  const handleRevokeLinkAccess = async (lnk: ResourceLink) => {
    const role = isSuperAdmin ? 'admin' : 'teacher';
    await updateResourceLink(
      lnk.id,
      {
        classId: '',
        className: '',
        assignedClassIds: [],
        studentEmails: [],
        targetLabel: 'Privado (Só Professor)',
      },
      role
    );
    notify('info', 'Link restrito ao professor', `"${lnk.title}" não aparece mais para alunos.`);
  };

  const handleRevokeAllLegacyBroadcasts = async () => {
    if (legacyBroadcastLinks.length === 0) return;
    const ok = await confirmAction({
      title: `Tornar ${legacyBroadcastLinks.length} link(s) privados?`,
      message:
        'Esses links estavam marcados como "Todos os alunos" sem turma definida. Ao restringir, eles ficarão visíveis apenas para você até que você autorize a turma ou aluno desejado.',
      confirmLabel: 'Tornar Privados Agora',
    });
    if (!ok) return;
    setCleaningLegacy(true);
    const role = isSuperAdmin ? 'admin' : 'teacher';
    try {
      for (const lnk of legacyBroadcastLinks) {
        await updateResourceLink(
          lnk.id,
          {
            classId: '',
            className: '',
            assignedClassIds: [],
            studentEmails: [],
            targetLabel: 'Privado (Só Professor)',
          },
          role
        );
      }
      notify(
        'success',
        'Acesso restringido com sucesso!',
        `${legacyBroadcastLinks.length} link(s) agora são privados. Nenhum aluno vê sem sua autorização.`
      );
    } finally {
      setCleaningLegacy(false);
    }
  };

  const handleReorder = async (list: ResourceLink[], idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= list.length) return;
    const a = list[idx];
    const b = list[swapIdx];
    const role = isSuperAdmin ? 'admin' : 'teacher';
    await updateResourceLink(a.id, { orderIndex: b.orderIndex ?? swapIdx }, role);
    await updateResourceLink(b.id, { orderIndex: a.orderIndex ?? idx }, role);
    notify('info', 'Ordem atualizada');
  };

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify('success', 'Link copiado', url);
    } catch {
      notify('info', 'Link pronto', url);
    }
  };

  const renderIcon = (icon: string) => {
    if (icon === 'headphones') return <Headphones className="w-4 h-4 text-violet-500" />;
    if (icon === 'video') return <Video className="w-4 h-4 text-rose-500" />;
    if (icon === 'book') return <BookOpen className="w-4 h-4 text-emerald-500" />;
    return <Globe className="w-4 h-4 text-sky-500" />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Links e Coleções de Recursos</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Novos links são criados como <strong>Privados</strong> por padrão. Só aparecem para os alunos ou turmas que você autorizar.
          </p>
        </div>
        <button
          onClick={() => openCreate()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" /> Adicionar Link
        </button>
      </div>

      {/* One-Click Cleanup Banner for Legacy "Todos os alunos" Links */}
      {legacyBroadcastLinks.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <Lock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                {legacyBroadcastLinks.length} link(s) antigo(s) estão liberados para "Todos os alunos"
              </p>
              <p className="opacity-90 mt-0.5">
                Clique ao lado para torná-los <strong>Privados (Só Professor)</strong> imediatamente e depois autorize somente para o aluno ou turma desejada.
              </p>
            </div>
          </div>
          <button
            onClick={handleRevokeAllLegacyBroadcasts}
            disabled={cleaningLegacy}
            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold shrink-0"
          >
            {cleaningLegacy ? 'Restringindo...' : 'Restringir links públicos antigos'}
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[220px] flex-1 max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar link, coleção ou URL..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
            />
          </div>
          <select
            value={selectedCollection}
            onChange={(e) => setSelectedCollection(e.target.value)}
            className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
          >
            <option value="all">Todas coleções</option>
            {collections.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={accessFilter}
            onChange={(e) => setAccessFilter(e.target.value as 'all' | 'private' | 'shared')}
            className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
          >
            <option value="all">Qualquer permissão</option>
            <option value="private">Somente Professor (Privados)</option>
            <option value="shared">Autorizados para alunos</option>
          </select>
        </div>
        <button
          onClick={() => setShowArchived((v) => !v)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] text-xs font-semibold"
        >
          {showArchived ? 'Ver Ativos' : 'Ver Arquivados'}
        </button>
      </div>

      {/* Collections */}
      {groupedByCollection.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-12 text-center">
          <Link2 className="w-10 h-10 text-violet-500 mx-auto mb-3 opacity-70" />
          <p className="text-sm font-semibold">Nenhum link encontrado.</p>
          <button onClick={() => openCreate()} className="mt-3 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
            + Cadastrar primeiro link
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByCollection.map(([colName, items]) => (
            <section
              key={colName}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold">{colName}</h2>
                  <p className="text-xs text-slate-500 tabular-nums">{items.length} link(s) nesta coleção</p>
                </div>
                <button
                  onClick={() => openCreate(colName)}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  + Adicionar nesta coleção
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((lnk, idx) => {
                  const authCount = (lnk.studentEmails || []).length;
                  const isPrivate = authCount === 0;

                  return (
                    <div key={lnk.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#1B2242] flex items-center justify-center shrink-0 mt-0.5">
                          {renderIcon(lnk.icon)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={lnk.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm font-bold text-slate-900 dark:text-white hover:text-violet-500 inline-flex items-center gap-1.5"
                            >
                              <span className="truncate">{lnk.title}</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
                            {isPrivate ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                                <Lock className="w-3 h-3" /> Privado (Só Professor)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10px] font-bold">
                                <ShieldCheck className="w-3 h-3" /> {lnk.targetLabel || `${authCount} aluno(s)`} ({authCount})
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 truncate">{lnk.description || lnk.url}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">{lnk.category}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleReorder(items, idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-white disabled:opacity-30"
                          title="Subir"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleReorder(items, idx, 1)}
                          disabled={idx === items.length - 1}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-white disabled:opacity-30"
                          title="Descer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {!isPrivate && (
                          <button
                            onClick={() => handleRevokeLinkAccess(lnk)}
                            className="p-1.5 rounded-lg text-amber-500 hover:bg-amber-500/15"
                            title="Revogar acesso de alunos (Tornar Privado)"
                          >
                            <Lock className="w-4 h-4" />
                          </button>
                        )}
                        <button onClick={() => handleCopy(lnk.url)} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-500" title="Copiar URL">
                          <Share2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={async () => {
                            if (!firebaseUser) return;
                            await createResourceLink(
                              firebaseUser.uid,
                              {
                                collectionName: lnk.collectionName,
                                folder: lnk.folder || lnk.collectionName,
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
                                orderIndex: links.length + 1,
                                status: 'active',
                              },
                              isSuperAdmin ? 'admin' : 'teacher'
                            );
                            notify('success', 'Link duplicado como Privado');
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500"
                          title="Duplicar"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button onClick={() => openEdit(lnk)} className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500" title="Editar & Permissões">
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() =>
                            updateResourceLink(
                              lnk.id,
                              { status: lnk.status === 'active' ? 'archived' : 'active' },
                              isSuperAdmin ? 'admin' : 'teacher'
                            )
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500"
                          title="Arquivar"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                        <button
                          onClick={async () => {
                            const ok = await confirmAction({
                              title: 'Mover link para Lixeira?',
                              message: `"${lnk.title}" poderá ser restaurado depois.`,
                              confirmLabel: 'Mover',
                              danger: true,
                            });
                            if (ok) {
                              await updateResourceLink(lnk.id, { deleted: true }, isSuperAdmin ? 'admin' : 'teacher');
                              notify('success', 'Link movido para a Lixeira');
                            }
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                          title="Excluir"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Modal Add / Edit Link with Strict Authorization Controls */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold">{editing ? 'Editar Link & Permissões' : 'Adicionar Link à Coleção'}</h2>
              <button onClick={() => setModalOpen(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold block mb-1">Nome da Coleção / Pasta *</label>
                <input required type="text" value={form.collectionName} onChange={(e) => setForm({ ...form, collectionName: e.target.value })} placeholder="Ex: Listening B1, Vídeos de Pronúncia" className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Título do Link *</label>
                <input required type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">URL segura (https://) *</label>
                <input required type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Categoria</label>
                  <input type="text" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Ícone</label>
                  <select value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="globe">Site / Web</option>
                    <option value="headphones">Áudio / Podcast</option>
                    <option value="video">Vídeo / YouTube</option>
                    <option value="book">Leitura / Dicionário</option>
                  </select>
                </div>
              </div>

              {/* Explicit Authorization Scope Selector */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#19203E] p-3.5 space-y-3">
                <label className="text-xs font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-violet-500" /> Quem tem autorização para ver este link?
                </label>
                <div className="grid grid-cols-3 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, accessScope: 'private', assignedClassIds: [], studentEmails: [] })}
                    className={`py-2 px-2 rounded-lg font-semibold border text-center ${
                      form.accessScope === 'private'
                        ? 'bg-slate-800 text-white border-slate-700'
                        : 'bg-white dark:bg-[#131830] border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Só Professor
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, accessScope: 'classes', studentEmails: [] })}
                    className={`py-2 px-2 rounded-lg font-semibold border text-center ${
                      form.accessScope === 'classes'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-white dark:bg-[#131830] border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Turma(s)
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, accessScope: 'students', assignedClassIds: [] })}
                    className={`py-2 px-2 rounded-lg font-semibold border text-center ${
                      form.accessScope === 'students'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-[#131830] border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Aluno(s)
                  </button>
                </div>

                {form.accessScope === 'private' && (
                  <p className="text-[11px] text-slate-500">
                    Nenhum aluno verá este link até que você o autorize para uma turma ou aluno específico.
                  </p>
                )}

                {form.accessScope === 'classes' && (
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {activeClasses.length === 0 ? (
                      <p className="text-[11px] text-slate-500">Nenhuma turma ativa cadastrada.</p>
                    ) : (
                      activeClasses.map((c) => {
                        const checked = form.assignedClassIds.includes(c.id);
                        return (
                          <button
                            type="button"
                            key={c.id}
                            onClick={() =>
                              setForm({
                                ...form,
                                assignedClassIds: checked
                                  ? form.assignedClassIds.filter((id) => id !== c.id)
                                  : [...form.assignedClassIds, c.id],
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                              checked
                                ? 'bg-violet-600 text-white border-violet-600'
                                : 'bg-white dark:bg-[#131830] border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {c.name} ({c.studentIds?.length || 0})
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {form.accessScope === 'students' && (
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {activeStudents.length === 0 ? (
                      <p className="text-[11px] text-slate-500">Nenhum aluno ativo.</p>
                    ) : (
                      activeStudents.map((s) => {
                        const em = normalizeEmail(s.studentEmail || s.email);
                        const checked = form.studentEmails.includes(em);
                        return (
                          <label key={s.id} className="flex items-center gap-2 text-xs py-1 px-2 rounded-lg hover:bg-slate-200/50 dark:hover:bg-slate-800/50 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setForm({
                                  ...form,
                                  studentEmails: checked
                                    ? form.studentEmails.filter((e) => e !== em)
                                    : [...form.studentEmails, em],
                                })
                              }
                              className="accent-emerald-600"
                            />
                            <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="font-semibold">{s.fullName}</span>
                            <span className="text-[10px] text-slate-400 truncate">({em})</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Descrição</label>
                <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar Link</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
