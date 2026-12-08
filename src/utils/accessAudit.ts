import {
  ClassRoom,
  MaterialFolderRecord,
  MaterialRecord,
  ResourceLink,
  StudentRecord,
} from '../types/lms';
import { normalizeEmail } from './security';

export type AccessIssueSeverity = 'critical' | 'warning' | 'info';

export type AccessIssueKind =
  | 'cross_student_mismatch'
  | 'legacy_broadcast'
  | 'orphan_email';

export interface AccessAuditIssue {
  id: string;
  severity: AccessIssueSeverity;
  kind: AccessIssueKind;
  resourceKind: 'folder' | 'material' | 'link';
  resourceId: string;
  resourceTitle: string;
  folderName: string;
  /** The student currently receiving the item in error (if applicable) */
  wrongStudentEmail?: string;
  wrongStudentName?: string;
  /** Suggested correct student based on folder/item name match */
  suggestedStudent?: StudentRecord;
  /** Extra context shown to the teacher */
  reason: string;
  /** All emails currently attached to this item */
  currentEmails: string[];
}

function normalizeTextForMatch(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const IGNORED_NAME_TOKENS = new Set([
  'aula',
  'aulas',
  'curso',
  'turma',
  'geral',
  'pasta',
  'link',
  'links',
  'material',
  'materiais',
  'nivel',
  'ingles',
  'english',
  'listening',
  'speaking',
  'reading',
  'writing',
  'grammar',
  'vocabulario',
  'direito',
  'oab',
  'prova',
  'simulado',
  'video',
  'audio',
  'pdf',
  'html',
  'de',
  'da',
  'do',
  'dos',
  'das',
  'para',
  'com',
]);

/**
 * Checks whether a folder name or item title explicitly names a specific student
 * (e.g. folder "Emanuelle" or "Arielton" or "Marcelo A1").
 */
export function detectNamedStudentInLabel(
  label: string,
  activeStudents: StudentRecord[]
): StudentRecord | null {
  const normLabel = normalizeTextForMatch(label);
  if (!normLabel || normLabel.length < 3) return null;
  const labelTokens = new Set(normLabel.split(' ').filter((t) => t.length >= 3 && !IGNORED_NAME_TOKENS.has(t)));
  if (labelTokens.size === 0) return null;

  let bestMatch: { student: StudentRecord; score: number } | null = null;

  for (const stu of activeStudents) {
    const normFull = normalizeTextForMatch(stu.fullName);
    if (!normFull || normFull.length < 3) continue;

    // Exact match on full name
    if (normLabel === normFull) {
      return stu;
    }

    const stuTokens = normFull.split(' ').filter((t) => t.length >= 3 && !IGNORED_NAME_TOKENS.has(t));
    if (stuTokens.length === 0) continue;

    const firstName = stuTokens[0];
    // Full name contained as phrase
    if (normLabel.includes(normFull) && normFull.length >= 4) {
      const score = 100 + normFull.length;
      if (!bestMatch || score > bestMatch.score) bestMatch = { student: stu, score };
      continue;
    }

    // First name exact token match (only if unique among students to avoid false positives)
    if (labelTokens.has(firstName) && firstName.length >= 4) {
      const duplicates = activeStudents.filter((other) => {
        const otherFirst = normalizeTextForMatch(other.fullName).split(' ')[0];
        return otherFirst === firstName;
      });
      if (duplicates.length === 1) {
        const score = 60 + firstName.length;
        if (!bestMatch || score > bestMatch.score) bestMatch = { student: stu, score };
      }
    }
  }

  return bestMatch ? bestMatch.student : null;
}

export function runAccessAudit(params: {
  students: StudentRecord[];
  classes: ClassRoom[];
  folders: MaterialFolderRecord[];
  materials: MaterialRecord[];
  links: ResourceLink[];
}): AccessAuditIssue[] {
  const activeStudents = params.students.filter((s) => !s.deleted);
  const activeClasses = params.classes.filter((c) => !c.deleted);
  const activeFolders = params.folders.filter((f) => !f.deleted);
  const activeMaterials = params.materials.filter((m) => !m.deleted && m.status === 'active');
  const activeLinks = params.links.filter((l) => !l.deleted && l.status === 'active');

  const emailToStudent = new Map<string, StudentRecord>();
  for (const s of activeStudents) {
    const e1 = normalizeEmail(s.studentEmail || s.email);
    const e2 = normalizeEmail(s.email);
    if (e1) emailToStudent.set(e1, s);
    if (e2) emailToStudent.set(e2, s);
  }

  // Helper to check if a class explicitly has BOTH the named student and the recipient student
  const shareSameAssignedClass = (
    assignedClassIds: string[],
    emailA: string,
    emailB: string
  ): boolean => {
    if (!assignedClassIds || assignedClassIds.length === 0) return false;
    return activeClasses.some((c) => {
      if (!assignedClassIds.includes(c.id)) return false;
      const clsEmails = (c.studentEmails || []).map(normalizeEmail);
      return clsEmails.includes(emailA) && clsEmails.includes(emailB);
    });
  };

  const issues: AccessAuditIssue[] = [];
  const seenKeys = new Set<string>();

  const pushIssue = (issue: AccessAuditIssue) => {
    if (seenKeys.has(issue.id)) return;
    seenKeys.add(issue.id);
    issues.push(issue);
  };

  // 1. Audit persisted folders
  for (const f of activeFolders) {
    const emails = Array.from(new Set((f.sharedStudentEmails || []).map(normalizeEmail).filter(Boolean)));
    if (emails.length === 0) continue;

    const namedOwner = detectNamedStudentInLabel(f.name, activeStudents);
    const namedOwnerEmail = namedOwner ? normalizeEmail(namedOwner.studentEmail || namedOwner.email) : '';

    for (const em of emails) {
      const stu = emailToStudent.get(em);
      if (!stu) {
        pushIssue({
          id: `orphan-folder-${f.id}-${em}`,
          severity: 'info',
          kind: 'orphan_email',
          resourceKind: 'folder',
          resourceId: f.id,
          resourceTitle: `Pasta: ${f.name}`,
          folderName: f.name,
          wrongStudentEmail: em,
          wrongStudentName: em,
          reason: `O e-mail "${em}" está na pasta "${f.name}", mas não pertence a nenhum aluno ativo.`,
          currentEmails: emails,
        });
        continue;
      }

      if (namedOwner && namedOwnerEmail && em !== namedOwnerEmail) {
        if (!shareSameAssignedClass(f.sharedClassIds || [], em, namedOwnerEmail)) {
          pushIssue({
            id: `mismatch-folder-${f.id}-${em}`,
            severity: 'critical',
            kind: 'cross_student_mismatch',
            resourceKind: 'folder',
            resourceId: f.id,
            resourceTitle: `Pasta: ${f.name}`,
            folderName: f.name,
            wrongStudentEmail: em,
            wrongStudentName: stu.fullName,
            suggestedStudent: namedOwner,
            reason: `A pasta "${f.name}" tem o nome de ${namedOwner.fullName}, mas está liberada para ${stu.fullName} (${em}).`,
            currentEmails: emails,
          });
        }
      }
    }
  }

  // 2. Audit materials
  for (const m of activeMaterials) {
    const emails = Array.from(new Set((m.studentEmails || []).map(normalizeEmail).filter(Boolean)));
    if (emails.length === 0) continue;

    const folderName = m.folder || 'Geral';
    const namedOwner =
      detectNamedStudentInLabel(folderName, activeStudents) ||
      detectNamedStudentInLabel(m.title, activeStudents);
    const namedOwnerEmail = namedOwner ? normalizeEmail(namedOwner.studentEmail || namedOwner.email) : '';

    for (const em of emails) {
      const stu = emailToStudent.get(em);
      if (!stu) {
        pushIssue({
          id: `orphan-material-${m.id}-${em}`,
          severity: 'info',
          kind: 'orphan_email',
          resourceKind: 'material',
          resourceId: m.id,
          resourceTitle: m.title,
          folderName,
          wrongStudentEmail: em,
          wrongStudentName: em,
          reason: `O e-mail "${em}" está autorizado em "${m.title}", mas não pertence a nenhum aluno ativo.`,
          currentEmails: emails,
        });
        continue;
      }

      if (namedOwner && namedOwnerEmail && em !== namedOwnerEmail) {
        if (!shareSameAssignedClass(m.assignedClassIds || [], em, namedOwnerEmail)) {
          pushIssue({
            id: `mismatch-material-${m.id}-${em}`,
            severity: 'critical',
            kind: 'cross_student_mismatch',
            resourceKind: 'material',
            resourceId: m.id,
            resourceTitle: m.title,
            folderName,
            wrongStudentEmail: em,
            wrongStudentName: stu.fullName,
            suggestedStudent: namedOwner,
            reason: `O material "${m.title}" (pasta "${folderName}") parece pertencer a ${namedOwner.fullName}, mas aparece no portal de ${stu.fullName}.`,
            currentEmails: emails,
          });
        }
      }
    }
  }

  // 3. Audit links
  for (const lnk of activeLinks) {
    const emails = Array.from(new Set((lnk.studentEmails || []).map(normalizeEmail).filter(Boolean)));
    if (emails.length === 0) continue;

    const folderName = lnk.folder || lnk.collectionName || 'Geral';
    const clsIds = lnk.assignedClassIds?.length ? lnk.assignedClassIds : lnk.classId ? [lnk.classId] : [];
    const namedOwner =
      detectNamedStudentInLabel(folderName, activeStudents) ||
      detectNamedStudentInLabel(lnk.title, activeStudents);
    const namedOwnerEmail = namedOwner ? normalizeEmail(namedOwner.studentEmail || namedOwner.email) : '';

    // Check legacy broadcast without class
    if (
      clsIds.length === 0 &&
      (lnk.targetLabel === 'Todos os alunos' || (!lnk.targetLabel && emails.length >= 2))
    ) {
      pushIssue({
        id: `broadcast-link-${lnk.id}`,
        severity: 'warning',
        kind: 'legacy_broadcast',
        resourceKind: 'link',
        resourceId: lnk.id,
        resourceTitle: lnk.title,
        folderName,
        reason: `O link "${lnk.title}" (pasta "${folderName}") foi salvo como público para ${emails.length} aluno(s) sem turma específica.`,
        currentEmails: emails,
      });
    }

    for (const em of emails) {
      const stu = emailToStudent.get(em);
      if (!stu) {
        pushIssue({
          id: `orphan-link-${lnk.id}-${em}`,
          severity: 'info',
          kind: 'orphan_email',
          resourceKind: 'link',
          resourceId: lnk.id,
          resourceTitle: lnk.title,
          folderName,
          wrongStudentEmail: em,
          wrongStudentName: em,
          reason: `O e-mail "${em}" está autorizado no link "${lnk.title}", mas não pertence a nenhum aluno ativo.`,
          currentEmails: emails,
        });
        continue;
      }

      if (namedOwner && namedOwnerEmail && em !== namedOwnerEmail) {
        if (!shareSameAssignedClass(clsIds, em, namedOwnerEmail)) {
          pushIssue({
            id: `mismatch-link-${lnk.id}-${em}`,
            severity: 'critical',
            kind: 'cross_student_mismatch',
            resourceKind: 'link',
            resourceId: lnk.id,
            resourceTitle: lnk.title,
            folderName,
            wrongStudentEmail: em,
            wrongStudentName: stu.fullName,
            suggestedStudent: namedOwner,
            reason: `O link "${lnk.title}" está na pasta "${folderName}" (nome de ${namedOwner.fullName}), mas aparece para ${stu.fullName} (${em}).`,
            currentEmails: emails,
          });
        }
      }
    }
  }

  const severityOrder: Record<AccessIssueSeverity, number> = { critical: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
}
