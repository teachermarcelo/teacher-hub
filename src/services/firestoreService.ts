import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
import {
  ActivityRecord,
  AppSettingRecord,
  ClassRoom,
  DailyTask,
  FinancialRecord,
  LessonRecord,
  MaterialAssignment,
  MaterialFolderRecord,
  MaterialRecord,
  MaterialTrackingRecord,
  MaterialTrackingStatus,
  MessageRecord,
  NotificationRecord,
  ResourceLink,
  StudentRecord,
  SubmissionRecord,
  SubscriptionRecord,
  UserProfile,
  UserRole,
} from '../types/lms';
import {
  buildDeterministicTrackingId,
  clampString,
  generateSafeId,
  normalizeEmail,
  sanitizeHtmlForSandbox,
  sanitizeUrl,
} from '../utils/security';

export async function logAudit(
  action: string,
  entityType: string,
  details: string,
  entityId?: string,
  role: UserRole = 'teacher'
) {
  const user = auth.currentUser;
  if (!user || !user.email) return;
  const id = generateSafeId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      actorUid: user.uid,
      actorEmail: normalizeEmail(user.email),
      actorRole: role,
      action: clampString(action, 120),
      entityType: clampString(entityType, 60),
      entityId: clampString(entityId || '', 128),
      details: clampString(details, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log skipped:', err);
  }
}

export async function createNotification(payload: {
  teacherId: string;
  recipientEmail: string;
  type: NotificationRecord['type'];
  title: string;
  message: string;
  linkView?: string;
}) {
  const id = generateSafeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      teacherId: clampString(payload.teacherId, 128),
      recipientEmail: normalizeEmail(payload.recipientEmail),
      type: payload.type,
      title: clampString(payload.title, 140),
      message: clampString(payload.message, 500),
      read: false,
      linkView: clampString(payload.linkView || 'dashboard', 60),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(id: string) {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
  }
}

// ==================== PROFILES / USERS (ADMIN) ====================
export async function createProfileRecord(
  uid: string,
  data: Omit<UserProfile, 'id' | 'createdAt' | 'updatedAt'>
) {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  try {
    await setDoc(doc(db, 'profiles', safeUid), {
      uid: safeUid,
      displayName: clampString(data.displayName || 'Usuário', 120),
      email: normalizeEmail(data.email),
      photoUrl: clampString(data.photoUrl || '', 500),
      role: data.role,
      status: data.status,
      plan: data.plan,
      phone: clampString(data.phone || '', 40),
      storageUsedMb: Number(data.storageUsedMb || 0),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `profiles/${safeUid}`);
  }
}

export async function updateProfileRecord(
  uid: string,
  patch: Partial<Omit<UserProfile, 'id' | 'uid' | 'createdAt' | 'updatedAt'>>
) {
  const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.displayName !== undefined) cleanPatch.displayName = clampString(patch.displayName, 120);
  if (patch.email !== undefined) cleanPatch.email = normalizeEmail(patch.email);
  if (patch.photoUrl !== undefined) cleanPatch.photoUrl = clampString(patch.photoUrl, 500);
  if (patch.role !== undefined) cleanPatch.role = patch.role;
  if (patch.status !== undefined) cleanPatch.status = patch.status;
  if (patch.plan !== undefined) cleanPatch.plan = patch.plan;
  if (patch.phone !== undefined) cleanPatch.phone = clampString(patch.phone, 40);
  if (patch.storageUsedMb !== undefined) cleanPatch.storageUsedMb = Number(patch.storageUsedMb);
  try {
    await updateDoc(doc(db, 'profiles', uid), cleanPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `profiles/${uid}`);
  }
}

export async function deleteProfileRecord(uid: string) {
  try {
    await deleteDoc(doc(db, 'profiles', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `profiles/${uid}`);
  }
}

// ==================== STUDENTS ====================
export async function createStudent(
  teacherId: string,
  data: Omit<StudentRecord, 'id' | 'teacherId' | 'studentEmail' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
): Promise<string> {
  const id = generateSafeId('stu');
  const normEmail = normalizeEmail(data.email);
  try {
    await setDoc(doc(db, 'students', id), {
      teacherId,
      fullName: clampString(data.fullName, 120),
      photoUrl: clampString(data.photoUrl || '', 500),
      birthDate: clampString(data.birthDate || '', 20),
      email: normEmail,
      studentEmail: normEmail,
      phone: clampString(data.phone || '', 40),
      whatsapp: clampString(data.whatsapp || '', 40),
      address: clampString(data.address || '', 240),
      guardianName: clampString(data.guardianName || '', 120),
      guardianContact: clampString(data.guardianContact || '', 80),
      enrollmentDate: clampString(data.enrollmentDate || new Date().toISOString().slice(0, 10), 20),
      learningGoal: clampString(data.learningGoal || '', 300),
      cefrLevel: data.cefrLevel,
      course: clampString(data.course || 'General English', 120),
      classIds: (data.classIds || []).slice(0, 30),
      status: data.status || 'active',
      pedagogicalNotes: clampString(data.pedagogicalNotes || '', 2000),
      overallProgress: Math.min(100, Math.max(0, Number(data.overallProgress || 0))),
      attendanceRate: Math.min(100, Math.max(0, Number(data.attendanceRate ?? 100))),
      skills: data.skills || {
        listening: 70,
        speaking: 65,
        reading: 75,
        writing: 68,
        grammar: 72,
        vocabulary: 74,
        pronunciation: 66,
      },
      hasLoginAccount: Boolean(data.hasLoginAccount ?? false),
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_STUDENT', 'student', `Aluno cadastrado: ${data.fullName}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `students/${id}`);
  }
}

export async function updateStudent(
  id: string,
  patch: Partial<Omit<StudentRecord, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.fullName !== undefined) clean.fullName = clampString(patch.fullName, 120);
  if (patch.photoUrl !== undefined) clean.photoUrl = clampString(patch.photoUrl, 500);
  if (patch.birthDate !== undefined) clean.birthDate = clampString(patch.birthDate, 20);
  if (patch.email !== undefined) {
    const norm = normalizeEmail(patch.email);
    clean.email = norm;
    clean.studentEmail = norm;
  }
  if (patch.phone !== undefined) clean.phone = clampString(patch.phone, 40);
  if (patch.whatsapp !== undefined) clean.whatsapp = clampString(patch.whatsapp, 40);
  if (patch.address !== undefined) clean.address = clampString(patch.address, 240);
  if (patch.guardianName !== undefined) clean.guardianName = clampString(patch.guardianName, 120);
  if (patch.guardianContact !== undefined) clean.guardianContact = clampString(patch.guardianContact, 80);
  if (patch.enrollmentDate !== undefined) clean.enrollmentDate = clampString(patch.enrollmentDate, 20);
  if (patch.learningGoal !== undefined) clean.learningGoal = clampString(patch.learningGoal, 300);
  if (patch.cefrLevel !== undefined) clean.cefrLevel = patch.cefrLevel;
  if (patch.course !== undefined) clean.course = clampString(patch.course, 120);
  if (patch.classIds !== undefined) clean.classIds = patch.classIds.slice(0, 30);
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.pedagogicalNotes !== undefined) clean.pedagogicalNotes = clampString(patch.pedagogicalNotes, 2000);
  if (patch.overallProgress !== undefined) clean.overallProgress = Math.min(100, Math.max(0, Number(patch.overallProgress)));
  if (patch.attendanceRate !== undefined) clean.attendanceRate = Math.min(100, Math.max(0, Number(patch.attendanceRate)));
  if (patch.skills !== undefined) clean.skills = patch.skills;
  if (patch.hasLoginAccount !== undefined) clean.hasLoginAccount = Boolean(patch.hasLoginAccount);
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);

  try {
    await updateDoc(doc(db, 'students', id), clean);
    await logAudit('UPDATE_STUDENT', 'student', `Atualizou aluno ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${id}`);
  }
}

export async function permanentDeleteRecord(collectionName: string, id: string, role: UserRole = 'teacher') {
  try {
    await deleteDoc(doc(db, collectionName, id));
    await logAudit('PERMANENT_DELETE', collectionName, `Excluiu definitivamente ${collectionName}/${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${collectionName}/${id}`);
  }
}

// ==================== CLASSES / TURMAS ====================
export async function createClassRoom(
  teacherId: string,
  data: Omit<ClassRoom, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
): Promise<string> {
  const id = generateSafeId('cls');
  try {
    await setDoc(doc(db, 'classes', id), {
      teacherId,
      teacherName: clampString(data.teacherName || 'Professor', 120),
      name: clampString(data.name, 120),
      cefrLevel: data.cefrLevel,
      course: clampString(data.course || 'General English', 120),
      schedule: clampString(data.schedule || '', 160),
      startDate: clampString(data.startDate || '', 20),
      endDate: clampString(data.endDate || '', 20),
      description: clampString(data.description || '', 1000),
      coverTheme: data.coverTheme || 'london',
      studentIds: (data.studentIds || []).slice(0, 80),
      studentEmails: (data.studentEmails || []).map(normalizeEmail).slice(0, 80),
      progress: Math.min(100, Math.max(0, Number(data.progress || 0))),
      status: data.status || 'active',
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_CLASS', 'class', `Turma criada: ${data.name}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `classes/${id}`);
  }
}

export async function updateClassRoom(
  id: string,
  patch: Partial<Omit<ClassRoom, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.teacherName !== undefined) clean.teacherName = clampString(patch.teacherName, 120);
  if (patch.name !== undefined) clean.name = clampString(patch.name, 120);
  if (patch.cefrLevel !== undefined) clean.cefrLevel = patch.cefrLevel;
  if (patch.course !== undefined) clean.course = clampString(patch.course, 120);
  if (patch.schedule !== undefined) clean.schedule = clampString(patch.schedule, 160);
  if (patch.startDate !== undefined) clean.startDate = clampString(patch.startDate, 20);
  if (patch.endDate !== undefined) clean.endDate = clampString(patch.endDate, 20);
  if (patch.description !== undefined) clean.description = clampString(patch.description, 1000);
  if (patch.coverTheme !== undefined) clean.coverTheme = patch.coverTheme;
  if (patch.studentIds !== undefined) clean.studentIds = patch.studentIds.slice(0, 80);
  if (patch.studentEmails !== undefined) clean.studentEmails = patch.studentEmails.map(normalizeEmail).slice(0, 80);
  if (patch.progress !== undefined) clean.progress = Math.min(100, Math.max(0, Number(patch.progress)));
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);

  try {
    await updateDoc(doc(db, 'classes', id), clean);
    await logAudit('UPDATE_CLASS', 'class', `Turma atualizada ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `classes/${id}`);
  }
}

// ==================== LESSONS / AULAS ====================
export async function createLesson(
  teacherId: string,
  data: Omit<LessonRecord, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
): Promise<string> {
  const id = generateSafeId('les');
  try {
    await setDoc(doc(db, 'lessons', id), {
      teacherId,
      classId: clampString(data.classId || '', 128),
      className: clampString(data.className || '', 120),
      title: clampString(data.title, 160),
      date: clampString(data.date, 20),
      time: clampString(data.time, 10),
      durationMin: Math.min(480, Math.max(10, Number(data.durationMin || 60))),
      topic: clampString(data.topic || '', 300),
      meetingUrl: clampString(data.meetingUrl || '', 400),
      notes: clampString(data.notes || '', 2000),
      scheduleType: data.scheduleType || 'single',
      recurrenceDays: (data.recurrenceDays || []).slice(0, 7).map((d) => Number(d)),
      seriesId: clampString(data.seriesId || '', 128),
      materialIds: (data.materialIds || []).slice(0, 50),
      linkIds: (data.linkIds || []).slice(0, 50),
      activityIds: (data.activityIds || []).slice(0, 50),
      studentIds: (data.studentIds || []).slice(0, 80),
      studentNames: (data.studentNames || []).map((n) => clampString(n, 120)).slice(0, 80),
      studentEmails: (data.studentEmails || []).map(normalizeEmail).slice(0, 80),
      presentStudentIds: (data.presentStudentIds || []).slice(0, 80),
      status: data.status || 'scheduled',
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_LESSON', 'lesson', `Aula agendada: ${data.title}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `lessons/${id}`);
  }
}

export async function createRecurringLessons(
  teacherId: string,
  baseData: Omit<LessonRecord, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  recurrenceDays: number[],
  weeksCount: number,
  role: UserRole = 'teacher'
): Promise<string[]> {
  const days = recurrenceDays.length > 0 ? recurrenceDays : [new Date(`${baseData.date}T12:00:00`).getDay()];
  const totalWeeks = Math.min(24, Math.max(1, weeksCount));
  const seriesId = generateSafeId('ser');
  const startDate = new Date(`${baseData.date}T12:00:00`);
  const generatedDates: string[] = [];

  for (let offset = 0; offset < totalWeeks * 7; offset++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + offset);
    if (days.includes(d.getDay())) {
      generatedDates.push(d.toISOString().slice(0, 10));
    }
  }

  const finalDates = generatedDates.slice(0, 36);
  const createdIds: string[] = [];
  const batch = writeBatch(db);
  const now = serverTimestamp();

  for (let i = 0; i < finalDates.length; i++) {
    const id = generateSafeId('les');
    createdIds.push(id);
    batch.set(doc(db, 'lessons', id), {
      teacherId,
      classId: clampString(baseData.classId || '', 128),
      className: clampString(baseData.className || '', 120),
      title: clampString(
        finalDates.length > 1 ? `${baseData.title} (#${i + 1})` : baseData.title,
        160
      ),
      date: finalDates[i],
      time: clampString(baseData.time, 10),
      durationMin: Math.min(480, Math.max(10, Number(baseData.durationMin || 60))),
      topic: clampString(baseData.topic || '', 300),
      meetingUrl: clampString(baseData.meetingUrl || '', 400),
      notes: clampString(baseData.notes || '', 2000),
      scheduleType: 'weekly_fixed',
      recurrenceDays: days.slice(0, 7),
      seriesId,
      materialIds: (baseData.materialIds || []).slice(0, 50),
      linkIds: (baseData.linkIds || []).slice(0, 50),
      activityIds: (baseData.activityIds || []).slice(0, 50),
      studentIds: (baseData.studentIds || []).slice(0, 80),
      studentNames: (baseData.studentNames || []).map((n) => clampString(n, 120)).slice(0, 80),
      studentEmails: (baseData.studentEmails || []).map(normalizeEmail).slice(0, 80),
      presentStudentIds: [],
      status: baseData.status || 'scheduled',
      deleted: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    await logAudit(
      'CREATE_RECURRING_LESSONS',
      'lesson',
      `Criou série semanal fixa (${createdIds.length} aulas): ${baseData.title}`,
      seriesId,
      role
    );
    return createdIds;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `lessons/series_${seriesId}`);
  }
}

export async function updateLesson(
  id: string,
  patch: Partial<Omit<LessonRecord, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.classId !== undefined) clean.classId = clampString(patch.classId, 128);
  if (patch.className !== undefined) clean.className = clampString(patch.className, 120);
  if (patch.title !== undefined) clean.title = clampString(patch.title, 160);
  if (patch.date !== undefined) clean.date = clampString(patch.date, 20);
  if (patch.time !== undefined) clean.time = clampString(patch.time, 10);
  if (patch.durationMin !== undefined) clean.durationMin = Math.min(480, Math.max(10, Number(patch.durationMin)));
  if (patch.topic !== undefined) clean.topic = clampString(patch.topic, 300);
  if (patch.meetingUrl !== undefined) clean.meetingUrl = clampString(patch.meetingUrl, 400);
  if (patch.notes !== undefined) clean.notes = clampString(patch.notes, 2000);
  if (patch.scheduleType !== undefined) clean.scheduleType = patch.scheduleType;
  if (patch.recurrenceDays !== undefined) clean.recurrenceDays = patch.recurrenceDays.slice(0, 7).map((d) => Number(d));
  if (patch.seriesId !== undefined) clean.seriesId = clampString(patch.seriesId, 128);
  if (patch.materialIds !== undefined) clean.materialIds = patch.materialIds.slice(0, 50);
  if (patch.linkIds !== undefined) clean.linkIds = patch.linkIds.slice(0, 50);
  if (patch.activityIds !== undefined) clean.activityIds = patch.activityIds.slice(0, 50);
  if (patch.studentIds !== undefined) clean.studentIds = patch.studentIds.slice(0, 80);
  if (patch.studentNames !== undefined) clean.studentNames = patch.studentNames.map((n) => clampString(n, 120)).slice(0, 80);
  if (patch.studentEmails !== undefined) clean.studentEmails = patch.studentEmails.map(normalizeEmail).slice(0, 80);
  if (patch.presentStudentIds !== undefined) clean.presentStudentIds = patch.presentStudentIds.slice(0, 80);
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);

  try {
    await updateDoc(doc(db, 'lessons', id), clean);
    await logAudit('UPDATE_LESSON', 'lesson', `Aula atualizada ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lessons/${id}`);
  }
}

// ==================== MATERIALS & CLOUD STORAGE ====================
export async function uploadFileToStorage(
  file: File,
  folderPath: string
): Promise<{ storageUrl: string; inlinePreview: string }> {
  let storageUrl = '';
  let inlinePreview = '';

  // Try Firebase Storage first
  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageRef = ref(storage, `${folderPath}/${Date.now()}_${safeName}`);
    await uploadBytes(storageRef, file);
    storageUrl = await getDownloadURL(storageRef);
  } catch (err) {
    console.warn('Firebase Storage upload unavailable, falling back to inline preview for compatible small files:', err);
  }

  // Generate inline data URL preview for small images/text/PDF (< 180KB) if storageUrl is unavailable
  if (!storageUrl && file.size <= 180 * 1024) {
    inlinePreview = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result.slice(0, 249000) : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  return { storageUrl, inlinePreview };
}

export async function createMaterial(
  teacherId: string,
  data: Omit<MaterialRecord, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
): Promise<string> {
  const id = generateSafeId('mat');
  try {
    await setDoc(doc(db, 'materials', id), {
      teacherId,
      title: clampString(data.title, 160),
      description: clampString(data.description || '', 1000),
      fileName: clampString(data.fileName, 200),
      fileType: clampString(data.fileType.toUpperCase(), 20),
      fileSizeKb: Math.max(0, Number(data.fileSizeKb || 0)),
      folder: clampString(data.folder || 'Geral', 80),
      category: clampString(data.category || 'Apostila', 80),
      version: Math.max(1, Number(data.version || 1)),
      storageUrl: clampString(data.storageUrl || '', 1000),
      inlinePreview: clampString(data.inlinePreview || '', 249000),
      htmlContent: data.htmlContent ? sanitizeHtmlForSandbox(data.htmlContent).slice(0, 149000) : '',
      sentDate: clampString(data.sentDate || new Date().toISOString().slice(0, 10), 20),
      accessLevel: data.accessLevel || 'class',
      assignedClassIds: (data.assignedClassIds || []).slice(0, 50),
      assignedStudentIds: (data.assignedStudentIds || []).slice(0, 80),
      studentEmails: (data.studentEmails || []).map(normalizeEmail).slice(0, 80),
      status: data.status || 'active',
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_MATERIAL', 'material', `Material enviado: ${data.title}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `materials/${id}`);
  }
}

export async function updateMaterial(
  id: string,
  patch: Partial<Omit<MaterialRecord, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) clean.title = clampString(patch.title, 160);
  if (patch.description !== undefined) clean.description = clampString(patch.description, 1000);
  if (patch.fileName !== undefined) clean.fileName = clampString(patch.fileName, 200);
  if (patch.fileType !== undefined) clean.fileType = clampString(patch.fileType.toUpperCase(), 20);
  if (patch.fileSizeKb !== undefined) clean.fileSizeKb = Math.max(0, Number(patch.fileSizeKb));
  if (patch.folder !== undefined) clean.folder = clampString(patch.folder, 80);
  if (patch.category !== undefined) clean.category = clampString(patch.category, 80);
  if (patch.version !== undefined) clean.version = Math.max(1, Number(patch.version));
  if (patch.storageUrl !== undefined) clean.storageUrl = clampString(patch.storageUrl, 1000);
  if (patch.inlinePreview !== undefined) clean.inlinePreview = clampString(patch.inlinePreview, 249000);
  if (patch.htmlContent !== undefined) {
    clean.htmlContent = patch.htmlContent ? sanitizeHtmlForSandbox(patch.htmlContent).slice(0, 149000) : '';
  }
  if (patch.sentDate !== undefined) clean.sentDate = clampString(patch.sentDate, 20);
  if (patch.accessLevel !== undefined) clean.accessLevel = patch.accessLevel;
  if (patch.assignedClassIds !== undefined) clean.assignedClassIds = patch.assignedClassIds.slice(0, 50);
  if (patch.assignedStudentIds !== undefined) clean.assignedStudentIds = patch.assignedStudentIds.slice(0, 80);
  if (patch.studentEmails !== undefined) clean.studentEmails = patch.studentEmails.map(normalizeEmail).slice(0, 80);
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);

  try {
    await updateDoc(doc(db, 'materials', id), clean);
    await logAudit('UPDATE_MATERIAL', 'material', `Material atualizado ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `materials/${id}`);
  }
}

// ==================== MATERIAL FOLDERS ====================
export async function createMaterialFolder(
  teacherId: string,
  data: Omit<MaterialFolderRecord, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
): Promise<string> {
  const id = generateSafeId('fld');
  try {
    await setDoc(doc(db, 'folders', id), {
      teacherId,
      name: clampString(data.name, 80),
      description: clampString(data.description || '', 300),
      color: clampString(data.color || '#7c3aed', 30),
      sharedClassIds: (data.sharedClassIds || []).slice(0, 50),
      sharedStudentIds: (data.sharedStudentIds || []).slice(0, 80),
      sharedStudentEmails: (data.sharedStudentEmails || []).map(normalizeEmail).slice(0, 80),
      sentDate: clampString(data.sentDate || '', 20),
      dueDate: clampString(data.dueDate || '', 20),
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_FOLDER', 'folder', `Pasta criada: ${data.name}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `folders/${id}`);
  }
}

export async function updateMaterialFolder(
  id: string,
  patch: Partial<Omit<MaterialFolderRecord, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) clean.name = clampString(patch.name, 80);
  if (patch.description !== undefined) clean.description = clampString(patch.description, 300);
  if (patch.color !== undefined) clean.color = clampString(patch.color, 30);
  if (patch.sharedClassIds !== undefined) clean.sharedClassIds = patch.sharedClassIds.slice(0, 50);
  if (patch.sharedStudentIds !== undefined) clean.sharedStudentIds = patch.sharedStudentIds.slice(0, 80);
  if (patch.sharedStudentEmails !== undefined) {
    clean.sharedStudentEmails = patch.sharedStudentEmails.map(normalizeEmail).slice(0, 80);
  }
  if (patch.sentDate !== undefined) clean.sentDate = clampString(patch.sentDate, 20);
  if (patch.dueDate !== undefined) clean.dueDate = clampString(patch.dueDate, 20);
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);
  try {
    await updateDoc(doc(db, 'folders', id), clean);
    await logAudit('UPDATE_FOLDER', 'folder', `Pasta atualizada ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `folders/${id}`);
  }
}

// ==================== MATERIAL & FOLDER PROGRESS TRACKING ====================
export async function upsertMaterialTracking(
  teacherId: string,
  payload: {
    targetKind: 'material' | 'folder' | 'link';
    targetId: string;
    targetTitle: string;
    folderName?: string;
    classId?: string;
    className?: string;
    studentId?: string;
    studentName?: string;
    studentEmail: string;
    status?: MaterialTrackingStatus;
    sentDate?: string;
    dueDate?: string;
    teacherNotes?: string;
  },
  existingTracking?: MaterialTrackingRecord
): Promise<string> {
  const normEmail = normalizeEmail(payload.studentEmail);
  const id = existingTracking?.id || buildDeterministicTrackingId(payload.targetKind, payload.targetId, normEmail);
  const today = new Date().toISOString().slice(0, 10);

  try {
    if (existingTracking) {
      await updateDoc(doc(db, 'materialTrackings', id), {
        targetTitle: clampString(payload.targetTitle, 160),
        folderName: clampString(payload.folderName || existingTracking.folderName || '', 80),
        classId: clampString(payload.classId || existingTracking.classId || '', 128),
        className: clampString(payload.className || existingTracking.className || '', 120),
        studentName: clampString(payload.studentName || existingTracking.studentName || '', 120),
        sentDate: clampString(payload.sentDate || today, 20),
        dueDate: clampString(payload.dueDate ?? existingTracking.dueDate ?? '', 20),
        teacherNotes: clampString(payload.teacherNotes ?? existingTracking.teacherNotes ?? '', 2000),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'materialTrackings', id), {
        teacherId,
        targetKind: payload.targetKind,
        targetId: clampString(payload.targetId, 128),
        targetTitle: clampString(payload.targetTitle, 160),
        folderName: clampString(payload.folderName || '', 80),
        classId: clampString(payload.classId || '', 128),
        className: clampString(payload.className || '', 120),
        studentId: clampString(payload.studentId || '', 128),
        studentName: clampString(payload.studentName || '', 120),
        studentEmail: normEmail,
        status: payload.status || 'pending',
        sentDate: clampString(payload.sentDate || today, 20),
        dueDate: clampString(payload.dueDate || '', 20),
        openedAt: '',
        completedAt: '',
        resentCount: 0,
        teacherNotes: clampString(payload.teacherNotes || '', 2000),
        studentNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingTracking ? OperationType.UPDATE : OperationType.CREATE, `materialTrackings/${id}`);
  }
}

export async function recordStudentMaterialProgress(
  payload: {
    existingTracking?: MaterialTrackingRecord;
    teacherId: string;
    targetKind: 'material' | 'folder' | 'link';
    targetId: string;
    targetTitle: string;
    folderName?: string;
    studentId?: string;
    studentName?: string;
    studentEmail: string;
    status: 'in_progress' | 'completed';
    studentNote?: string;
  }
) {
  const normEmail = normalizeEmail(payload.studentEmail);
  const nowIso = new Date().toISOString();
  const id =
    payload.existingTracking?.id ||
    buildDeterministicTrackingId(payload.targetKind, payload.targetId, normEmail);

  try {
    if (payload.existingTracking) {
      const nextOpenedAt = payload.existingTracking.openedAt || nowIso;
      const nextCompletedAt =
        payload.status === 'completed'
          ? payload.existingTracking.completedAt || nowIso
          : payload.existingTracking.completedAt || '';
      await updateDoc(doc(db, 'materialTrackings', id), {
        status: payload.status,
        openedAt: nextOpenedAt,
        completedAt: nextCompletedAt,
        studentNote: clampString(payload.studentNote ?? payload.existingTracking.studentNote ?? '', 1000),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'materialTrackings', id), {
        teacherId: clampString(payload.teacherId, 128),
        targetKind: payload.targetKind,
        targetId: clampString(payload.targetId, 128),
        targetTitle: clampString(payload.targetTitle, 160),
        folderName: clampString(payload.folderName || '', 80),
        classId: '',
        className: '',
        studentId: clampString(payload.studentId || '', 128),
        studentName: clampString(payload.studentName || '', 120),
        studentEmail: normEmail,
        status: payload.status,
        sentDate: new Date().toISOString().slice(0, 10),
        dueDate: '',
        openedAt: nowIso,
        completedAt: payload.status === 'completed' ? nowIso : '',
        resentCount: 0,
        teacherNotes: '',
        studentNote: clampString(payload.studentNote || '', 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      payload.existingTracking ? OperationType.UPDATE : OperationType.CREATE,
      `materialTrackings/${id}`
    );
  }
}

export async function updateTeacherTrackingNotes(
  trackingId: string,
  teacherNotes: string,
  status?: MaterialTrackingStatus,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = {
    teacherNotes: clampString(teacherNotes, 2000),
    updatedAt: serverTimestamp(),
  };
  if (status) clean.status = status;
  try {
    await updateDoc(doc(db, 'materialTrackings', trackingId), clean);
    await logAudit('UPDATE_TRACKING_NOTES', 'materialTracking', `Atualizou anotações do acompanhamento ${trackingId}`, trackingId, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `materialTrackings/${trackingId}`);
  }
}

export async function resendMaterialTracking(
  tracking: MaterialTrackingRecord,
  senderName: string,
  options?: { dueDate?: string; resetToPending?: boolean; note?: string },
  role: UserRole = 'teacher'
) {
  const today = new Date().toISOString().slice(0, 10);
  const nextCount = Math.min(100, Number(tracking.resentCount || 0) + 1);
  const patch: Record<string, unknown> = {
    sentDate: today,
    resentCount: nextCount,
    updatedAt: serverTimestamp(),
  };
  if (options?.dueDate !== undefined) patch.dueDate = clampString(options.dueDate, 20);
  if (options?.resetToPending) patch.status = 'pending';
  if (options?.note !== undefined) patch.teacherNotes = clampString(options.note, 2000);

  try {
    await updateDoc(doc(db, 'materialTrackings', tracking.id), patch);
    await createNotification({
      teacherId: tracking.teacherId,
      recipientEmail: tracking.studentEmail,
      type: 'material',
      title: `Reenviado: ${tracking.targetTitle}`,
      message: `${senderName} reenviou "${tracking.targetTitle}"${options?.dueDate ? ` · Prazo: ${options.dueDate}` : ''}.`,
      linkView: 'student_materials',
    });
    await logAudit(
      'RESEND_MATERIAL',
      'materialTracking',
      `Reenviou "${tracking.targetTitle}" para ${tracking.studentName || tracking.studentEmail}`,
      tracking.id,
      role
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `materialTrackings/${tracking.id}`);
  }
}

export async function shareFolderWithRecipients(
  teacherId: string,
  payload: {
    senderName: string;
    folder: MaterialFolderRecord;
    folderMaterials: MaterialRecord[];
    folderLinks: ResourceLink[];
    recipients: Array<{ id?: string; fullName: string; email: string }>;
    classIdsToAppend?: string[];
    className?: string;
    sentDate?: string;
    dueDate?: string;
    teacherNotes?: string;
    existingTrackings?: MaterialTrackingRecord[];
  },
  role: UserRole = 'teacher'
) {
  const normEmails = Array.from(
    new Set(payload.recipients.map((r) => normalizeEmail(r.email)).filter(Boolean))
  ).slice(0, 80);
  const studentIds = Array.from(
    new Set(payload.recipients.map((r) => r.id).filter(Boolean) as string[])
  ).slice(0, 80);
  const sentDate = clampString(payload.sentDate || new Date().toISOString().slice(0, 10), 20);
  const dueDate = clampString(payload.dueDate || '', 20);

  const mergedFolderEmails = Array.from(
    new Set([...(payload.folder.sharedStudentEmails || []), ...normEmails])
  ).slice(0, 80);
  const mergedFolderClasses = Array.from(
    new Set([...(payload.folder.sharedClassIds || []), ...(payload.classIdsToAppend || [])])
  ).slice(0, 50);
  const mergedFolderStudents = Array.from(
    new Set([...(payload.folder.sharedStudentIds || []), ...studentIds])
  ).slice(0, 80);

  await updateMaterialFolder(
    payload.folder.id,
    {
      sharedClassIds: mergedFolderClasses,
      sharedStudentIds: mergedFolderStudents,
      sharedStudentEmails: mergedFolderEmails,
      sentDate,
      dueDate,
    },
    role
  );

  // Sync access onto all materials inside this folder
  for (const mat of payload.folderMaterials) {
    const mergedMatEmails = Array.from(new Set([...(mat.studentEmails || []), ...normEmails])).slice(0, 80);
    const mergedMatClasses = Array.from(
      new Set([...(mat.assignedClassIds || []), ...(payload.classIdsToAppend || [])])
    ).slice(0, 50);
    const mergedMatStudents = Array.from(
      new Set([...(mat.assignedStudentIds || []), ...studentIds])
    ).slice(0, 80);
    await updateMaterial(
      mat.id,
      {
        studentEmails: mergedMatEmails,
        assignedClassIds: mergedMatClasses,
        assignedStudentIds: mergedMatStudents,
        sentDate,
      },
      role
    );
  }

  // Sync access onto all links inside this folder
  for (const lnk of payload.folderLinks) {
    const mergedLnkEmails = Array.from(new Set([...(lnk.studentEmails || []), ...normEmails])).slice(0, 80);
    const mergedLnkClasses = Array.from(
      new Set([...(lnk.assignedClassIds || []), ...(payload.classIdsToAppend || [])])
    ).slice(0, 50);
    await updateResourceLink(
      lnk.id,
      {
        studentEmails: mergedLnkEmails,
        assignedClassIds: mergedLnkClasses,
      },
      role
    );
  }

  const existingList = payload.existingTrackings || [];
  const findExisting = (kind: 'folder' | 'material' | 'link', targetId: string, email: string) =>
    existingList.find(
      (t) => t.targetKind === kind && t.targetId === targetId && normalizeEmail(t.studentEmail) === normalizeEmail(email)
    );

  // Create/update tracking records for each recipient (folder + items inside it)
  for (const rec of payload.recipients.slice(0, 40)) {
    const email = normalizeEmail(rec.email);
    if (!email) continue;

    await upsertMaterialTracking(
      teacherId,
      {
        targetKind: 'folder',
        targetId: payload.folder.id,
        targetTitle: `Pasta: ${payload.folder.name}`,
        folderName: payload.folder.name,
        classId: payload.classIdsToAppend?.[0] || '',
        className: payload.className || '',
        studentId: rec.id || '',
        studentName: rec.fullName,
        studentEmail: email,
        sentDate,
        dueDate,
        teacherNotes: payload.teacherNotes || '',
      },
      findExisting('folder', payload.folder.id, email)
    );

    for (const mat of payload.folderMaterials.slice(0, 20)) {
      await upsertMaterialTracking(
        teacherId,
        {
          targetKind: 'material',
          targetId: mat.id,
          targetTitle: mat.title,
          folderName: payload.folder.name,
          classId: payload.classIdsToAppend?.[0] || '',
          className: payload.className || '',
          studentId: rec.id || '',
          studentName: rec.fullName,
          studentEmail: email,
          sentDate,
          dueDate,
          teacherNotes: payload.teacherNotes || '',
        },
        findExisting('material', mat.id, email)
      );
    }

    for (const lnk of payload.folderLinks.slice(0, 20)) {
      await upsertMaterialTracking(
        teacherId,
        {
          targetKind: 'link',
          targetId: lnk.id,
          targetTitle: lnk.title,
          folderName: payload.folder.name,
          classId: payload.classIdsToAppend?.[0] || '',
          className: payload.className || '',
          studentId: rec.id || '',
          studentName: rec.fullName,
          studentEmail: email,
          sentDate,
          dueDate,
          teacherNotes: payload.teacherNotes || '',
        },
        findExisting('link', lnk.id, email)
      );
    }

    await createNotification({
      teacherId,
      recipientEmail: email,
      type: 'material',
      title: `Pasta compartilhada: ${payload.folder.name}`,
      message: `${payload.senderName} compartilhou a pasta "${payload.folder.name}" com ${payload.folderMaterials.length} arquivo(s) e ${payload.folderLinks.length} link(s).`,
      linkView: 'student_materials',
    });
  }

  await logAudit(
    'SHARE_FOLDER',
    'folder',
    `Compartilhou pasta "${payload.folder.name}" com ${normEmails.length} aluno(s)`,
    payload.folder.id,
    role
  );
}

export async function dispatchMaterialAssignment(
  teacherId: string,
  payload: {
    senderName: string;
    material: MaterialRecord;
    targetType: 'student' | 'students' | 'class';
    targetName: string;
    studentEmails: string[];
    recipients?: Array<{ id?: string; fullName: string; email: string }>;
    classIdsToAppend?: string[];
    studentIdsToAppend?: string[];
    sentDate?: string;
    dueDate?: string;
    teacherNotes?: string;
    existingTrackings?: MaterialTrackingRecord[];
  },
  role: UserRole = 'teacher'
) {
  const id = generateSafeId('mas');
  const normEmails = Array.from(new Set(payload.studentEmails.map(normalizeEmail).filter(Boolean))).slice(0, 80);
  const sentDate = clampString(payload.sentDate || new Date().toISOString().slice(0, 10), 20);
  try {
    await setDoc(doc(db, 'materialAssignments', id), {
      teacherId,
      senderName: clampString(payload.senderName, 120),
      materialId: payload.material.id,
      materialTitle: clampString(payload.material.title, 160),
      targetType: payload.targetType,
      targetName: clampString(payload.targetName, 160),
      studentEmail: normEmails.length === 1 ? normEmails[0] : '',
      studentEmails: normEmails,
      dueDate: clampString(payload.dueDate || '', 20),
      status: 'sent',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Sync student access emails onto the material document
    const mergedEmails = Array.from(new Set([...(payload.material.studentEmails || []), ...normEmails])).slice(0, 80);
    const mergedClasses = Array.from(
      new Set([...(payload.material.assignedClassIds || []), ...(payload.classIdsToAppend || [])])
    ).slice(0, 50);
    const mergedStudents = Array.from(
      new Set([...(payload.material.assignedStudentIds || []), ...(payload.studentIdsToAppend || [])])
    ).slice(0, 80);

    await updateMaterial(
      payload.material.id,
      {
        studentEmails: mergedEmails,
        assignedClassIds: mergedClasses,
        assignedStudentIds: mergedStudents,
        sentDate,
      },
      role
    );

    const existingList = payload.existingTrackings || [];
    const recipientList =
      payload.recipients && payload.recipients.length > 0
        ? payload.recipients
        : normEmails.map((em) => ({ id: '', fullName: em.split('@')[0], email: em }));

    for (const rec of recipientList.slice(0, 40)) {
      const em = normalizeEmail(rec.email);
      if (!em) continue;
      const existing = existingList.find(
        (t) =>
          t.targetKind === 'material' &&
          t.targetId === payload.material.id &&
          normalizeEmail(t.studentEmail) === em
      );
      await upsertMaterialTracking(
        teacherId,
        {
          targetKind: 'material',
          targetId: payload.material.id,
          targetTitle: payload.material.title,
          folderName: payload.material.folder || 'Geral',
          classId: payload.classIdsToAppend?.[0] || '',
          className: payload.targetType === 'class' ? payload.targetName : '',
          studentId: rec.id || '',
          studentName: rec.fullName,
          studentEmail: em,
          sentDate,
          dueDate: payload.dueDate || '',
          teacherNotes: payload.teacherNotes || '',
        },
        existing
      );
    }

    // Emit notifications to recipients
    for (const email of normEmails.slice(0, 15)) {
      await createNotification({
        teacherId,
        recipientEmail: email,
        type: 'material',
        title: `Novo material: ${payload.material.title}`,
        message: `${payload.senderName} enviou "${payload.material.title}" para ${payload.targetName}.`,
        linkView: 'student_materials',
      });
    }

    await logAudit(
      'SEND_MATERIAL',
      'materialAssignment',
      `Material "${payload.material.title}" enviado para ${payload.targetName}`,
      id,
      role
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `materialAssignments/${id}`);
  }
}

// ==================== ACTIVITIES & ASSESSMENTS ====================
export async function createActivity(
  teacherId: string,
  data: Omit<ActivityRecord, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
): Promise<string> {
  const id = generateSafeId('act');
  const normEmails = Array.from(new Set((data.studentEmails || []).map(normalizeEmail).filter(Boolean))).slice(0, 80);
  try {
    await setDoc(doc(db, 'activities', id), {
      teacherId,
      title: clampString(data.title, 160),
      type: data.type,
      description: clampString(data.description || '', 2000),
      classId: clampString(data.classId || '', 128),
      className: clampString(data.className || '', 120),
      cefrLevel: data.cefrLevel || 'B1',
      skill: clampString(data.skill || 'general', 40),
      dueDate: clampString(data.dueDate || '', 20),
      maxScore: Math.min(1000, Math.max(1, Number(data.maxScore || 100))),
      maxAttempts: Math.min(50, Math.max(1, Number(data.maxAttempts || 2))),
      studentIds: (data.studentIds || []).slice(0, 80),
      studentEmails: normEmails,
      questions: (data.questions || []).slice(0, 40),
      status: data.status || 'published',
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (data.status === 'published') {
      for (const email of normEmails.slice(0, 15)) {
        await createNotification({
          teacherId,
          recipientEmail: email,
          type: 'activity',
          title: `Nova atividade: ${data.title}`,
          message: `Prazo: ${data.dueDate || 'Sem prazo'} · Valor: ${data.maxScore} pts.`,
          linkView: data.type === 'assessment' || data.type === 'quiz' ? 'student_assessments' : 'student_activities',
        });
      }
    }

    await logAudit('CREATE_ACTIVITY', 'activity', `Atividade criada: ${data.title}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `activities/${id}`);
  }
}

export async function updateActivity(
  id: string,
  patch: Partial<Omit<ActivityRecord, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) clean.title = clampString(patch.title, 160);
  if (patch.type !== undefined) clean.type = patch.type;
  if (patch.description !== undefined) clean.description = clampString(patch.description, 2000);
  if (patch.classId !== undefined) clean.classId = clampString(patch.classId, 128);
  if (patch.className !== undefined) clean.className = clampString(patch.className, 120);
  if (patch.cefrLevel !== undefined) clean.cefrLevel = patch.cefrLevel;
  if (patch.skill !== undefined) clean.skill = clampString(patch.skill, 40);
  if (patch.dueDate !== undefined) clean.dueDate = clampString(patch.dueDate, 20);
  if (patch.maxScore !== undefined) clean.maxScore = Math.min(1000, Math.max(1, Number(patch.maxScore)));
  if (patch.maxAttempts !== undefined) clean.maxAttempts = Math.min(50, Math.max(1, Number(patch.maxAttempts)));
  if (patch.studentIds !== undefined) clean.studentIds = patch.studentIds.slice(0, 80);
  if (patch.studentEmails !== undefined) clean.studentEmails = patch.studentEmails.map(normalizeEmail).slice(0, 80);
  if (patch.questions !== undefined) clean.questions = patch.questions.slice(0, 40);
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);

  try {
    await updateDoc(doc(db, 'activities', id), clean);
    await logAudit('UPDATE_ACTIVITY', 'activity', `Atividade atualizada ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `activities/${id}`);
  }
}

// ==================== SUBMISSIONS & CORRECTIONS ====================
export async function createSubmission(
  data: Omit<SubmissionRecord, 'id' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'student'
): Promise<string> {
  const id = generateSafeId('sub');
  try {
    await setDoc(doc(db, 'submissions', id), {
      teacherId: clampString(data.teacherId, 128),
      activityId: clampString(data.activityId, 128),
      activityTitle: clampString(data.activityTitle, 160),
      studentId: clampString(data.studentId, 128),
      studentName: clampString(data.studentName, 120),
      studentEmail: normalizeEmail(data.studentEmail),
      classId: clampString(data.classId || '', 128),
      originalFileName: clampString(data.originalFileName || '', 200),
      originalFileType: clampString(data.originalFileType || '', 40),
      originalFileUrl: clampString(data.originalFileUrl || '', 249000),
      originalText: clampString(data.originalText || '', 20000),
      status: data.status || 'submitted',
      score: data.score !== undefined ? Math.min(1000, Math.max(0, Number(data.score))) : 0,
      maxScore: Math.min(1000, Math.max(1, Number(data.maxScore || 100))),
      generalFeedback: clampString(data.generalFeedback || '', 4000),
      annotations: (data.annotations || []).slice(0, 200),
      pageComments: (data.pageComments || []).slice(0, 100),
      answers: (data.answers || []).slice(0, 50),
      revisionHistory: (data.revisionHistory || []).slice(0, 50),
      attemptNumber: Math.max(1, Number(data.attemptNumber || 1)),
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_SUBMISSION', 'submission', `Entrega registrada: ${data.activityTitle}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `submissions/${id}`);
  }
}

export async function saveTeacherCorrection(
  sub: SubmissionRecord,
  patch: {
    status: SubmissionRecord['status'];
    score: number;
    generalFeedback: string;
    annotations: SubmissionRecord['annotations'];
    pageComments: SubmissionRecord['pageComments'];
    actorName: string;
  },
  role: UserRole = 'teacher'
) {
  const nextVersion = (sub.revisionHistory?.length || 0) + 1;
  const revisionHistory = [
    ...(sub.revisionHistory || []),
    {
      version: nextVersion,
      action:
        patch.status === 'returned_for_revision'
          ? 'Devolvido para revisão'
          : patch.status === 'completed'
            ? 'Aprovado e concluído'
            : 'Correção e anotações salvas',
      actor: patch.actorName,
      status: patch.status,
      score: patch.score,
      timestamp: new Date().toISOString(),
    },
  ].slice(-50);

  try {
    await updateDoc(doc(db, 'submissions', sub.id), {
      status: patch.status,
      score: Math.min(sub.maxScore, Math.max(0, Number(patch.score))),
      generalFeedback: clampString(patch.generalFeedback, 4000),
      annotations: patch.annotations.slice(0, 200),
      pageComments: patch.pageComments.slice(0, 100),
      revisionHistory,
      updatedAt: serverTimestamp(),
    });

    await createNotification({
      teacherId: sub.teacherId,
      recipientEmail: sub.studentEmail,
      type: 'correction',
      title: `Correção atualizada: ${sub.activityTitle}`,
      message: `Nota: ${patch.score}/${sub.maxScore} · Status atualizado pelo professor.`,
      linkView: 'student_corrections',
    });

    await logAudit(
      'SAVE_CORRECTION',
      'submission',
      `Corrigiu "${sub.activityTitle}" de ${sub.studentName} (${patch.score}/${sub.maxScore})`,
      sub.id,
      role
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `submissions/${sub.id}`);
  }
}

export async function resubmitStudentWork(
  sub: SubmissionRecord,
  patch: {
    originalText?: string;
    originalFileName?: string;
    originalFileType?: string;
    originalFileUrl?: string;
    answers?: SubmissionRecord['answers'];
  }
) {
  const nextAttempt = (sub.attemptNumber || 1) + 1;
  const revisionHistory = [
    ...(sub.revisionHistory || []),
    {
      version: (sub.revisionHistory?.length || 0) + 1,
      action: `Reenvio #${nextAttempt} pelo aluno`,
      actor: sub.studentName,
      status: 'resubmitted' as const,
      timestamp: new Date().toISOString(),
    },
  ].slice(-50);

  try {
    await updateDoc(doc(db, 'submissions', sub.id), {
      originalText: clampString(patch.originalText ?? sub.originalText ?? '', 20000),
      originalFileName: clampString(patch.originalFileName ?? sub.originalFileName ?? '', 200),
      originalFileType: clampString(patch.originalFileType ?? sub.originalFileType ?? '', 40),
      originalFileUrl: clampString(patch.originalFileUrl ?? sub.originalFileUrl ?? '', 249000),
      answers: (patch.answers ?? sub.answers ?? []).slice(0, 50),
      status: 'resubmitted',
      attemptNumber: nextAttempt,
      revisionHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `submissions/${sub.id}`);
  }
}

export async function softDeleteSubmission(id: string, deleted: boolean, role: UserRole = 'teacher') {
  try {
    await updateDoc(doc(db, 'submissions', id), { deleted, updatedAt: serverTimestamp() });
    await logAudit(deleted ? 'TRASH_SUBMISSION' : 'RESTORE_SUBMISSION', 'submission', `Entrega ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `submissions/${id}`);
  }
}

// ==================== LINKS MANAGER ====================
export async function createResourceLink(
  teacherId: string,
  data: Omit<ResourceLink, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
): Promise<string> {
  const safeUrl = sanitizeUrl(data.url);
  if (!safeUrl) {
    throw new Error('URL inválida. Utilize um endereço começando com http:// ou https://');
  }
  const id = generateSafeId('lnk');
  try {
    await setDoc(doc(db, 'links', id), {
      teacherId,
      collectionName: clampString(data.collectionName || 'Recursos Gerais', 100),
      title: clampString(data.title, 140),
      url: safeUrl.slice(0, 500),
      description: clampString(data.description || '', 500),
      category: clampString(data.category || 'Geral', 60),
      icon: clampString(data.icon || 'globe', 40),
      classId: clampString(data.classId || '', 128),
      className: clampString(data.className || '', 120),
      assignedClassIds: (data.assignedClassIds || (data.classId ? [data.classId] : [])).slice(0, 50),
      folder: clampString(data.folder || data.collectionName || 'Geral', 80),
      targetLabel: clampString(data.targetLabel || 'Todos os alunos', 120),
      studentEmails: (data.studentEmails || []).map(normalizeEmail).slice(0, 80),
      orderIndex: Math.max(0, Number(data.orderIndex || 0)),
      status: data.status || 'active',
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_LINK', 'link', `Link adicionado: ${data.title}`, id, role);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `links/${id}`);
  }
}

export async function updateResourceLink(
  id: string,
  patch: Partial<Omit<ResourceLink, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.collectionName !== undefined) clean.collectionName = clampString(patch.collectionName, 100);
  if (patch.title !== undefined) clean.title = clampString(patch.title, 140);
  if (patch.url !== undefined) {
    const safeUrl = sanitizeUrl(patch.url);
    if (!safeUrl) throw new Error('URL inválida.');
    clean.url = safeUrl.slice(0, 500);
  }
  if (patch.description !== undefined) clean.description = clampString(patch.description, 500);
  if (patch.category !== undefined) clean.category = clampString(patch.category, 60);
  if (patch.icon !== undefined) clean.icon = clampString(patch.icon, 40);
  if (patch.classId !== undefined) clean.classId = clampString(patch.classId, 128);
  if (patch.className !== undefined) clean.className = clampString(patch.className, 120);
  if (patch.assignedClassIds !== undefined) clean.assignedClassIds = patch.assignedClassIds.slice(0, 50);
  if (patch.folder !== undefined) clean.folder = clampString(patch.folder, 80);
  if (patch.targetLabel !== undefined) clean.targetLabel = clampString(patch.targetLabel, 120);
  if (patch.studentEmails !== undefined) clean.studentEmails = patch.studentEmails.map(normalizeEmail).slice(0, 80);
  if (patch.orderIndex !== undefined) clean.orderIndex = Math.max(0, Number(patch.orderIndex));
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);

  try {
    await updateDoc(doc(db, 'links', id), clean);
    await logAudit('UPDATE_LINK', 'link', `Link atualizado ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `links/${id}`);
  }
}

// ==================== DAILY TASKS ====================
export async function createDailyTask(teacherId: string, title: string, dueDate?: string) {
  const id = generateSafeId('tsk');
  try {
    await setDoc(doc(db, 'tasks', id), {
      teacherId,
      title: clampString(title, 200),
      completed: false,
      dueDate: clampString(dueDate || new Date().toISOString().slice(0, 10), 20),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tasks/${id}`);
  }
}

export async function updateDailyTask(id: string, patch: Partial<Pick<DailyTask, 'title' | 'completed' | 'dueDate'>>) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) clean.title = clampString(patch.title, 200);
  if (patch.completed !== undefined) clean.completed = Boolean(patch.completed);
  if (patch.dueDate !== undefined) clean.dueDate = clampString(patch.dueDate, 20);
  try {
    await updateDoc(doc(db, 'tasks', id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tasks/${id}`);
  }
}

export async function deleteDailyTask(id: string) {
  try {
    await deleteDoc(doc(db, 'tasks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tasks/${id}`);
  }
}

// ==================== MESSAGES ====================
export async function sendMessage(payload: Omit<MessageRecord, 'id' | 'read' | 'createdAt'>) {
  const id = generateSafeId('msg');
  try {
    await setDoc(doc(db, 'messages', id), {
      teacherId: clampString(payload.teacherId, 128),
      studentId: clampString(payload.studentId, 128),
      studentName: clampString(payload.studentName || '', 120),
      studentEmail: normalizeEmail(payload.studentEmail),
      senderUid: clampString(payload.senderUid, 128),
      senderName: clampString(payload.senderName, 120),
      senderRole: payload.senderRole,
      body: clampString(payload.body, 2000),
      read: false,
      createdAt: serverTimestamp(),
    });

    if (payload.senderRole !== 'student') {
      await createNotification({
        teacherId: payload.teacherId,
        recipientEmail: payload.studentEmail,
        type: 'message',
        title: `Mensagem de ${payload.senderName}`,
        message: clampString(payload.body, 140),
        linkView: 'student_messages',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messages/${id}`);
  }
}

// ==================== FINANCIAL RECORDS ====================
export async function createFinancialRecord(
  teacherId: string,
  data: Omit<FinancialRecord, 'id' | 'teacherId' | 'deleted' | 'createdAt' | 'updatedAt'>,
  role: UserRole = 'teacher'
) {
  const id = generateSafeId('fin');
  try {
    await setDoc(doc(db, 'financialRecords', id), {
      teacherId,
      studentId: clampString(data.studentId || '', 128),
      studentName: clampString(data.studentName, 120),
      studentEmail: normalizeEmail(data.studentEmail || ''),
      description: clampString(data.description, 200),
      amount: Math.max(0, Number(data.amount || 0)),
      dueDate: clampString(data.dueDate, 20),
      paidDate: clampString(data.paidDate || '', 20),
      status: data.status || 'pending',
      method: clampString(data.method || 'PIX', 40),
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_FINANCE', 'financialRecord', `Cobrança criada: ${data.description}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `financialRecords/${id}`);
  }
}

export async function updateFinancialRecord(
  id: string,
  patch: Partial<Omit<FinancialRecord, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>>,
  role: UserRole = 'teacher'
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.studentId !== undefined) clean.studentId = clampString(patch.studentId, 128);
  if (patch.studentName !== undefined) clean.studentName = clampString(patch.studentName, 120);
  if (patch.studentEmail !== undefined) clean.studentEmail = normalizeEmail(patch.studentEmail);
  if (patch.description !== undefined) clean.description = clampString(patch.description, 200);
  if (patch.amount !== undefined) clean.amount = Math.max(0, Number(patch.amount));
  if (patch.dueDate !== undefined) clean.dueDate = clampString(patch.dueDate, 20);
  if (patch.paidDate !== undefined) clean.paidDate = clampString(patch.paidDate, 20);
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.method !== undefined) clean.method = clampString(patch.method, 40);
  if (patch.deleted !== undefined) clean.deleted = Boolean(patch.deleted);

  try {
    await updateDoc(doc(db, 'financialRecords', id), clean);
    await logAudit('UPDATE_FINANCE', 'financialRecord', `Lançamento atualizado ${id}`, id, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `financialRecords/${id}`);
  }
}

// ==================== SUBSCRIPTIONS & SETTINGS ====================
export async function createSubscription(data: Omit<SubscriptionRecord, 'id' | 'createdAt' | 'updatedAt'>) {
  const id = generateSafeId('subplan');
  try {
    await setDoc(doc(db, 'subscriptions', id), {
      userId: clampString(data.userId, 128),
      userName: clampString(data.userName, 120),
      userEmail: normalizeEmail(data.userEmail),
      plan: data.plan,
      priceMonthly: Math.max(0, Number(data.priceMonthly || 0)),
      status: data.status,
      storageLimitGb: Math.max(1, Number(data.storageLimitGb || 10)),
      renewalDate: clampString(data.renewalDate || '', 20),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit('CREATE_SUBSCRIPTION', 'subscription', `Assinatura criada para ${data.userEmail}`, id, 'admin');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `subscriptions/${id}`);
  }
}

export async function updateSubscription(
  id: string,
  patch: Partial<Omit<SubscriptionRecord, 'id' | 'createdAt' | 'updatedAt'>>
) {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.userName !== undefined) clean.userName = clampString(patch.userName, 120);
  if (patch.userEmail !== undefined) clean.userEmail = normalizeEmail(patch.userEmail);
  if (patch.plan !== undefined) clean.plan = patch.plan;
  if (patch.priceMonthly !== undefined) clean.priceMonthly = Math.max(0, Number(patch.priceMonthly));
  if (patch.status !== undefined) clean.status = patch.status;
  if (patch.storageLimitGb !== undefined) clean.storageLimitGb = Math.max(1, Number(patch.storageLimitGb));
  if (patch.renewalDate !== undefined) clean.renewalDate = clampString(patch.renewalDate, 20);
  try {
    await updateDoc(doc(db, 'subscriptions', id), clean);
    await logAudit('UPDATE_SUBSCRIPTION', 'subscription', `Assinatura atualizada ${id}`, id, 'admin');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `subscriptions/${id}`);
  }
}

export async function saveSettings(id: string, data: Omit<AppSettingRecord, 'id' | 'updatedAt'>) {
  const payload: Record<string, unknown> = {
    ownerId: clampString(data.ownerId, 128),
    scope: data.scope,
    platformName: clampString(data.platformName || 'Teacher Hub Pro', 100),
    lgpdNotice: clampString(data.lgpdNotice || '', 1000),
    notificationsEnabled: Boolean(data.notificationsEnabled ?? true),
    deadlineReminderDays: Math.min(30, Math.max(1, Number(data.deadlineReminderDays || 3))),
    updatedAt: serverTimestamp(),
  };

  if (data.scope === 'global') {
    payload.allowRegistrations = Boolean(data.allowRegistrations ?? true);
    payload.defaultStorageGb = Math.max(1, Number(data.defaultStorageGb || 100));
  }

  try {
    await setDoc(doc(db, 'settings', id), payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `settings/${id}`);
  }
}

// ==================== INITIALIZE STARTER WORKSPACE (REAL FIRESTORE RECORDS) ====================
export async function initializeStarterWorkspace(teacherId: string, teacherName: string, teacherEmail: string, role: UserRole) {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  const stu1 = generateSafeId('stu');
  const stu2 = generateSafeId('stu');
  const stu3 = generateSafeId('stu');
  const stu4 = generateSafeId('stu');

  const cls1 = generateSafeId('cls');
  const cls2 = generateSafeId('cls');
  const cls3 = generateSafeId('cls');

  const today = new Date();
  const isoDate = (offsetDays: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  };

  // 3 Classes matching CEFR progression
  batch.set(doc(db, 'classes', cls1), {
    teacherId,
    teacherName,
    name: 'A1 – Beginners',
    cefrLevel: 'A1',
    course: 'General English Foundation',
    schedule: 'Seg e Qua · 18:00',
    startDate: isoDate(-45),
    endDate: isoDate(120),
    description: 'Turma introdutória com foco em comunicação cotidiana, vocabulário essencial e compreensão auditiva.',
    coverTheme: 'london',
    studentIds: [stu2, stu4],
    studentEmails: ['guilherme.costa@teacherhub.edu', 'lucas.ferreira@teacherhub.edu'],
    progress: 65,
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'classes', cls2), {
    teacherId,
    teacherName,
    name: 'B1 – Intermediate',
    cefrLevel: 'B1',
    course: 'English for Travel & Work',
    schedule: 'Ter e Qui · 19:30',
    startDate: isoDate(-60),
    endDate: isoDate(90),
    description: 'Fluência intermediária para viagens internacionais, apresentações e escrita estruturada.',
    coverTheme: 'liberty',
    studentIds: [stu1, stu2],
    studentEmails: ['ana.silva@teacherhub.edu', 'guilherme.costa@teacherhub.edu'],
    progress: 78,
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'classes', cls3), {
    teacherId,
    teacherName,
    name: 'B2 – Upper Intermediate',
    cefrLevel: 'B2',
    course: 'Business & Cambridge Prep',
    schedule: 'Sex · 17:00',
    startDate: isoDate(-30),
    endDate: isoDate(150),
    description: 'Preparação avançada para certificações internacionais, argumentação crítica e reuniões executivas.',
    coverTheme: 'nyc',
    studentIds: [stu3, stu1],
    studentEmails: ['isabella.mendes@teacherhub.edu', 'ana.silva@teacherhub.edu'],
    progress: 72,
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // 4 Students with multi-class enrollment (no duplication!)
  batch.set(doc(db, 'students', stu1), {
    teacherId,
    fullName: 'Ana Silva',
    photoUrl: '',
    birthDate: '1999-05-14',
    email: 'ana.silva@teacherhub.edu',
    studentEmail: 'ana.silva@teacherhub.edu',
    phone: '(11) 98412-3301',
    whatsapp: '5511984123301',
    address: 'São Paulo, SP',
    guardianName: '',
    guardianContact: '',
    enrollmentDate: isoDate(-60),
    learningGoal: 'Apresentar projetos em inglês e alcançar nível B2 até dezembro.',
    cefrLevel: 'B1',
    course: 'English for Travel & Work',
    classIds: [cls2, cls3],
    status: 'active',
    pedagogicalNotes: 'Excelente listening e vocabulário. Reforçar tempos verbais perfeitos na escrita.',
    overallProgress: 92,
    attendanceRate: 96,
    skills: { listening: 94, speaking: 86, reading: 92, writing: 84, grammar: 88, vocabulary: 91, pronunciation: 87 },
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'students', stu2), {
    teacherId,
    fullName: 'Guilherme Costa',
    photoUrl: '',
    birthDate: '2004-09-22',
    email: 'guilherme.costa@teacherhub.edu',
    studentEmail: 'guilherme.costa@teacherhub.edu',
    phone: '(21) 97122-8904',
    whatsapp: '5521971228904',
    address: 'Rio de Janeiro, RJ',
    guardianName: 'Marcos Costa',
    guardianContact: '(21) 99910-4455',
    enrollmentDate: isoDate(-45),
    learningGoal: 'Intercâmbio universitário no Canadá.',
    cefrLevel: 'A2',
    course: 'General English Foundation',
    classIds: [cls1, cls2],
    status: 'active',
    pedagogicalNotes: 'Muito participativo em aula; trabalhar confiança em speaking espontâneo.',
    overallProgress: 78,
    attendanceRate: 90,
    skills: { listening: 82, speaking: 72, reading: 80, writing: 70, grammar: 75, vocabulary: 79, pronunciation: 74 },
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'students', stu3), {
    teacherId,
    fullName: 'Isabella Mendes',
    photoUrl: '',
    birthDate: '1996-02-11',
    email: 'isabella.mendes@teacherhub.edu',
    studentEmail: 'isabella.mendes@teacherhub.edu',
    phone: '(31) 99234-1208',
    whatsapp: '5531992341208',
    address: 'Belo Horizonte, MG',
    guardianName: '',
    guardianContact: '',
    enrollmentDate: isoDate(-30),
    learningGoal: 'Certificação Cambridge B2 First.',
    cefrLevel: 'B2',
    course: 'Business & Cambridge Prep',
    classIds: [cls3],
    status: 'active',
    pedagogicalNotes: 'Ótima estrutura argumentativa em essays; praticar conectivos avançados.',
    overallProgress: 86,
    attendanceRate: 94,
    skills: { listening: 89, speaking: 85, reading: 88, writing: 82, grammar: 86, vocabulary: 90, pronunciation: 84 },
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'students', stu4), {
    teacherId,
    fullName: 'Lucas Ferreira',
    photoUrl: '',
    birthDate: '2010-11-03',
    email: 'lucas.ferreira@teacherhub.edu',
    studentEmail: 'lucas.ferreira@teacherhub.edu',
    phone: '(41) 98871-4099',
    whatsapp: '5541988714099',
    address: 'Curitiba, PR',
    guardianName: 'Patrícia Ferreira',
    guardianContact: '(41) 98871-4000',
    enrollmentDate: isoDate(-20),
    learningGoal: 'Construir base sólida para escola bilíngue.',
    cefrLevel: 'A1',
    course: 'General English Foundation',
    classIds: [cls1],
    status: 'active',
    pedagogicalNotes: 'Responde muito bem a atividades gamificadas e áudio.',
    overallProgress: 64,
    attendanceRate: 88,
    skills: { listening: 74, speaking: 62, reading: 68, writing: 56, grammar: 60, vocabulary: 70, pronunciation: 65 },
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // Lessons
  const les1 = generateSafeId('les');
  const les2 = generateSafeId('les');
  batch.set(doc(db, 'lessons', les1), {
    teacherId,
    classId: cls2,
    className: 'B1 – Intermediate',
    title: 'Aula: Travel & Airport Scenarios – B1',
    date: isoDate(1),
    time: '19:30',
    durationMin: 60,
    topic: 'Check-in, boarding announcements, and polite requests',
    meetingUrl: 'https://meet.google.com',
    notes: 'Revisar vocabulário de aeroporto antes da prática em duplas.',
    studentEmails: ['ana.silva@teacherhub.edu', 'guilherme.costa@teacherhub.edu'],
    presentStudentIds: [stu1, stu2],
    status: 'scheduled',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'lessons', les2), {
    teacherId,
    classId: cls1,
    className: 'A1 – Beginners',
    title: 'Aula: Daily Routine & Present Simple',
    date: isoDate(2),
    time: '18:00',
    durationMin: 60,
    topic: 'Time expressions, adverbs of frequency, and pronunciation',
    meetingUrl: 'https://meet.google.com',
    notes: 'Aplicar exercício de listening no final da aula.',
    studentEmails: ['guilherme.costa@teacherhub.edu', 'lucas.ferreira@teacherhub.edu'],
    presentStudentIds: [stu2, stu4],
    status: 'scheduled',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // Materials
  const mat1 = generateSafeId('mat');
  const mat2 = generateSafeId('mat');
  batch.set(doc(db, 'materials', mat1), {
    teacherId,
    title: 'Travel Vocabulary & Roleplay – B1',
    description: 'Guia completo de diálogos em aeroportos, hotéis e imigração com exercícios práticos.',
    fileName: 'Travel_B1_Workbook_v2.pdf',
    fileType: 'PDF',
    fileSizeKb: 1420,
    folder: 'B1 Intermediate',
    category: 'Apostila',
    version: 2,
    storageUrl: '',
    inlinePreview: '',
    accessLevel: 'class',
    assignedClassIds: [cls2],
    assignedStudentIds: [stu1, stu2],
    studentEmails: ['ana.silva@teacherhub.edu', 'guilherme.costa@teacherhub.edu'],
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'materials', mat2), {
    teacherId,
    title: 'Listening Pack – Places in the City (A1)',
    description: 'Áudios lentos com transcrição para treino de compreensão auditiva.',
    fileName: 'Places_in_the_City_Audio.mp3',
    fileType: 'MP3',
    fileSizeKb: 4850,
    folder: 'A1 Beginners',
    category: 'Áudio',
    version: 1,
    storageUrl: '',
    inlinePreview: '',
    accessLevel: 'class',
    assignedClassIds: [cls1],
    assignedStudentIds: [stu2, stu4],
    studentEmails: ['guilherme.costa@teacherhub.edu', 'lucas.ferreira@teacherhub.edu'],
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // Activities & Auto-Graded Quiz
  const act1 = generateSafeId('act');
  const act2 = generateSafeId('act');
  batch.set(doc(db, 'activities', act1), {
    teacherId,
    title: 'Essay – My Routine (A2)',
    type: 'task',
    description: 'Escreva uma redação de 120 a 160 palavras descrevendo sua rotina semanal usando Present Simple e advérbios de frequência.',
    classId: cls1,
    className: 'A1 – Beginners',
    cefrLevel: 'A2',
    skill: 'writing',
    dueDate: isoDate(4),
    maxScore: 100,
    maxAttempts: 3,
    studentIds: [stu2, stu4],
    studentEmails: ['guilherme.costa@teacherhub.edu', 'lucas.ferreira@teacherhub.edu'],
    questions: [],
    status: 'published',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'activities', act2), {
    teacherId,
    title: 'Quiz – Places in the City & Travel (B1)',
    type: 'quiz',
    description: 'Avaliação objetiva com correção automática imediata sobre vocabulário urbano e viagens.',
    classId: cls2,
    className: 'B1 – Intermediate',
    cefrLevel: 'B1',
    skill: 'vocabulary',
    dueDate: isoDate(5),
    maxScore: 100,
    maxAttempts: 2,
    studentIds: [stu1, stu2],
    studentEmails: ['ana.silva@teacherhub.edu', 'guilherme.costa@teacherhub.edu'],
    questions: [
      {
        id: 'q1',
        prompt: 'Which place do you go to board an international flight?',
        type: 'objective',
        options: ['Departure gate', 'Bakery', 'Library', 'Crosswalk'],
        correctOptionIndex: 0,
        points: 50,
      },
      {
        id: 'q2',
        prompt: 'Choose the most polite request at a hotel reception:',
        type: 'objective',
        options: [
          'Give me a room now.',
          'Could I possibly check in a bit earlier?',
          'I want key fast.',
          'Where room is?',
        ],
        correctOptionIndex: 1,
        points: 50,
      },
    ],
    status: 'published',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // Submission ready for Annotation Studio
  const sub1 = generateSafeId('sub');
  batch.set(doc(db, 'submissions', sub1), {
    teacherId,
    activityId: act1,
    activityTitle: 'Essay – My Routine (A2)',
    studentId: stu2,
    studentName: 'Guilherme Costa',
    studentEmail: 'guilherme.costa@teacherhub.edu',
    classId: cls1,
    originalFileName: 'My_Routine_Guilherme.txt',
    originalFileType: 'TEXT',
    originalFileUrl: '',
    originalText:
      'My Daily Routine\n\nEvery morning I wakes up at 7:00 AM and drink a cup of coffee. After breakfast, I go to university by bus. Usually I have three classes in the morning.\n\nIn the afternoon, I study English and practice listening with podcasts. Twice a week, I plays soccer with my friends at the park.\n\nAt night, I cook dinner with my family and read a book before sleep. I really enjoy my routine because it helps me stay focused on my exchange program goal!',
    status: 'in_review',
    score: 84,
    maxScore: 100,
    generalFeedback: 'Ótima estrutura e clareza! Atenção apenas à conjugação do Present Simple na 1ª pessoa ("I wake up", "I play").',
    annotations: [
      {
        id: 'ann_init_1',
        tool: 'circle',
        page: 1,
        color: '#ef4444',
        x: 24,
        y: 23,
        width: 14,
        height: 6,
        text: 'Use "I wake up" (sem -s na 1ª pessoa)',
        author: teacherName,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'ann_init_2',
        tool: 'highlight',
        page: 1,
        color: '#facc15',
        x: 42,
        y: 52,
        width: 16,
        height: 5,
        text: 'Trocar "I plays" por "I play"',
        author: teacherName,
        createdAt: new Date().toISOString(),
      },
    ],
    pageComments: [
      {
        id: 'pc_1',
        page: 1,
        text: 'Excelente conclusão conectando a rotina ao objetivo de intercâmbio.',
        author: teacherName,
        createdAt: new Date().toISOString(),
      },
    ],
    answers: [],
    revisionHistory: [
      {
        version: 1,
        action: 'Enviado pelo aluno',
        actor: 'Guilherme Costa',
        status: 'submitted',
        timestamp: new Date().toISOString(),
      },
    ],
    attemptNumber: 1,
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // Links Collections
  const lnk1 = generateSafeId('lnk');
  const lnk2 = generateSafeId('lnk');
  const lnk3 = generateSafeId('lnk');
  batch.set(doc(db, 'links', lnk1), {
    teacherId,
    collectionName: 'Listening & Podcasts B2',
    title: 'BBC Learning English – 6 Minute English',
    url: 'https://www.bbc.co.uk/learningenglish/english/features/6-minute-english',
    description: 'Episódios curtos com vocabulário atual e transcrição para treino semanal.',
    category: 'Listening',
    icon: 'headphones',
    classId: cls3,
    className: 'B2 – Upper Intermediate',
    targetLabel: 'Turma B2',
    studentEmails: ['isabella.mendes@teacherhub.edu', 'ana.silva@teacherhub.edu'],
    orderIndex: 1,
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'links', lnk2), {
    teacherId,
    collectionName: 'Ferramentas do Professor',
    title: 'Cambridge Dictionary Online',
    url: 'https://dictionary.cambridge.org/',
    description: 'Consulta rápida de pronúncia britânica/americana e exemplos de uso CEFR.',
    category: 'Vocabulário',
    icon: 'book',
    classId: '',
    className: '',
    targetLabel: 'Todos os alunos',
    studentEmails: [
      'ana.silva@teacherhub.edu',
      'guilherme.costa@teacherhub.edu',
      'isabella.mendes@teacherhub.edu',
      'lucas.ferreira@teacherhub.edu',
    ],
    orderIndex: 2,
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'links', lnk3), {
    teacherId,
    collectionName: 'Listening & Podcasts B2',
    title: 'Listening – Airport Announcements Practice',
    url: 'https://learnenglish.britishcouncil.org/skills/listening',
    description: 'Treino interativo de anúncios de voo e diálogos reais de viagem.',
    category: 'Listening',
    icon: 'video',
    classId: cls2,
    className: 'B1 – Intermediate',
    targetLabel: 'Turma B1',
    studentEmails: ['ana.silva@teacherhub.edu', 'guilherme.costa@teacherhub.edu'],
    orderIndex: 3,
    status: 'active',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // Daily Tasks matching screenshot
  const tasksData = [
    { title: 'Corrigir 5 redações (A2)', completed: true },
    { title: 'Enviar material da próxima aula', completed: false },
    { title: 'Agendar quiz (B1)', completed: false },
    { title: 'Responder mensagens dos alunos', completed: false },
  ];
  tasksData.forEach((t) => {
    const tid = generateSafeId('tsk');
    batch.set(doc(db, 'tasks', tid), {
      teacherId,
      title: t.title,
      completed: t.completed,
      dueDate: isoDate(0),
      createdAt: now,
      updatedAt: now,
    });
  });

  // Messages
  const msg1 = generateSafeId('msg');
  batch.set(doc(db, 'messages', msg1), {
    teacherId,
    studentId: stu1,
    studentName: 'Ana Silva',
    studentEmail: 'ana.silva@teacherhub.edu',
    senderUid: teacherId,
    senderName: teacherName,
    senderRole: role,
    body: 'Olá Ana! Parabéns pelo excelente resultado no simulado de Listening desta semana. O material de Travel B1 já está disponível.',
    read: false,
    createdAt: now,
  });

  // Financial Records
  const fin1 = generateSafeId('fin');
  const fin2 = generateSafeId('fin');
  batch.set(doc(db, 'financialRecords', fin1), {
    teacherId,
    studentId: stu1,
    studentName: 'Ana Silva',
    studentEmail: 'ana.silva@teacherhub.edu',
    description: 'Mensalidade Dezembro — B1 Intermediate',
    amount: 420,
    dueDate: isoDate(-2),
    paidDate: isoDate(-2),
    status: 'paid',
    method: 'PIX',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'financialRecords', fin2), {
    teacherId,
    studentId: stu2,
    studentName: 'Guilherme Costa',
    studentEmail: 'guilherme.costa@teacherhub.edu',
    description: 'Mensalidade Dezembro — A1/B1 Combo',
    amount: 380,
    dueDate: isoDate(5),
    paidDate: '',
    status: 'pending',
    method: 'Cartão',
    deleted: false,
    createdAt: now,
    updatedAt: now,
  });

  // Notification
  const ntf1 = generateSafeId('ntf');
  batch.set(doc(db, 'notifications', ntf1), {
    teacherId,
    recipientEmail: normalizeEmail(teacherEmail),
    type: 'system',
    title: 'Workspace Teacher Hub Pro inicializado',
    message: 'Suas turmas CEFR, alunos, materiais, redação para correção e calendário foram salvos no Firestore.',
    read: false,
    linkView: 'dashboard',
    createdAt: now,
  });

  try {
    await batch.commit();
    await logAudit('INIT_WORKSPACE', 'system', 'Workspace inicial populado com registros reais no Firestore', teacherId, role);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch/initWorkspace');
  }
}

// ==================== STUDENT ACCESS SYNC HELPERS ====================
export interface SyncableResourceCollections {
  classes?: ClassRoom[];
  materials?: MaterialRecord[];
  links?: ResourceLink[];
  folders?: MaterialFolderRecord[];
  lessons?: LessonRecord[];
  activities?: ActivityRecord[];
}

export async function syncClassResourcesToStudents(
  classId: string,
  studentEmails: string[],
  collections: SyncableResourceCollections,
  role: UserRole = 'teacher'
): Promise<number> {
  const normEmails = Array.from(new Set(studentEmails.map(normalizeEmail).filter(Boolean))).slice(0, 80);
  if (!classId || normEmails.length === 0) return 0;

  let updatedCount = 0;

  for (const m of collections.materials || []) {
    if (m.deleted) continue;
    if (!(m.assignedClassIds || []).includes(classId)) continue;
    const existing = (m.studentEmails || []).map(normalizeEmail);
    const missing = normEmails.filter((em) => !existing.includes(em));
    if (missing.length > 0) {
      await updateMaterial(m.id, { studentEmails: Array.from(new Set([...existing, ...normEmails])).slice(0, 80) }, role);
      updatedCount++;
    }
  }

  for (const lnk of collections.links || []) {
    if (lnk.deleted) continue;
    const inClass = lnk.classId === classId || (lnk.assignedClassIds || []).includes(classId);
    if (!inClass) continue;
    const existing = (lnk.studentEmails || []).map(normalizeEmail);
    const missing = normEmails.filter((em) => !existing.includes(em));
    if (missing.length > 0) {
      await updateResourceLink(lnk.id, { studentEmails: Array.from(new Set([...existing, ...normEmails])).slice(0, 80) }, role);
      updatedCount++;
    }
  }

  for (const f of collections.folders || []) {
    if (f.deleted) continue;
    if (!(f.sharedClassIds || []).includes(classId)) continue;
    const existing = (f.sharedStudentEmails || []).map(normalizeEmail);
    const missing = normEmails.filter((em) => !existing.includes(em));
    if (missing.length > 0) {
      await updateMaterialFolder(
        f.id,
        { sharedStudentEmails: Array.from(new Set([...existing, ...normEmails])).slice(0, 80) },
        role
      );
      updatedCount++;
    }
  }

  for (const les of collections.lessons || []) {
    if (les.deleted) continue;
    if (les.classId !== classId) continue;
    const existing = (les.studentEmails || []).map(normalizeEmail);
    const missing = normEmails.filter((em) => !existing.includes(em));
    if (missing.length > 0) {
      await updateLesson(les.id, { studentEmails: Array.from(new Set([...existing, ...normEmails])).slice(0, 80) }, role);
      updatedCount++;
    }
  }

  for (const act of collections.activities || []) {
    if (act.deleted) continue;
    if (act.classId !== classId) continue;
    const existing = (act.studentEmails || []).map(normalizeEmail);
    const missing = normEmails.filter((em) => !existing.includes(em));
    if (missing.length > 0) {
      await updateActivity(act.id, { studentEmails: Array.from(new Set([...existing, ...normEmails])).slice(0, 80) }, role);
      updatedCount++;
    }
  }

  return updatedCount;
}

export async function propagateStudentEmailAcrossResources(
  studentId: string,
  oldEmail: string,
  newEmail: string,
  classIds: string[],
  collections: SyncableResourceCollections,
  role: UserRole = 'teacher'
): Promise<number> {
  const normOld = normalizeEmail(oldEmail || '');
  const normNew = normalizeEmail(newEmail || '');
  if (!normNew) return 0;

  let updatedCount = 0;

  const enrolledClassIds = new Set<string>(classIds || []);
  for (const cls of collections.classes || []) {
    if (cls.deleted) continue;
    const clsEmails = (cls.studentEmails || []).map(normalizeEmail);
    const isMember =
      enrolledClassIds.has(cls.id) ||
      (cls.studentIds || []).includes(studentId) ||
      (normOld && clsEmails.includes(normOld));
    if (isMember) {
      enrolledClassIds.add(cls.id);
      if (!clsEmails.includes(normNew)) {
        const nextEmails = Array.from(new Set([...clsEmails.filter((e) => e !== normOld), normNew])).slice(0, 80);
        const nextIds = Array.from(new Set([...(cls.studentIds || []), studentId])).slice(0, 80);
        await updateClassRoom(cls.id, { studentIds: nextIds, studentEmails: nextEmails }, role);
        updatedCount++;
      }
    }
  }

  for (const m of collections.materials || []) {
    if (m.deleted) continue;
    const emails = (m.studentEmails || []).map(normalizeEmail);
    const belongs =
      (m.assignedStudentIds || []).includes(studentId) ||
      (normOld && emails.includes(normOld)) ||
      (m.assignedClassIds || []).some((cid) => enrolledClassIds.has(cid));
    if (belongs && !emails.includes(normNew)) {
      const next = Array.from(new Set([...emails.filter((e) => e !== normOld), normNew])).slice(0, 80);
      await updateMaterial(m.id, { studentEmails: next }, role);
      updatedCount++;
    }
  }

  for (const lnk of collections.links || []) {
    if (lnk.deleted) continue;
    const emails = (lnk.studentEmails || []).map(normalizeEmail);
    const belongs =
      (normOld && emails.includes(normOld)) ||
      (lnk.classId && enrolledClassIds.has(lnk.classId)) ||
      (lnk.assignedClassIds || []).some((cid) => enrolledClassIds.has(cid));
    if (belongs && !emails.includes(normNew)) {
      const next = Array.from(new Set([...emails.filter((e) => e !== normOld), normNew])).slice(0, 80);
      await updateResourceLink(lnk.id, { studentEmails: next }, role);
      updatedCount++;
    }
  }

  for (const f of collections.folders || []) {
    if (f.deleted) continue;
    const emails = (f.sharedStudentEmails || []).map(normalizeEmail);
    const belongs =
      (f.sharedStudentIds || []).includes(studentId) ||
      (normOld && emails.includes(normOld)) ||
      (f.sharedClassIds || []).some((cid) => enrolledClassIds.has(cid));
    if (belongs && !emails.includes(normNew)) {
      const next = Array.from(new Set([...emails.filter((e) => e !== normOld), normNew])).slice(0, 80);
      await updateMaterialFolder(f.id, { sharedStudentEmails: next }, role);
      updatedCount++;
    }
  }

  for (const les of collections.lessons || []) {
    if (les.deleted) continue;
    const emails = (les.studentEmails || []).map(normalizeEmail);
    const belongs =
      (les.studentIds || []).includes(studentId) ||
      (normOld && emails.includes(normOld)) ||
      (les.classId && enrolledClassIds.has(les.classId));
    if (belongs && !emails.includes(normNew)) {
      const next = Array.from(new Set([...emails.filter((e) => e !== normOld), normNew])).slice(0, 80);
      await updateLesson(les.id, { studentEmails: next }, role);
      updatedCount++;
    }
  }

  for (const act of collections.activities || []) {
    if (act.deleted) continue;
    const emails = (act.studentEmails || []).map(normalizeEmail);
    const belongs =
      (act.studentIds || []).includes(studentId) ||
      (normOld && emails.includes(normOld)) ||
      (act.classId && enrolledClassIds.has(act.classId));
    if (belongs && !emails.includes(normNew)) {
      const next = Array.from(new Set([...emails.filter((e) => e !== normOld), normNew])).slice(0, 80);
      await updateActivity(act.id, { studentEmails: next }, role);
      updatedCount++;
    }
  }

  return updatedCount;
}

// ==================== ACCESS AUDIT & LOGISTICS HELPERS ====================
export async function revokeStudentFromMaterial(
  mat: MaterialRecord,
  emailToRemove: string,
  studentIdToRemove?: string,
  role: UserRole = 'teacher'
) {
  const norm = normalizeEmail(emailToRemove);
  const nextEmails = (mat.studentEmails || []).map(normalizeEmail).filter((e) => e && e !== norm);
  const nextIds = studentIdToRemove
    ? (mat.assignedStudentIds || []).filter((id) => id !== studentIdToRemove)
    : mat.assignedStudentIds || [];
  await updateMaterial(
    mat.id,
    {
      studentEmails: nextEmails,
      assignedStudentIds: nextIds,
      accessLevel: nextEmails.length === 0 ? 'private' : mat.accessLevel || 'class',
    },
    role
  );
}

export async function revokeStudentFromLink(
  lnk: ResourceLink,
  emailToRemove: string,
  role: UserRole = 'teacher'
) {
  const norm = normalizeEmail(emailToRemove);
  const nextEmails = (lnk.studentEmails || []).map(normalizeEmail).filter((e) => e && e !== norm);
  const nextLabel =
    nextEmails.length === 0
      ? 'Privado (Só Professor)'
      : lnk.targetLabel === 'Todos os alunos'
        ? `${nextEmails.length} aluno(s) autorizado(s)`
        : lnk.targetLabel || `${nextEmails.length} aluno(s) autorizado(s)`;
  await updateResourceLink(
    lnk.id,
    {
      studentEmails: nextEmails,
      targetLabel: nextLabel,
      classId: nextEmails.length === 0 ? '' : lnk.classId || '',
      className: nextEmails.length === 0 ? '' : lnk.className || '',
      assignedClassIds: nextEmails.length === 0 ? [] : lnk.assignedClassIds || [],
    },
    role
  );
}

export async function revokeStudentFromFolderCascade(
  payload: {
    folderDoc?: MaterialFolderRecord | null;
    folderMaterials: MaterialRecord[];
    folderLinks: ResourceLink[];
    emailToRemove: string;
    studentIdToRemove?: string;
  },
  role: UserRole = 'teacher'
): Promise<number> {
  const norm = normalizeEmail(payload.emailToRemove);
  if (!norm) return 0;
  let updated = 0;

  if (payload.folderDoc) {
    const existingEmails = (payload.folderDoc.sharedStudentEmails || []).map(normalizeEmail);
    if (existingEmails.includes(norm)) {
      const nextEmails = existingEmails.filter((e) => e !== norm);
      const nextIds = payload.studentIdToRemove
        ? (payload.folderDoc.sharedStudentIds || []).filter((id) => id !== payload.studentIdToRemove)
        : payload.folderDoc.sharedStudentIds || [];
      await updateMaterialFolder(
        payload.folderDoc.id,
        {
          sharedStudentEmails: nextEmails,
          sharedStudentIds: nextIds,
          sharedClassIds: nextEmails.length === 0 ? [] : payload.folderDoc.sharedClassIds || [],
        },
        role
      );
      updated++;
    }
  }

  for (const mat of payload.folderMaterials) {
    if ((mat.studentEmails || []).map(normalizeEmail).includes(norm)) {
      await revokeStudentFromMaterial(mat, norm, payload.studentIdToRemove, role);
      updated++;
    }
  }

  for (const lnk of payload.folderLinks) {
    if ((lnk.studentEmails || []).map(normalizeEmail).includes(norm)) {
      await revokeStudentFromLink(lnk, norm, role);
      updated++;
    }
  }

  return updated;
}

export async function reassignFolderAccess(
  teacherId: string,
  payload: {
    folderName: string;
    folderDoc?: MaterialFolderRecord | null;
    folderMaterials: MaterialRecord[];
    folderLinks: ResourceLink[];
    classIds: string[];
    studentIds: string[];
    studentEmails: string[];
    targetLabel: string;
  },
  role: UserRole = 'teacher'
) {
  const normEmails = Array.from(new Set(payload.studentEmails.map(normalizeEmail).filter(Boolean))).slice(0, 80);
  const classIds = Array.from(new Set(payload.classIds)).slice(0, 50);
  const studentIds = Array.from(new Set(payload.studentIds)).slice(0, 80);

  if (payload.folderDoc) {
    await updateMaterialFolder(
      payload.folderDoc.id,
      {
        sharedClassIds: classIds,
        sharedStudentIds: studentIds,
        sharedStudentEmails: normEmails,
      },
      role
    );
  } else if (normEmails.length > 0) {
    await createMaterialFolder(
      teacherId,
      {
        name: payload.folderName,
        description: '',
        color: '#7c3aed',
        sharedClassIds: classIds,
        sharedStudentIds: studentIds,
        sharedStudentEmails: normEmails,
      },
      role
    );
  }

  for (const mat of payload.folderMaterials) {
    await updateMaterial(
      mat.id,
      {
        assignedClassIds: classIds,
        assignedStudentIds: studentIds,
        studentEmails: normEmails,
        accessLevel: normEmails.length === 0 ? 'private' : 'class',
      },
      role
    );
  }

  for (const lnk of payload.folderLinks) {
    await updateResourceLink(
      lnk.id,
      {
        assignedClassIds: classIds,
        classId: classIds[0] || '',
        className: classIds.length > 0 ? payload.targetLabel : '',
        targetLabel: normEmails.length === 0 ? 'Privado (Só Professor)' : payload.targetLabel,
        studentEmails: normEmails,
      },
      role
    );
  }

  await logAudit(
    'REASSIGN_FOLDER_ACCESS',
    'folder',
    `Permissões da pasta "${payload.folderName}" atualizadas para ${normEmails.length} aluno(s)`,
    payload.folderDoc?.id || payload.folderName,
    role
  );
}

export async function transferItemToStudent(
  payload: {
    kind: 'folder' | 'material' | 'link';
    folderDoc?: MaterialFolderRecord | null;
    folderMaterials?: MaterialRecord[];
    folderLinks?: ResourceLink[];
    material?: MaterialRecord | null;
    link?: ResourceLink | null;
    fromEmail: string;
    toStudent: StudentRecord;
  },
  role: UserRole = 'teacher'
) {
  const normFrom = normalizeEmail(payload.fromEmail);
  const normTo = normalizeEmail(payload.toStudent.studentEmail || payload.toStudent.email);
  if (!normTo) return;

  if (payload.kind === 'folder') {
    if (payload.folderDoc) {
      const nextEmails = Array.from(
        new Set([...(payload.folderDoc.sharedStudentEmails || []).map(normalizeEmail).filter((e) => e !== normFrom), normTo])
      ).slice(0, 80);
      const nextIds = Array.from(new Set([...(payload.folderDoc.sharedStudentIds || []), payload.toStudent.id])).slice(0, 80);
      await updateMaterialFolder(
        payload.folderDoc.id,
        { sharedStudentEmails: nextEmails, sharedStudentIds: nextIds },
        role
      );
    }
    for (const m of payload.folderMaterials || []) {
      const nextEmails = Array.from(
        new Set([...(m.studentEmails || []).map(normalizeEmail).filter((e) => e !== normFrom), normTo])
      ).slice(0, 80);
      const nextIds = Array.from(new Set([...(m.assignedStudentIds || []), payload.toStudent.id])).slice(0, 80);
      await updateMaterial(m.id, { studentEmails: nextEmails, assignedStudentIds: nextIds, accessLevel: 'class' }, role);
    }
    for (const lnk of payload.folderLinks || []) {
      const nextEmails = Array.from(
        new Set([...(lnk.studentEmails || []).map(normalizeEmail).filter((e) => e !== normFrom), normTo])
      ).slice(0, 80);
      await updateResourceLink(
        lnk.id,
        {
          studentEmails: nextEmails,
          targetLabel: nextEmails.length === 1 ? `Aluno: ${payload.toStudent.fullName}` : `${nextEmails.length} aluno(s) autorizado(s)`,
        },
        role
      );
    }
    return;
  }

  if (payload.kind === 'material' && payload.material) {
    const nextEmails = Array.from(
      new Set([...(payload.material.studentEmails || []).map(normalizeEmail).filter((e) => e !== normFrom), normTo])
    ).slice(0, 80);
    const nextIds = Array.from(new Set([...(payload.material.assignedStudentIds || []), payload.toStudent.id])).slice(0, 80);
    await updateMaterial(
      payload.material.id,
      { studentEmails: nextEmails, assignedStudentIds: nextIds, accessLevel: 'class' },
      role
    );
    return;
  }

  if (payload.kind === 'link' && payload.link) {
    const nextEmails = Array.from(
      new Set([...(payload.link.studentEmails || []).map(normalizeEmail).filter((e) => e !== normFrom), normTo])
    ).slice(0, 80);
    await updateResourceLink(
      payload.link.id,
      {
        studentEmails: nextEmails,
        targetLabel: nextEmails.length === 1 ? `Aluno: ${payload.toStudent.fullName}` : `${nextEmails.length} aluno(s) autorizado(s)`,
      },
      role
    );
  }
}

export async function removeStudentAccessFromClassResources(
  classId: string,
  studentId: string,
  studentEmail: string,
  otherEnrolledClassIds: string[],
  collections: SyncableResourceCollections,
  role: UserRole = 'teacher'
): Promise<number> {
  const norm = normalizeEmail(studentEmail);
  if (!classId || !norm) return 0;
  let updated = 0;

  for (const m of collections.materials || []) {
    if (m.deleted) continue;
    const clsIds = m.assignedClassIds || [];
    if (!clsIds.includes(classId)) continue;
    const stillViaOtherClass = clsIds.some((cid) => cid !== classId && otherEnrolledClassIds.includes(cid));
    if (stillViaOtherClass) continue;
    if ((m.studentEmails || []).map(normalizeEmail).includes(norm)) {
      await revokeStudentFromMaterial(m, norm, studentId, role);
      updated++;
    }
  }

  for (const lnk of collections.links || []) {
    if (lnk.deleted) continue;
    const clsIds = lnk.assignedClassIds?.length ? lnk.assignedClassIds : lnk.classId ? [lnk.classId] : [];
    if (!clsIds.includes(classId)) continue;
    const stillViaOtherClass = clsIds.some((cid) => cid !== classId && otherEnrolledClassIds.includes(cid));
    if (stillViaOtherClass) continue;
    if ((lnk.studentEmails || []).map(normalizeEmail).includes(norm)) {
      await revokeStudentFromLink(lnk, norm, role);
      updated++;
    }
  }

  for (const f of collections.folders || []) {
    if (f.deleted) continue;
    const clsIds = f.sharedClassIds || [];
    if (!clsIds.includes(classId)) continue;
    const stillViaOtherClass = clsIds.some((cid) => cid !== classId && otherEnrolledClassIds.includes(cid));
    if (stillViaOtherClass) continue;
    const existing = (f.sharedStudentEmails || []).map(normalizeEmail);
    if (existing.includes(norm)) {
      await updateMaterialFolder(
        f.id,
        {
          sharedStudentEmails: existing.filter((e) => e !== norm),
          sharedStudentIds: (f.sharedStudentIds || []).filter((id) => id !== studentId),
        },
        role
      );
      updated++;
    }
  }

  for (const les of collections.lessons || []) {
    if (les.deleted || les.classId !== classId) continue;
    const existing = (les.studentEmails || []).map(normalizeEmail);
    if (existing.includes(norm)) {
      await updateLesson(
        les.id,
        {
          studentEmails: existing.filter((e) => e !== norm),
          studentIds: (les.studentIds || []).filter((id) => id !== studentId),
        },
        role
      );
      updated++;
    }
  }

  for (const act of collections.activities || []) {
    if (act.deleted || act.classId !== classId) continue;
    const existing = (act.studentEmails || []).map(normalizeEmail);
    if (existing.includes(norm)) {
      await updateActivity(
        act.id,
        {
          studentEmails: existing.filter((e) => e !== norm),
          studentIds: (act.studentIds || []).filter((id) => id !== studentId),
        },
        role
      );
      updated++;
    }
  }

  return updated;
}

