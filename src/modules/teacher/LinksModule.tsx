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
  Plus,
  Search,
  Share2,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { createResourceLink, updateResourceLink } from '../../services/firestoreService';
import { ResourceLink } from '../../types/lms';
import { sanitizeUrl } from '../../utils/security';

export const LinksModule: React.FC = () => {
  const { firebaseUser, isSuperAdmin } = useAuth();
  const { links, classes, students } = useData();
  const { notify, confirmAction } = useToast();

  const [search, setSearch] = useState('');
  const [selectedCollection, setSelectedCollection] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ResourceLink | null>(null);

  const [form, setForm] = useState({
    collectionName: 'Listening & Podcasts',
    title: '',
    url: '',
    description: '',
    category: 'Listening',
    icon: 'globe',
    classId: '',
    targetLabel: 'Todos os alunos',
  });

  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted), [classes]);
  const activeStudents = useMemo(() => students.filter((s) => !s.deleted), [students]);

  const collections = useMemo(() => {
    const set = new Set<string>();
    links.filter((l) => !l.deleted).forEach((l) => set.add(l.collectionName));
    return Array.from(set);
  }, [links]);

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links
      .filter((l) => !l.deleted)
      .filter((l) => (showArchived ? l.status === 'archived' : l.status === 'active'))
      .filter((l) => (selectedCollection === 'all' ? true : l.collectionName === selectedCollection))
      .filter(
        (l) =>
          !q ||
          l.title.toLowerCase().includes(q) ||
          l.url.toLowerCase().includes(q) ||
          l.collectionName.toLowerCase().includes(q)
      )
      .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
  }, [links, search, selectedCollection, showArchived]);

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
      classId: '',
      targetLabel: 'Todos os alunos',
    });
    setModalOpen(true);
  };

  const openEdit = (lnk: ResourceLink) => {
    setEditing(lnk);
    setForm({
      collectionName: lnk.collectionName,
      title: lnk.title,
      url: lnk.url,
      description: lnk.description || '',
      category: lnk.category || 'Geral',
      icon: lnk.icon || 'globe',
      classId: lnk.classId || '',
      targetLabel: lnk.targetLabel || 'Todos os alunos',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    const validUrl = sanitizeUrl(form.url);
    if (!validUrl) {
      notify('error', 'URL inválida', 'Informe um link válido começando com https:// ou http://');
      return;
    }

    const cls = activeClasses.find((c) => c.id === form.classId);
    const studentEmails = cls ? cls.studentEmails : activeStudents.map((s) => s.studentEmail);
    const targetLabel = cls ? `Turma ${cls.name}` : 'Todos os alunos';
    const role = isSuperAdmin ? 'admin' : 'teacher';

    try {
      if (editing) {
        await updateResourceLink(
          editing.id,
          {
            ...form,
            url: validUrl,
            className: cls?.name || '',
            targetLabel,
            studentEmails,
          },
          role
        );
        notify('success', 'Link atualizado');
      } else {
        await createResourceLink(
          firebaseUser.uid,
          {
            ...form,
            url: validUrl,
            className: cls?.name || '',
            targetLabel,
            studentEmails,
            orderIndex: links.length + 1,
            status: 'active',
          },
          role
        );
        notify('success', 'Link adicionado à coleção', form.collectionName);
      }
      setModalOpen(false);
    } catch {
      notify('error', 'Erro ao salvar link');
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
            Cadastre múltiplos links organizados em coleções, valide URLs seguras, reordene e compartilhe com turmas.
          </p>
        </div>
        <button
          onClick={() => openCreate()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold"
        >
          <Plus className="w-4 h-4" /> Adicionar Link
        </button>
      </div>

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
                {items.map((lnk, idx) => (
                  <div key={lnk.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#1B2242] flex items-center justify-center shrink-0 mt-0.5">
                        {renderIcon(lnk.icon)}
                      </div>
                      <div className="min-w-0">
                        <a
                          href={lnk.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-bold text-slate-900 dark:text-white hover:text-violet-500 inline-flex items-center gap-1.5"
                        >
                          <span className="truncate">{lnk.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </a>
                        <p className="text-xs text-slate-500 truncate">{lnk.description || lnk.url}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {lnk.category} · {lnk.targetLabel || 'Geral'}
                        </p>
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
                              title: `${lnk.title} (Cópia)`,
                              url: lnk.url,
                              description: lnk.description,
                              category: lnk.category,
                              icon: lnk.icon,
                              classId: lnk.classId,
                              className: lnk.className,
                              targetLabel: lnk.targetLabel,
                              studentEmails: lnk.studentEmails,
                              orderIndex: links.length + 1,
                              status: 'active',
                            },
                            isSuperAdmin ? 'admin' : 'teacher'
                          );
                          notify('success', 'Link duplicado');
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500"
                        title="Duplicar"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button onClick={() => openEdit(lnk)} className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500" title="Editar">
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
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Modal Add / Edit Link */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold">{editing ? 'Editar Link' : 'Adicionar Link à Coleção'}</h2>
              <button onClick={() => setModalOpen(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold block mb-1">Nome da Coleção *</label>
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
              <div>
                <label className="text-xs font-semibold block mb-1">Turma associada</label>
                <select value={form.classId} onChange={(e) => setForm({ ...form, classId: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                  <option value="">Todos os alunos</option>
                  {activeClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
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
