import React, { useMemo, useState } from 'react';
import {
  Ban,
  Calendar,
  CheckCircle2,
  Crown,
  Download,
  Edit3,
  HardDrive,
  KeyRound,
  Plus,
  Save,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createProfileRecord,
  createSubscription,
  deleteProfileRecord,
  logAudit,
  saveSettings,
  updateProfileRecord,
  updateSubscription,
} from '../../services/firestoreService';
import { provisionEmailPasswordAccount } from '../../lib/firebase';
import { LessonsCalendarModule } from '../teacher/OperationsModules';
import { AdminNavKey, SubscriptionRecord, UserProfile, UserRole } from '../../types/lms';
import { exportToCsv, formatCurrencyBRL, generateSafeId } from '../../utils/security';

interface Props {
  activeView: AdminNavKey;
  onNavigate?: (nav: AdminNavKey) => void;
}

export const AdminPortal: React.FC<Props> = ({ activeView, onNavigate }) => {
  const { firebaseUser } = useAuth();
  const { profiles, students, classes, lessons, materials, activities, submissions, subscriptions, auditLogs, settings } = useData();
  const { notify, confirmAction } = useToast();

  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [userForm, setUserForm] = useState({
    displayName: '',
    email: '',
    role: 'teacher' as UserRole,
    plan: 'pro' as UserProfile['plan'],
    status: 'active' as UserProfile['status'],
    phone: '',
    password: '',
  });

  const [subModal, setSubModal] = useState(false);
  const [subForm, setSubForm] = useState({
    userId: '',
    userName: '',
    userEmail: '',
    plan: 'pro' as SubscriptionRecord['plan'],
    priceMonthly: 89.9,
    status: 'active' as SubscriptionRecord['status'],
    storageLimitGb: 100,
    renewalDate: new Date().toISOString().slice(0, 10),
  });

  const globalSetting = settings.find((s) => s.id === 'global_platform');
  const [platformName, setPlatformName] = useState(globalSetting?.platformName || 'Teacher Hub Pro');
  const [allowReg, setAllowReg] = useState(globalSetting?.allowRegistrations ?? true);
  const [defaultStorageGb, setDefaultStorageGb] = useState(globalSetting?.defaultStorageGb ?? 100);
  const [lgpdNotice, setLgpdNotice] = useState(
    globalSetting?.lgpdNotice ||
      'Conformidade LGPD ativa: isolamento estrito de dados de menores, URLs assinadas e trilha de auditoria imutável.'
  );

  const teachersList = useMemo(() => profiles.filter((p) => p.role === 'teacher' || p.role === 'admin'), [profiles]);
  const activeTeachers = teachersList.filter((t) => t.status === 'active').length;
  const inactiveTeachers = teachersList.length - activeTeachers;
  const totalStorageMb = useMemo(
    () => Number((materials.reduce((acc, m) => acc + (m.fileSizeKb || 0), 0) / 1024).toFixed(2)),
    [materials]
  );

  const filteredProfiles = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return profiles
      .filter((p) => (roleFilter === 'all' ? true : p.role === roleFilter))
      .filter((p) => !q || p.displayName.toLowerCase().includes(q) || p.email.toLowerCase().includes(q));
  }, [profiles, userSearch, roleFilter]);

  const platformChart = [
    { name: 'Professores', total: teachersList.length },
    { name: 'Alunos', total: students.filter((s) => !s.deleted).length },
    { name: 'Turmas', total: classes.filter((c) => !c.deleted).length },
    { name: 'Materiais', total: materials.filter((m) => !m.deleted).length },
    { name: 'Atividades', total: activities.filter((a) => !a.deleted).length },
    { name: 'Entregas', total: submissions.filter((s) => !s.deleted).length },
  ];

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingUser) {
        await updateProfileRecord(editingUser.uid, {
          displayName: userForm.displayName,
          email: userForm.email,
          role: userForm.role,
          plan: userForm.plan,
          status: userForm.status,
          phone: userForm.phone,
        });
        await logAudit('ADMIN_UPDATE_USER', 'profile', `Editou usuário ${userForm.email} (${userForm.role})`, editingUser.uid, 'admin');
        notify('success', 'Usuário atualizado');
      } else {
        let uid = generateSafeId('usr');
        let authCreated = false;
        if (userForm.password.trim()) {
          if (userForm.password.trim().length < 6) {
            notify('error', 'A senha precisa ter no mínimo 6 caracteres');
            return;
          }
          const created = await provisionEmailPasswordAccount(
            userForm.email,
            userForm.password.trim(),
            userForm.displayName
          );
          if (!created.ok) {
            notify('error', 'Não foi possível criar login', created.message);
            return;
          }
          if (created.uid) uid = created.uid;
          authCreated = true;
        }
        await createProfileRecord(uid, {
          uid,
          displayName: userForm.displayName,
          email: userForm.email,
          photoUrl: '',
          role: userForm.role,
          status: userForm.status,
          plan: userForm.plan,
          phone: userForm.phone,
          storageUsedMb: 0,
        });
        await logAudit('ADMIN_CREATE_USER', 'profile', `Cadastrou usuário ${userForm.email} como ${userForm.role}`, uid, 'admin');
        notify(
          'success',
          authCreated ? 'Usuário e login (E-mail + Senha) criados' : 'Usuário cadastrado na plataforma'
        );
      }
      setUserModal(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Erro ao salvar usuário');
    }
  };

  const handleToggleBlock = async (u: UserProfile) => {
    const nextStatus = u.status === 'blocked' ? 'active' : 'blocked';
    const ok = await confirmAction({
      title: nextStatus === 'blocked' ? `Bloquear ${u.displayName}?` : `Reativar ${u.displayName}?`,
      message:
        nextStatus === 'blocked'
          ? 'O usuário terá o acesso suspenso até ser reativado por um administrador.'
          : 'O usuário voltará a ter acesso ativo conforme suas permissões.',
      confirmLabel: nextStatus === 'blocked' ? 'Bloquear' : 'Reativar',
      danger: nextStatus === 'blocked',
    });
    if (!ok) return;
    await updateProfileRecord(u.uid, { status: nextStatus });
    await logAudit('ADMIN_STATUS_USER', 'profile', `Alterou status de ${u.email} para ${nextStatus}`, u.uid, 'admin');
    notify('info', nextStatus === 'blocked' ? 'Usuário bloqueado' : 'Usuário reativado');
  };

  const handleDeleteUser = async (u: UserProfile) => {
    const ok = await confirmAction({
      title: `Excluir conta de ${u.displayName}?`,
      message: 'Esta operação destrutiva removerá permanentemente o perfil do banco de dados.',
      confirmLabel: 'Excluir Usuário',
      danger: true,
    });
    if (!ok) return;
    await deleteProfileRecord(u.uid);
    await logAudit('ADMIN_DELETE_USER', 'profile', `Excluiu usuário ${u.email}`, u.uid, 'admin');
    notify('success', 'Usuário excluído');
  };

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    await createSubscription({
      ...subForm,
      userId: subForm.userId || generateSafeId('usr'),
    });
    setSubModal(false);
    notify('success', 'Assinatura registrada');
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    await saveSettings('global_platform', {
      ownerId: firebaseUser.uid,
      scope: 'global',
      platformName,
      allowRegistrations: allowReg,
      defaultStorageGb,
      lgpdNotice,
      notificationsEnabled: true,
      deadlineReminderDays: 3,
    });
    await logAudit('ADMIN_UPDATE_SETTINGS', 'settings', 'Atualizou configurações globais e política LGPD', 'global_platform', 'admin');
    notify('success', 'Configurações globais salvas');
  };

  return (
    <div className="space-y-6">
      {/* OVERVIEW */}
      {activeView === 'admin_overview' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold">Admin Dashboard — Visão Geral da Plataforma</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Monitoramento global de professores, alunos, turmas, aulas, armazenamento e atividades em tempo real.
              </p>
            </div>
            {onNavigate && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onNavigate('admin_lessons')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold shadow-md shadow-violet-600/20"
                >
                  <Calendar className="w-4 h-4" /> Criar / Gerenciar Aulas
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            {[
              { label: 'Professores', value: teachersList.length, sub: `${activeTeachers} ativos · ${inactiveTeachers} inativos`, color: 'text-violet-500' },
              { label: 'Total de Alunos', value: students.filter((s) => !s.deleted).length, sub: 'Cadastros ativos', color: 'text-blue-500' },
              { label: 'Total de Turmas', value: classes.filter((c) => !c.deleted).length, sub: 'CEFR A1–C2', color: 'text-sky-500' },
              { label: 'Aulas Agendadas', value: lessons.filter((l) => !l.deleted).length, sub: 'Fixas & programadas', color: 'text-indigo-500' },
              { label: 'Materiais', value: materials.filter((m) => !m.deleted).length, sub: `${totalStorageMb} MB usados`, color: 'text-emerald-500' },
              { label: 'Atividades', value: activities.filter((a) => !a.deleted).length, sub: `${submissions.length} entregas`, color: 'text-amber-500' },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-4">
                <p className="text-xs text-slate-500">{kpi.label}</p>
                <p className={`font-display text-2xl font-extrabold tabular-nums mt-1 ${kpi.color}`}>{kpi.value}</p>
                <p className="text-[11px] text-slate-400 mt-1">{kpi.sub}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
            <h2 className="font-display text-base font-bold mb-4">Volume Operacional por Módulo</h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={platformChart}>
                  <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="total" fill="#8b5cf6" radius={[8, 8, 0, 0]} maxBarSize={52} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      {/* ADMIN LESSONS MANAGEMENT */}
      {activeView === 'admin_lessons' && <LessonsCalendarModule viewMode="lessons" adminMode />}

      {/* USERS & PERMISSIONS */}
      {activeView === 'admin_users' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold">Gestão de Usuários e Permissões (RBAC)</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Cadastre, crie logins (E-mail + Senha), edite papéis, bloqueie, reative ou exclua contas com confirmação obrigatória.
              </p>
            </div>
            <button
              onClick={() => {
                setEditingUser(null);
                setUserForm({ displayName: '', email: '', role: 'teacher', plan: 'pro', status: 'active', phone: '', password: '' });
                setUserModal(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 text-white text-sm font-semibold"
            >
              <UserPlus className="w-4 h-4" /> Cadastrar Usuário
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Buscar usuário..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2 text-sm rounded-xl bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-800"
            >
              <option value="all">Todos papéis</option>
              <option value="admin">Admin</option>
              <option value="teacher">Teacher</option>
              <option value="student">Aluno</option>
            </select>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="py-3 px-4">Usuário</th>
                  <th className="py-3 px-4">Papel</th>
                  <th className="py-3 px-4">Plano</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredProfiles.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold">{u.displayName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 px-4 text-xs font-bold uppercase text-violet-500">{u.role}</td>
                    <td className="py-3 px-4 text-xs capitalize">{u.plan}</td>
                    <td className="py-3 px-4 text-xs font-bold">
                      <span className={u.status === 'active' ? 'text-emerald-500' : u.status === 'blocked' ? 'text-rose-500' : 'text-amber-500'}>
                        {u.status === 'active' ? 'Ativo' : u.status === 'blocked' ? 'Bloqueado' : 'Inativo'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1">
                      <button
                        onClick={() => {
                          setEditingUser(u);
                          setUserForm({
                            displayName: u.displayName,
                            email: u.email,
                            role: u.role,
                            plan: u.plan,
                            status: u.status,
                            phone: u.phone || '',
                            password: '',
                          });
                          setUserModal(true);
                        }}
                        className="p-1.5 text-slate-400 hover:text-blue-500"
                        title="Editar"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleToggleBlock(u)}
                        className="p-1.5 text-slate-400 hover:text-amber-500"
                        title={u.status === 'blocked' ? 'Reativar' : 'Bloquear'}
                      >
                        {u.status === 'blocked' ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <Ban className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => handleDeleteUser(u)}
                        className="p-1.5 text-slate-400 hover:text-rose-500"
                        title="Excluir definitivamente"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* SUBSCRIPTIONS */}
      {activeView === 'admin_subscriptions' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold">Assinaturas e Planos SaaS</h1>
              <p className="text-sm text-slate-500">Gerencie planos Free, Teacher Pro e School com limites de armazenamento.</p>
            </div>
            <button onClick={() => setSubModal(true)} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 text-white text-sm font-semibold">
              <Plus className="w-4 h-4" /> Nova Assinatura
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { name: 'Starter Free', price: 'R$ 0/mês', limit: '5 GB · até 10 alunos · 2 turmas' },
              { name: 'Teacher Pro', price: 'R$ 89,90/mês', limit: '100 GB · alunos e turmas ilimitadas' },
              { name: 'School Institutional', price: 'R$ 349/mês', limit: '1 TB · multi-professores · auditoria completa' },
            ].map((tier) => (
              <div key={tier.name} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5">
                <div className="flex items-center gap-2 text-amber-500 font-bold text-xs"><Crown className="w-4 h-4" /> {tier.name}</div>
                <p className="font-display text-xl font-extrabold mt-2">{tier.price}</p>
                <p className="text-xs text-slate-500 mt-1">{tier.limit}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="py-3 px-4">Assinante</th>
                  <th className="py-3 px-4">Plano</th>
                  <th className="py-3 px-4">Mensalidade</th>
                  <th className="py-3 px-4">Cota</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subscriptions.length === 0 ? (
                  <tr><td colSpan={6} className="py-10 text-center text-slate-500">Nenhuma assinatura cadastrada ainda.</td></tr>
                ) : (
                  subscriptions.map((sub) => (
                    <tr key={sub.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold">{sub.userName}</p>
                        <p className="text-xs text-slate-500">{sub.userEmail}</p>
                      </td>
                      <td className="py-3 px-4 uppercase text-xs font-bold text-violet-500">{sub.plan}</td>
                      <td className="py-3 px-4 font-bold tabular-nums">{formatCurrencyBRL(sub.priceMonthly)}</td>
                      <td className="py-3 px-4 text-xs tabular-nums">{sub.storageLimitGb} GB</td>
                      <td className="py-3 px-4 text-xs font-bold capitalize">{sub.status}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() =>
                            updateSubscription(sub.id, { status: sub.status === 'active' ? 'cancelled' : 'active' })
                          }
                          className="text-xs font-semibold text-violet-500 hover:underline"
                        >
                          {sub.status === 'active' ? 'Cancelar' : 'Reativar'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* STORAGE */}
      {activeView === 'admin_storage' && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-2xl font-bold">Gestão de Armazenamento em Nuvem</h1>
            <p className="text-sm text-slate-500">Consumo consolidado de arquivos armazenados no Cloud Storage e metadados.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <HardDrive className="w-6 h-6 text-violet-500" />
                <div>
                  <p className="font-bold text-base tabular-nums">{totalStorageMb} MB utilizados</p>
                  <p className="text-xs text-slate-500">Capacidade configurada: {defaultStorageGb} GB ({materials.length} arquivos)</p>
                </div>
              </div>
              <span className="text-xs font-bold text-emerald-500">Protegido com URLs privadas</span>
            </div>
            <div className="h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-violet-600 to-sky-500"
                style={{ width: `${Math.min(100, Math.max(2, (totalStorageMb / (defaultStorageGb * 1024)) * 100))}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* AUDIT LOGS */}
      {activeView === 'admin_audit' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold">Logs de Auditoria (Imutáveis)</h1>
              <p className="text-sm text-slate-500">Registro append-only de todas as operações críticas da plataforma.</p>
            </div>
            <button
              onClick={() =>
                exportToCsv(
                  'auditoria_teacher_hub_pro.csv',
                  ['Ator', 'Papel', 'Ação', 'Entidade', 'Detalhes'],
                  auditLogs.map((a) => [a.actorEmail, a.actorRole, a.action, a.entityType, a.details])
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
            >
              <Download className="w-4 h-4" /> Exportar Logs CSV
            </button>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">Nenhum evento registrado ainda.</p>
            ) : (
              auditLogs.slice(0, 50).map((log) => (
                <div key={log.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-3">
                    <ShieldAlert className="w-4 h-4 text-violet-500 shrink-0" />
                    <div>
                      <p className="font-bold">{log.action} · <span className="text-slate-500">{log.entityType}</span></p>
                      <p className="text-slate-500 mt-0.5">{log.details}</p>
                    </div>
                  </div>
                  <span className="text-slate-400">{log.actorEmail} ({log.actorRole})</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* REPORTS */}
      {activeView === 'admin_reports' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold">Relatórios Gerais da Plataforma</h1>
              <p className="text-sm text-slate-500">Exportação consolidada de usuários, turmas e engajamento.</p>
            </div>
            <button
              onClick={() =>
                exportToCsv(
                  'relatorio_geral_plataforma.csv',
                  ['Indicador', 'Valor'],
                  platformChart.map((p) => [p.name, p.total])
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold"
            >
              <Download className="w-4 h-4" /> Baixar Relatório Geral
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {platformChart.map((item) => (
              <div key={item.name} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 flex items-center justify-between">
                <span className="text-sm font-semibold">{item.name}</span>
                <span className="font-display text-2xl font-extrabold text-violet-500 tabular-nums">{item.total}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* GLOBAL SETTINGS */}
      {activeView === 'admin_settings' && (
        <form
          onSubmit={handleSaveGlobalSettings}
          className="max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-6 space-y-4"
        >
          <h1 className="font-display text-xl font-bold flex items-center gap-2"><Shield className="w-5 h-5 text-violet-500" /> Configurações Globais & LGPD</h1>
          <div>
            <label className="text-xs font-semibold block mb-1">Nome da Plataforma SaaS</label>
            <input type="text" value={platformName} onChange={(e) => setPlatformName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
          </div>
          <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-[#19203E]">
            <span className="text-xs font-semibold">Permitir novos cadastros de professores</span>
            <input type="checkbox" checked={allowReg} onChange={(e) => setAllowReg(e.target.checked)} className="w-4 h-4 accent-violet-600" />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Cota padrão de armazenamento (GB)</label>
            <input type="number" min={1} max={10000} value={defaultStorageGb} onChange={(e) => setDefaultStorageGb(Number(e.target.value))} className="w-36 px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
          </div>
          <div>
            <label className="text-xs font-semibold block mb-1">Termo LGPD e Proteção de Dados de Menores</label>
            <textarea rows={3} value={lgpdNotice} onChange={(e) => setLgpdNotice(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
          </div>
          <button type="submit" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 text-white text-sm font-semibold">
            <Save className="w-4 h-4" /> Salvar Configurações Globais
          </button>
        </form>
      )}

      {/* Modal User CRUD */}
      {userModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold flex items-center gap-2"><Users className="w-5 h-5 text-violet-500" /> {editingUser ? 'Editar Usuário' : 'Novo Usuário'}</h2>
              <button onClick={() => setUserModal(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveUser} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Nome *</label>
                <input required type="text" value={userForm.displayName} onChange={(e) => setUserForm({ ...userForm, displayName: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">E-mail *</label>
                <input required type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Papel (RBAC)</label>
                  <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="teacher">Teacher</option>
                    <option value="student">Aluno</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Plano</label>
                  <select value={userForm.plan} onChange={(e) => setUserForm({ ...userForm, plan: e.target.value as UserProfile['plan'] })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="free">Free</option>
                    <option value="pro">Teacher Pro</option>
                    <option value="school">School</option>
                  </select>
                </div>
              </div>
              {!editingUser && (
                <div>
                  <label className="text-xs font-semibold flex items-center gap-1.5 mb-1">
                    <KeyRound className="w-3.5 h-3.5 text-violet-500" /> Senha de acesso (opcional, mín. 6 dígitos)
                  </label>
                  <input
                    type="text"
                    value={userForm.password}
                    onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                    placeholder="Preencha para criar login imediato por E-mail + Senha"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setUserModal(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Salvar</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Subscription */}
      {subModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141933] p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold">Nova Assinatura SaaS</h2>
              <button onClick={() => setSubModal(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateSubscription} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">Nome do Assinante *</label>
                <input required type="text" value={subForm.userName} onChange={(e) => setSubForm({ ...subForm, userName: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">E-mail *</label>
                <input required type="email" value={subForm.userEmail} onChange={(e) => setSubForm({ ...subForm, userEmail: e.target.value })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Plano</label>
                  <select value={subForm.plan} onChange={(e) => setSubForm({ ...subForm, plan: e.target.value as SubscriptionRecord['plan'] })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700">
                    <option value="free">Free</option>
                    <option value="pro">Pro</option>
                    <option value="school">School</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Valor Mensal (R$)</label>
                  <input type="number" step="0.01" value={subForm.priceMonthly} onChange={(e) => setSubForm({ ...subForm, priceMonthly: Number(e.target.value) })} className="w-full px-3 py-2 text-sm rounded-xl bg-slate-100 dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSubModal(false)} className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs">Cancelar</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">Criar Assinatura</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
