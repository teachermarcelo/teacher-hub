import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  Folder,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlink,
  Users,
  Wand2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import {
  createMaterialFolder,
  dispatchMaterialAssignment,
  revokeStudentFromFolderCascade,
  revokeStudentFromLink,
  revokeStudentFromMaterial,
  shareFolderWithRecipients,
  transferItemToStudent,
  updateMaterial,
  updateMaterialFolder,
  updateResourceLink,
} from '../../services/firestoreService';
import {
  MaterialFolderRecord,
  MaterialRecord,
  ResourceLink,
  StudentRecord,
} from '../../types/lms';
import { AccessAuditIssue, detectNamedStudentInLabel, runAccessAudit } from '../../utils/accessAudit';
import { buildWhatsAppUrl, normalizeEmail } from '../../utils/security';

interface Props {
  onEditMaterial: (m: MaterialRecord) => void;
  onEditLink: (lnk: ResourceLink) => void;
  onManageFolderPermissions: (folderName: string) => void;
}

export const AccessLogisticsPanel: React.FC<Props> = ({
  onEditMaterial,
  onEditLink,
  onManageFolderPermissions,
}) => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const { students, classes, folders, materials, links, materialTrackings } = useData();
  const { notify, confirmAction } = useToast();
  const role = isSuperAdmin ? 'admin' : 'teacher';

  const activeStudents = useMemo(
    () => students.filter((s) => !s.deleted).sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR')),
    [students]
  );
  const activeFolders = useMemo(() => folders.filter((f) => !f.deleted), [folders]);
  const activeMaterials = useMemo(() => materials.filter((m) => !m.deleted && m.status === 'active'), [materials]);
  const activeLinks = useMemo(() => links.filter((l) => !l.deleted && l.status === 'active'), [links]);

  const auditIssues = useMemo(
    () =>
      runAccessAudit({
        students: activeStudents,
        classes,
        folders: activeFolders,
        materials: activeMaterials,
        links: activeLinks,
      }),
    [activeStudents, classes, activeFolders, activeMaterials, activeLinks]
  );

  const [busyId, setBusyId] = useState<string | null>(null);
  const [fixingAll, setFixingAll] = useState(false);
  const [issueFilter, setIssueFilter] = useState<'all' | 'critical' | 'warning' | 'info'>('all');

  // Per-student delivery inspector
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => activeStudents[0]?.id || '');
  const [transferTargets, setTransferTargets] = useState<Record<string, string>>({});
  const [quickAssignKind, setQuickAssignKind] = useState<'folder' | 'material' | 'link'>('folder');
  const [quickAssignId, setQuickAssignId] = useState('');
  const [assigningQuick, setAssigningQuick] = useState(false);

  const selectedStudent = useMemo(
    () => activeStudents.find((s) => s.id === selectedStudentId) || activeStudents[0] || null,
    [activeStudents, selectedStudentId]
  );

  const filteredIssues = useMemo(
    () => (issueFilter === 'all' ? auditIssues : auditIssues.filter((i) => i.severity === issueFilter)),
    [auditIssues, issueFilter]
  );

  const criticalCount = useMemo(() => auditIssues.filter((i) => i.severity === 'critical').length, [auditIssues]);
  const warningCount = useMemo(() => auditIssues.filter((i) => i.severity === 'warning').length, [auditIssues]);
  const infoCount = useMemo(() => auditIssues.filter((i) => i.severity === 'info').length, [auditIssues]);

  const allFolderNames = useMemo(() => {
    const set = new Set<string>();
    activeFolders.forEach((f) => f.name && set.add(f.name));
    activeMaterials.forEach((m) => m.folder && set.add(m.folder));
    activeLinks.forEach((l) => (l.folder || l.collectionName) && set.add(l.folder || l.collectionName));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [activeFolders, activeMaterials, activeLinks]);

  // Everything currently visible to the inspected student
  const studentDelivery = useMemo(() => {
    if (!selectedStudent) return { folders: [] as string[], materials: [] as MaterialRecord[], links: [] as ResourceLink[] };
    const normEmail = normalizeEmail(selectedStudent.studentEmail || selectedStudent.email);
    const mats = activeMaterials.filter((m) => (m.studentEmails || []).map(normalizeEmail).includes(normEmail));
    const lnks = activeLinks.filter((l) => (l.studentEmails || []).map(normalizeEmail).includes(normEmail));
    const fldSet = new Set<string>();
    activeFolders
      .filter((f) => (f.sharedStudentEmails || []).map(normalizeEmail).includes(normEmail))
      .forEach((f) => fldSet.add(f.name));
    mats.forEach((m) => fldSet.add(m.folder || 'Geral'));
    lnks.forEach((l) => fldSet.add(l.folder || l.collectionName || 'Geral'));
    return {
      folders: Array.from(fldSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      materials: mats,
      links: lnks,
    };
  }, [selectedStudent, activeFolders, activeMaterials, activeLinks]);

  // Issue counter per student for quick spotting in selector
  const issueCountByStudentEmail = useMemo(() => {
    const map = new Map<string, number>();
    for (const iss of auditIssues) {
      if (iss.wrongStudentEmail) {
        const em = normalizeEmail(iss.wrongStudentEmail);
        map.set(em, (map.get(em) || 0) + 1);
      }
    }
    return map;
  }, [auditIssues]);

  // ==================== AUDIT ACTIONS ====================
  const handleUnlinkIssue = async (issue: AccessAuditIssue) => {
    setBusyId(issue.id);
    try {
      if (issue.resourceKind === 'folder') {
        const fDoc = activeFolders.find((f) => f.id === issue.resourceId) || null;
        const fMats = activeMaterials.filter((m) => (m.folder || 'Geral') === issue.folderName);
        const fLinks = activeLinks.filter((l) => (l.folder || l.collectionName || 'Geral') === issue.folderName);
        if (issue.wrongStudentEmail) {
          const wrongStu = activeStudents.find(
            (s) => normalizeEmail(s.studentEmail || s.email) === normalizeEmail(issue.wrongStudentEmail!)
          );
          await revokeStudentFromFolderCascade(
            {
              folderDoc: fDoc,
              folderMaterials: fMats,
              folderLinks: fLinks,
              emailToRemove: issue.wrongStudentEmail,
              studentIdToRemove: wrongStu?.id,
            },
            role
          );
          notify('success', `Deslinkado de ${issue.wrongStudentName || issue.wrongStudentEmail}`, `Pasta "${issue.folderName}" removida do acesso deste aluno.`);
        }
      } else if (issue.resourceKind === 'material') {
        const mat = activeMaterials.find((m) => m.id === issue.resourceId);
        if (mat && issue.wrongStudentEmail) {
          const wrongStu = activeStudents.find(
            (s) => normalizeEmail(s.studentEmail || s.email) === normalizeEmail(issue.wrongStudentEmail!)
          );
          await revokeStudentFromMaterial(mat, issue.wrongStudentEmail, wrongStu?.id, role);
          notify('success', 'Material deslinkado do aluno', `"${mat.title}" não aparece mais para ${issue.wrongStudentName}.`);
        }
      } else if (issue.resourceKind === 'link') {
        const lnk = activeLinks.find((l) => l.id === issue.resourceId);
        if (lnk) {
          if (issue.kind === 'legacy_broadcast') {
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
            notify('success', 'Link restringido para Privado', `"${lnk.title}" não aparece mais para todos.`);
          } else if (issue.wrongStudentEmail) {
            await revokeStudentFromLink(lnk, issue.wrongStudentEmail, role);
            notify('success', 'Link deslinkado do aluno', `"${lnk.title}" removido de ${issue.wrongStudentName}.`);
          }
        }
      }
    } catch {
      notify('error', 'Falha ao deslinkar item');
    } finally {
      setBusyId(null);
    }
  };

  const handleTransferIssue = async (issue: AccessAuditIssue, targetStudent: StudentRecord) => {
    if (!issue.wrongStudentEmail) return;
    setBusyId(issue.id);
    try {
      if (issue.resourceKind === 'folder') {
        const fDoc = activeFolders.find((f) => f.id === issue.resourceId) || null;
        const fMats = activeMaterials.filter((m) => (m.folder || 'Geral') === issue.folderName);
        const fLinks = activeLinks.filter((l) => (l.folder || l.collectionName || 'Geral') === issue.folderName);
        await transferItemToStudent(
          {
            kind: 'folder',
            folderDoc: fDoc,
            folderMaterials: fMats,
            folderLinks: fLinks,
            fromEmail: issue.wrongStudentEmail,
            toStudent: targetStudent,
          },
          role
        );
      } else if (issue.resourceKind === 'material') {
        const mat = activeMaterials.find((m) => m.id === issue.resourceId);
        if (mat) {
          await transferItemToStudent(
            {
              kind: 'material',
              material: mat,
              fromEmail: issue.wrongStudentEmail,
              toStudent: targetStudent,
            },
            role
          );
        }
      } else if (issue.resourceKind === 'link') {
        const lnk = activeLinks.find((l) => l.id === issue.resourceId);
        if (lnk) {
          await transferItemToStudent(
            {
              kind: 'link',
              link: lnk,
              fromEmail: issue.wrongStudentEmail,
              toStudent: targetStudent,
            },
            role
          );
        }
      }
      notify(
        'success',
        `Transferido para ${targetStudent.fullName}!`,
        `Removido de ${issue.wrongStudentName || issue.wrongStudentEmail} e liberado para ${targetStudent.fullName}.`
      );
    } catch {
      notify('error', 'Erro ao transferir item');
    } finally {
      setBusyId(null);
    }
  };

  const handleMakePrivateIssue = async (issue: AccessAuditIssue) => {
    setBusyId(issue.id);
    try {
      if (issue.resourceKind === 'folder') {
        const fDoc = activeFolders.find((f) => f.id === issue.resourceId);
        if (fDoc) {
          await updateMaterialFolder(fDoc.id, { sharedStudentEmails: [], sharedClassIds: [], sharedStudentIds: [] }, role);
        }
        for (const m of activeMaterials.filter((x) => (x.folder || 'Geral') === issue.folderName)) {
          await updateMaterial(m.id, { studentEmails: [], assignedClassIds: [], assignedStudentIds: [], accessLevel: 'private' }, role);
        }
        for (const l of activeLinks.filter((x) => (x.folder || x.collectionName || 'Geral') === issue.folderName)) {
          await updateResourceLink(l.id, { studentEmails: [], assignedClassIds: [], classId: '', className: '', targetLabel: 'Privado (Só Professor)' }, role);
        }
      } else if (issue.resourceKind === 'material') {
        await updateMaterial(issue.resourceId, { studentEmails: [], assignedClassIds: [], assignedStudentIds: [], accessLevel: 'private' }, role);
      } else if (issue.resourceKind === 'link') {
        await updateResourceLink(issue.resourceId, { studentEmails: [], assignedClassIds: [], classId: '', className: '', targetLabel: 'Privado (Só Professor)' }, role);
      }
      notify('info', 'Tornado Privado (Só Professor)', `"${issue.resourceTitle}" não aparece para nenhum aluno.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleTrashIssue = async (issue: AccessAuditIssue) => {
    const ok = await confirmAction({
      title: `Mover "${issue.resourceTitle}" para a Lixeira?`,
      message: 'Você poderá restaurar este item depois na Lixeira se precisar.',
      confirmLabel: 'Mover para Lixeira',
      danger: true,
    });
    if (!ok) return;
    setBusyId(issue.id);
    try {
      if (issue.resourceKind === 'folder') {
        await updateMaterialFolder(issue.resourceId, { deleted: true }, role);
      } else if (issue.resourceKind === 'material') {
        await updateMaterial(issue.resourceId, { deleted: true }, role);
      } else {
        await updateResourceLink(issue.resourceId, { deleted: true }, role);
      }
      notify('success', 'Item movido para a Lixeira');
    } finally {
      setBusyId(null);
    }
  };

  const handleFixAllDetected = async () => {
    if (auditIssues.length === 0) return;
    const ok = await confirmAction({
      title: `Corrigir ${auditIssues.length} erro(s) automaticamente?`,
      message:
        'Pastas/itens com nome de outro aluno serão deslinkados do aluno errado (e transferidos ao aluno correto quando identificado), links públicos antigos virarão privados e e-mails órfãos serão removidos.',
      confirmLabel: 'Corrigir Tudo Agora',
    });
    if (!ok) return;
    setFixingAll(true);
    let fixed = 0;
    try {
      for (const issue of auditIssues) {
        if (issue.kind === 'cross_student_mismatch' && issue.suggestedStudent && issue.wrongStudentEmail) {
          await handleTransferIssue(issue, issue.suggestedStudent);
          fixed++;
        } else {
          await handleUnlinkIssue(issue);
          fixed++;
        }
      }
      notify('success', `${fixed} erro(s) corrigido(s) com sucesso!`, 'Os portais dos alunos já foram atualizados.');
    } finally {
      setFixingAll(false);
    }
  };

  // ==================== PER-STUDENT INSPECTOR ACTIONS ====================
  const handleUnlinkFolderFromSelected = async (folderName: string) => {
    if (!selectedStudent) return;
    const fDoc = activeFolders.find((f) => f.name.toLowerCase() === folderName.toLowerCase()) || null;
    const fMats = activeMaterials.filter((m) => (m.folder || 'Geral') === folderName);
    const fLinks = activeLinks.filter((l) => (l.folder || l.collectionName || 'Geral') === folderName);
    setBusyId(`stu-fld-${folderName}`);
    try {
      await revokeStudentFromFolderCascade(
        {
          folderDoc: fDoc,
          folderMaterials: fMats,
          folderLinks: fLinks,
          emailToRemove: selectedStudent.studentEmail || selectedStudent.email,
          studentIdToRemove: selectedStudent.id,
        },
        role
      );
      notify('success', `Pasta "${folderName}" deslinkada de ${selectedStudent.fullName}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleTransferFolderFromSelected = async (folderName: string, targetStudentId: string) => {
    if (!selectedStudent || !targetStudentId) return;
    const toStu = activeStudents.find((s) => s.id === targetStudentId);
    if (!toStu) return;
    const fDoc = activeFolders.find((f) => f.name.toLowerCase() === folderName.toLowerCase()) || null;
    const fMats = activeMaterials.filter((m) => (m.folder || 'Geral') === folderName);
    const fLinks = activeLinks.filter((l) => (l.folder || l.collectionName || 'Geral') === folderName);
    setBusyId(`stu-fld-${folderName}`);
    try {
      await transferItemToStudent(
        {
          kind: 'folder',
          folderDoc: fDoc,
          folderMaterials: fMats,
          folderLinks: fLinks,
          fromEmail: selectedStudent.studentEmail || selectedStudent.email,
          toStudent: toStu,
        },
        role
      );
      notify('success', `Pasta "${folderName}" transferida para ${toStu.fullName}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickAssignToStudent = async () => {
    if (!firebaseUser || !selectedStudent || !quickAssignId) return;
    setAssigningQuick(true);
    const stuEmail = normalizeEmail(selectedStudent.studentEmail || selectedStudent.email);
    try {
      if (quickAssignKind === 'folder') {
        const fName = quickAssignId;
        let fDoc: MaterialFolderRecord | undefined = activeFolders.find(
          (f) => f.name.toLowerCase() === fName.toLowerCase()
        );
        if (!fDoc) {
          const newId = await createMaterialFolder(
            firebaseUser.uid,
            { name: fName, description: `Pasta compartilhada com ${selectedStudent.fullName}.`, color: '#7c3aed' },
            role
          );
          fDoc = { id: newId, teacherId: firebaseUser.uid, name: fName, color: '#7c3aed', deleted: false };
        }
        const fMats = activeMaterials.filter((m) => (m.folder || 'Geral') === fName);
        const fLinks = activeLinks.filter((l) => (l.folder || l.collectionName || 'Geral') === fName);
        await shareFolderWithRecipients(
          firebaseUser.uid,
          {
            senderName: profile?.displayName || 'Teacher',
            folder: fDoc,
            folderMaterials: fMats,
            folderLinks: fLinks,
            recipients: [{ id: selectedStudent.id, fullName: selectedStudent.fullName, email: stuEmail }],
            sentDate: new Date().toISOString().slice(0, 10),
            existingTrackings: materialTrackings,
          },
          role
        );
        notify('success', `Pasta "${fName}" vinculada a ${selectedStudent.fullName}`);
      } else if (quickAssignKind === 'material') {
        const mat = activeMaterials.find((m) => m.id === quickAssignId);
        if (mat) {
          await dispatchMaterialAssignment(
            firebaseUser.uid,
            {
              senderName: profile?.displayName || 'Teacher',
              material: mat,
              targetType: 'student',
              targetName: selectedStudent.fullName,
              studentEmails: [stuEmail],
              recipients: [{ id: selectedStudent.id, fullName: selectedStudent.fullName, email: stuEmail }],
              studentIdsToAppend: [selectedStudent.id],
              existingTrackings: materialTrackings,
            },
            role
          );
          notify('success', `Material "${mat.title}" vinculado a ${selectedStudent.fullName}`);
        }
      } else if (quickAssignKind === 'link') {
        const lnk = activeLinks.find((l) => l.id === quickAssignId);
        if (lnk) {
          const nextEmails = Array.from(new Set([...(lnk.studentEmails || []).map(normalizeEmail), stuEmail]));
          await updateResourceLink(
            lnk.id,
            {
              studentEmails: nextEmails,
              targetLabel:
                nextEmails.length === 1 ? `Aluno: ${selectedStudent.fullName}` : `${nextEmails.length} aluno(s) autorizado(s)`,
            },
            role
          );
          notify('success', `Link "${lnk.title}" vinculado a ${selectedStudent.fullName}`);
        }
      }
      setQuickAssignId('');
    } catch {
      notify('error', 'Erro ao vincular item ao aluno');
    } finally {
      setAssigningQuick(false);
    }
  };

  const buildStudentWhatsAppDeliveryMessage = () => {
    if (!selectedStudent) return '';
    const portalUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const lines: string[] = [
      `Olá ${selectedStudent.fullName}! 📚`,
      `Seus conteúdos autorizados já estão disponíveis no Portal do Aluno (${portalUrl}):`,
      '',
    ];
    if (studentDelivery.folders.length > 0) {
      lines.push(`📁 Pastas liberadas: ${studentDelivery.folders.join(', ')}`);
    }
    if (studentDelivery.materials.length > 0) {
      lines.push(`📄 Materiais (${studentDelivery.materials.length}):`);
      studentDelivery.materials.slice(0, 8).forEach((m) => lines.push(`  • ${m.title} (${m.fileType})`));
    }
    if (studentDelivery.links.length > 0) {
      lines.push(`🔗 Links (${studentDelivery.links.length}):`);
      studentDelivery.links.slice(0, 8).forEach((l) => lines.push(`  • ${l.title}: ${l.url}`));
    }
    lines.push('', `Login: ${selectedStudent.studentEmail || selectedStudent.email}`);
    lines.push('Ao concluir seus estudos, clique em "Marcar Realizado" no seu painel!');
    return lines.join('\n');
  };

  return (
    <div className="space-y-6">
      {/* ==================== SECTION 1: AUTOMATIC ERROR & MISMATCH DETECTOR ==================== */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              {auditIssues.length > 0 ? (
                <ShieldAlert className="w-5 h-5 text-rose-500" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
              )}
              Detector Automático de Erros & Cruzamentos ({auditIssues.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Identifica automaticamente quando um aluno está vendo a pasta ou material de outro aluno, links públicos antigos ou e-mails órfãos.
            </p>
          </div>
          {auditIssues.length > 0 && (
            <button
              onClick={handleFixAllDetected}
              disabled={fixingAll}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold shrink-0"
            >
              <Wand2 className="w-4 h-4" />
              {fixingAll ? 'Corrigindo tudo...' : `Corrigir Todos (${auditIssues.length})`}
            </button>
          )}
        </div>

        {/* Severity summary filter pills */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            onClick={() => setIssueFilter(issueFilter === 'critical' ? 'all' : 'critical')}
            className={`p-3.5 rounded-xl border text-left transition-all ${
              issueFilter === 'critical'
                ? 'border-rose-500 bg-rose-500/15'
                : 'border-rose-500/25 bg-rose-500/5'
            }`}
          >
            <p className="text-[11px] font-bold uppercase text-rose-500">Pasta / Item de Outro Aluno</p>
            <p className="font-display text-2xl font-extrabold text-rose-500 tabular-nums mt-0.5">{criticalCount}</p>
          </button>
          <button
            onClick={() => setIssueFilter(issueFilter === 'warning' ? 'all' : 'warning')}
            className={`p-3.5 rounded-xl border text-left transition-all ${
              issueFilter === 'warning'
                ? 'border-amber-500 bg-amber-500/15'
                : 'border-amber-500/25 bg-amber-500/5'
            }`}
          >
            <p className="text-[11px] font-bold uppercase text-amber-500">Links Públicos Antigos</p>
            <p className="font-display text-2xl font-extrabold text-amber-500 tabular-nums mt-0.5">{warningCount}</p>
          </button>
          <button
            onClick={() => setIssueFilter(issueFilter === 'info' ? 'all' : 'info')}
            className={`p-3.5 rounded-xl border text-left transition-all ${
              issueFilter === 'info'
                ? 'border-sky-500 bg-sky-500/15'
                : 'border-sky-500/25 bg-sky-500/5'
            }`}
          >
            <p className="text-[11px] font-bold uppercase text-sky-500">E-mails Órfãos / Antigos</p>
            <p className="font-display text-2xl font-extrabold text-sky-500 tabular-nums mt-0.5">{infoCount}</p>
          </button>
        </div>

        {filteredIssues.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 flex items-center gap-3 text-emerald-700 dark:text-emerald-300 text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            Nenhum erro de cruzamento ou acesso indevido encontrado! Cada aluno está vendo apenas o que foi autorizado.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {filteredIssues.map((issue) => {
              const isBusy = busyId === issue.id;
              const matObj = issue.resourceKind === 'material' ? activeMaterials.find((m) => m.id === issue.resourceId) : undefined;
              const lnkObj = issue.resourceKind === 'link' ? activeLinks.find((l) => l.id === issue.resourceId) : undefined;
              return (
                <div
                  key={issue.id}
                  className="p-4 bg-white dark:bg-[#151B35] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                          issue.severity === 'critical'
                            ? 'bg-rose-500/15 text-rose-500'
                            : issue.severity === 'warning'
                              ? 'bg-amber-500/15 text-amber-500'
                              : 'bg-sky-500/15 text-sky-500'
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3" />
                        {issue.kind === 'cross_student_mismatch'
                          ? 'Aluno Cruzado'
                          : issue.kind === 'legacy_broadcast'
                            ? 'Público Antigo'
                            : 'E-mail Órfão'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#1B2242] text-[10px] font-bold uppercase text-slate-500">
                        {issue.resourceKind === 'folder' ? 'Pasta' : issue.resourceKind === 'material' ? 'Material' : 'Link'}
                      </span>
                      <p className="text-sm font-bold truncate">{issue.resourceTitle}</p>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{issue.reason}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {issue.suggestedStudent && issue.wrongStudentEmail && (
                      <button
                        disabled={isBusy}
                        onClick={() => handleTransferIssue(issue, issue.suggestedStudent!)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                        title={`Remover de ${issue.wrongStudentName} e autorizar para ${issue.suggestedStudent.fullName}`}
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" /> Transferir p/ {issue.suggestedStudent.fullName.split(' ')[0]}
                      </button>
                    )}

                    <button
                      disabled={isBusy}
                      onClick={() => handleUnlinkIssue(issue)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-300 text-xs font-semibold"
                      title="Remover somente este vínculo incorreto"
                    >
                      <Unlink className="w-3.5 h-3.5" />{' '}
                      {issue.wrongStudentName
                        ? `Deslinkar de ${issue.wrongStudentName.split(' ')[0]}`
                        : 'Restringir'}
                    </button>

                    <button
                      disabled={isBusy}
                      onClick={() => handleMakePrivateIssue(issue)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-slate-400 text-xs font-semibold"
                      title="Revogar acesso de todos os alunos (Privado)"
                    >
                      <Lock className="w-3.5 h-3.5" /> Privado
                    </button>

                    <button
                      disabled={isBusy}
                      onClick={() => {
                        if (issue.resourceKind === 'folder') onManageFolderPermissions(issue.folderName);
                        else if (matObj) onEditMaterial(matObj);
                        else if (lnkObj) onEditLink(lnkObj);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-500/15 text-blue-500 hover:bg-blue-500/25 text-xs font-semibold"
                      title="Editar permissões e detalhes"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Editar
                    </button>

                    <button
                      disabled={isBusy}
                      onClick={() => handleTrashIssue(issue)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                      title="Mover para Lixeira"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ==================== SECTION 2: PER-STUDENT LOGISTICS INSPECTOR ==================== */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131830] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Users className="w-5 h-5 text-violet-500" /> Logística por Aluno — O que cada aluno recebe agora
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspecione exatamente as pastas, materiais e links visíveis no portal de cada aluno, deslinke erros, transfira ou vincule novos conteúdos na hora.
            </p>
          </div>

          {selectedStudent && (
            <a
              href={buildWhatsAppUrl(
                selectedStudent.whatsapp || selectedStudent.phone,
                buildStudentWhatsAppDeliveryMessage()
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <Share2 className="w-3.5 h-3.5" /> Enviar Resumo no WhatsApp
            </a>
          )}
        </div>

        {/* Student Selector Chips */}
        <div className="flex flex-wrap gap-2">
          {activeStudents.map((stu) => {
            const em = normalizeEmail(stu.studentEmail || stu.email);
            const active = selectedStudent?.id === stu.id;
            const errCount = issueCountByStudentEmail.get(em) || 0;
            return (
              <button
                key={stu.id}
                onClick={() => setSelectedStudentId(stu.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-slate-50 dark:bg-[#19203E] border-slate-200 dark:border-slate-700 hover:border-violet-400'
                }`}
              >
                <span>{stu.fullName}</span>
                {errCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      active ? 'bg-rose-500 text-white' : 'bg-rose-500/20 text-rose-500'
                    }`}
                  >
                    {errCount} erro(s)
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {selectedStudent && (
          <div className="space-y-5">
            {/* Quick Assign Bar for this student */}
            <div className="p-4 rounded-xl bg-violet-500/5 border border-violet-500/25 flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-bold text-violet-600 dark:text-violet-300">
                Liberar para {selectedStudent.fullName.split(' ')[0]}:
              </span>
              <select
                value={quickAssignKind}
                onChange={(e) => {
                  setQuickAssignKind(e.target.value as 'folder' | 'material' | 'link');
                  setQuickAssignId('');
                }}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700 font-semibold"
              >
                <option value="folder">Pasta inteira</option>
                <option value="material">Material / HTML</option>
                <option value="link">Link específico</option>
              </select>

              <select
                value={quickAssignId}
                onChange={(e) => setQuickAssignId(e.target.value)}
                className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#1B2242] border border-slate-200 dark:border-slate-700"
              >
                <option value="">Escolha o conteúdo para vincular...</option>
                {quickAssignKind === 'folder' &&
                  allFolderNames.map((fn) => (
                    <option key={fn} value={fn}>
                      📁 {fn}
                    </option>
                  ))}
                {quickAssignKind === 'material' &&
                  activeMaterials.map((m) => (
                    <option key={m.id} value={m.id}>
                      📄 {m.title} (Pasta: {m.folder || 'Geral'})
                    </option>
                  ))}
                {quickAssignKind === 'link' &&
                  activeLinks.map((l) => (
                    <option key={l.id} value={l.id}>
                      🔗 {l.title} (Pasta: {l.folder || l.collectionName || 'Geral'})
                    </option>
                  ))}
              </select>

              <button
                disabled={!quickAssignId || assigningQuick}
                onClick={handleQuickAssignToStudent}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> {assigningQuick ? 'Vinculando...' : 'Autorizar Agora'}
              </button>
            </div>

            {/* Folders currently visible to this student */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Pastas visíveis para {selectedStudent.fullName} ({studentDelivery.folders.length})
              </h3>
              {studentDelivery.folders.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">Nenhuma pasta autorizada para este aluno.</p>
              ) : (
                <div className="space-y-2">
                  {studentDelivery.folders.map((fname) => {
                    const namedOwner = detectNamedStudentInLabel(fname, activeStudents);
                    const isWrongOwner =
                      namedOwner &&
                      normalizeEmail(namedOwner.studentEmail || namedOwner.email) !==
                        normalizeEmail(selectedStudent.studentEmail || selectedStudent.email);
                    const fMatCount = studentDelivery.materials.filter((m) => (m.folder || 'Geral') === fname).length;
                    const fLnkCount = studentDelivery.links.filter(
                      (l) => (l.folder || l.collectionName || 'Geral') === fname
                    ).length;
                    const transferKey = `fld-${fname}`;
                    const pickedTarget = transferTargets[transferKey] || (isWrongOwner && namedOwner ? namedOwner.id : '');

                    return (
                      <div
                        key={fname}
                        className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                          isWrongOwner
                            ? 'border-rose-500/40 bg-rose-500/5'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19203E]'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Folder className={`w-4 h-4 ${isWrongOwner ? 'text-rose-500' : 'text-violet-500'}`} />
                            <span className="text-sm font-bold">{fname}</span>
                            {isWrongOwner && namedOwner && (
                              <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-500 text-[10px] font-bold">
                                ⚠️ Nome de {namedOwner.fullName}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {fMatCount} arquivo(s) · {fLnkCount} link(s) aparecendo para {selectedStudent.fullName}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={pickedTarget}
                            onChange={(e) => setTransferTargets((prev) => ({ ...prev, [transferKey]: e.target.value }))}
                            className="px-2 py-1 text-[11px] rounded-lg bg-white dark:bg-[#131830] border border-slate-200 dark:border-slate-700"
                          >
                            <option value="">Transferir p/...</option>
                            {activeStudents
                              .filter((s) => s.id !== selectedStudent.id)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.fullName}
                                </option>
                              ))}
                          </select>
                          <button
                            disabled={!pickedTarget || busyId === `stu-fld-${fname}`}
                            onClick={() => handleTransferFolderFromSelected(fname, pickedTarget)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 disabled:opacity-40 text-white text-[11px] font-semibold"
                          >
                            <ArrowRightLeft className="w-3 h-3" /> Transferir
                          </button>
                          <button
                            disabled={busyId === `stu-fld-${fname}`}
                            onClick={() => handleUnlinkFolderFromSelected(fname)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-semibold"
                          >
                            <Unlink className="w-3 h-3" /> Deslinkar Pasta
                          </button>
                          <button
                            onClick={() => onManageFolderPermissions(fname)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-500 text-[11px] font-semibold"
                          >
                            <Edit3 className="w-3 h-3" /> Permissões
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Individual Materials & Links visible to this student */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Materials */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Materiais & HTML ({studentDelivery.materials.length})
                </h3>
                {studentDelivery.materials.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">Nenhum arquivo ou HTML liberado.</p>
                ) : (
                  <div className="space-y-2">
                    {studentDelivery.materials.map((m) => (
                      <div
                        key={m.id}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-[#19203E] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                            <span className="truncate">{m.title}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            Pasta: {m.folder || 'Geral'} · {m.fileType}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => onEditMaterial(m)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                            title="Editar permissões"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={async () => {
                              await revokeStudentFromMaterial(
                                m,
                                selectedStudent.studentEmail || selectedStudent.email,
                                selectedStudent.id,
                                role
                              );
                              notify('info', `Material "${m.title}" deslinkado de ${selectedStudent.fullName}`);
                            }}
                            className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1"
                            title="Deslinkar deste aluno"
                          >
                            <Unlink className="w-3 h-3" /> Deslinkar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Links */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Links de Estudo ({studentDelivery.links.length})
                </h3>
                {studentDelivery.links.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">Nenhum link liberado.</p>
                ) : (
                  <div className="space-y-2">
                    {studentDelivery.links.map((lnk) => {
                      const folderLabel = lnk.folder || lnk.collectionName || 'Geral';
                      const namedOwner = detectNamedStudentInLabel(folderLabel, activeStudents);
                      const mismatch =
                        namedOwner &&
                        normalizeEmail(namedOwner.studentEmail || namedOwner.email) !==
                          normalizeEmail(selectedStudent.studentEmail || selectedStudent.email);
                      return (
                        <div
                          key={lnk.id}
                          className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                            mismatch
                              ? 'border-rose-500/40 bg-rose-500/5'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#19203E]'
                          }`}
                        >
                          <div className="min-w-0">
                            <a
                              href={lnk.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 max-w-full"
                            >
                              <Link2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{lnk.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            <p className="text-[11px] text-slate-500 truncate">
                              Pasta: {folderLabel} · {lnk.category}
                              {mismatch && namedOwner ? ` · ⚠️ Pasta de ${namedOwner.fullName}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => onEditLink(lnk)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-blue-500"
                              title="Editar link e permissões"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={async () => {
                                await revokeStudentFromLink(
                                  lnk,
                                  selectedStudent.studentEmail || selectedStudent.email,
                                  role
                                );
                                notify('info', `Link "${lnk.title}" deslinkado de ${selectedStudent.fullName}`);
                              }}
                              className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1"
                              title="Deslinkar deste aluno"
                            >
                              <Unlink className="w-3 h-3" /> Deslinkar
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
