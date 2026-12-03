import React, { createContext, useContext, useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from './AuthContext';
import {
  ActivityRecord,
  AppSettingRecord,
  AuditLogRecord,
  ClassRoom,
  DailyTask,
  FinancialRecord,
  LessonRecord,
  MaterialAssignment,
  MaterialFolderRecord,
  MaterialRecord,
  MaterialTrackingRecord,
  MessageRecord,
  NotificationRecord,
  ResourceLink,
  StudentRecord,
  SubmissionRecord,
  SubscriptionRecord,
  UserProfile,
} from '../types/lms';
import { normalizeEmail } from '../utils/security';

interface DataContextValue {
  profiles: UserProfile[];
  students: StudentRecord[];
  classes: ClassRoom[];
  lessons: LessonRecord[];
  materials: MaterialRecord[];
  folders: MaterialFolderRecord[];
  materialTrackings: MaterialTrackingRecord[];
  materialAssignments: MaterialAssignment[];
  activities: ActivityRecord[];
  submissions: SubmissionRecord[];
  links: ResourceLink[];
  tasks: DailyTask[];
  messages: MessageRecord[];
  notifications: NotificationRecord[];
  financialRecords: FinancialRecord[];
  subscriptions: SubscriptionRecord[];
  auditLogs: AuditLogRecord[];
  settings: AppSettingRecord[];
  loadingData: boolean;
}

const DataContext = createContext<DataContextValue | null>(null);

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser, profile, isSuperAdmin } = useAuth();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [lessons, setLessons] = useState<LessonRecord[]>([]);
  const [materials, setMaterials] = useState<MaterialRecord[]>([]);
  const [folders, setFolders] = useState<MaterialFolderRecord[]>([]);
  const [materialTrackings, setMaterialTrackings] = useState<MaterialTrackingRecord[]>([]);
  const [materialAssignments, setMaterialAssignments] = useState<MaterialAssignment[]>([]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [links, setLinks] = useState<ResourceLink[]>([]);
  const [tasks, setTasks] = useState<DailyTask[]>([]);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [financialRecords, setFinancialRecords] = useState<FinancialRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [settings, setSettings] = useState<AppSettingRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  useEffect(() => {
    if (!firebaseUser || !profile) {
      setProfiles([]);
      setStudents([]);
      setClasses([]);
      setLessons([]);
      setMaterials([]);
      setFolders([]);
      setMaterialTrackings([]);
      setMaterialAssignments([]);
      setActivities([]);
      setSubmissions([]);
      setLinks([]);
      setTasks([]);
      setMessages([]);
      setNotifications([]);
      setFinancialRecords([]);
      setSubscriptions([]);
      setAuditLogs([]);
      setSettings([]);
      setLoadingData(false);
      return;
    }

    setLoadingData(true);
    const uid = firebaseUser.uid;
    const email = normalizeEmail(firebaseUser.email || '');
    const isStudentOnly = !isSuperAdmin && profile.role === 'student';

    const unsubs: (() => void)[] = [];

    const bindCollection = <T extends { id: string }>(
      path: string,
      q: ReturnType<typeof query>,
      setter: React.Dispatch<React.SetStateAction<T[]>>
    ) => {
      const unsub = onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id } as T));
          setter(items);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, path);
        }
      );
      unsubs.push(unsub);
    };

    if (isSuperAdmin) {
      bindCollection<UserProfile>('profiles', query(collection(db, 'profiles')), setProfiles);
      bindCollection<StudentRecord>('students', query(collection(db, 'students')), setStudents);
      bindCollection<ClassRoom>('classes', query(collection(db, 'classes')), setClasses);
      bindCollection<LessonRecord>('lessons', query(collection(db, 'lessons')), setLessons);
      bindCollection<MaterialRecord>('materials', query(collection(db, 'materials')), setMaterials);
      bindCollection<MaterialFolderRecord>('folders', query(collection(db, 'folders')), setFolders);
      bindCollection<MaterialTrackingRecord>('materialTrackings', query(collection(db, 'materialTrackings')), setMaterialTrackings);
      bindCollection<MaterialAssignment>('materialAssignments', query(collection(db, 'materialAssignments')), setMaterialAssignments);
      bindCollection<ActivityRecord>('activities', query(collection(db, 'activities')), setActivities);
      bindCollection<SubmissionRecord>('submissions', query(collection(db, 'submissions')), setSubmissions);
      bindCollection<ResourceLink>('links', query(collection(db, 'links')), setLinks);
      bindCollection<DailyTask>('tasks', query(collection(db, 'tasks')), setTasks);
      bindCollection<MessageRecord>('messages', query(collection(db, 'messages')), setMessages);
      bindCollection<NotificationRecord>('notifications', query(collection(db, 'notifications')), setNotifications);
      bindCollection<FinancialRecord>('financialRecords', query(collection(db, 'financialRecords')), setFinancialRecords);
      bindCollection<SubscriptionRecord>('subscriptions', query(collection(db, 'subscriptions')), setSubscriptions);
      bindCollection<AuditLogRecord>('auditLogs', query(collection(db, 'auditLogs')), setAuditLogs);
      bindCollection<AppSettingRecord>('settings', query(collection(db, 'settings')), setSettings);
    } else if (isStudentOnly) {
      bindCollection<UserProfile>('profiles', query(collection(db, 'profiles'), where('uid', '==', uid)), setProfiles);
      bindCollection<StudentRecord>('students', query(collection(db, 'students'), where('studentEmail', '==', email)), setStudents);
      bindCollection<ClassRoom>('classes', query(collection(db, 'classes'), where('studentEmails', 'array-contains', email)), setClasses);
      bindCollection<LessonRecord>('lessons', query(collection(db, 'lessons'), where('studentEmails', 'array-contains', email)), setLessons);
      bindCollection<MaterialRecord>('materials', query(collection(db, 'materials'), where('studentEmails', 'array-contains', email)), setMaterials);
      bindCollection<MaterialFolderRecord>('folders', query(collection(db, 'folders'), where('sharedStudentEmails', 'array-contains', email)), setFolders);
      bindCollection<MaterialTrackingRecord>('materialTrackings', query(collection(db, 'materialTrackings'), where('studentEmail', '==', email)), setMaterialTrackings);
      bindCollection<MaterialAssignment>('materialAssignments', query(collection(db, 'materialAssignments'), where('studentEmails', 'array-contains', email)), setMaterialAssignments);
      bindCollection<ActivityRecord>('activities', query(collection(db, 'activities'), where('studentEmails', 'array-contains', email)), setActivities);
      bindCollection<SubmissionRecord>('submissions', query(collection(db, 'submissions'), where('studentEmail', '==', email)), setSubmissions);
      bindCollection<ResourceLink>('links', query(collection(db, 'links'), where('studentEmails', 'array-contains', email)), setLinks);
      bindCollection<MessageRecord>('messages', query(collection(db, 'messages'), where('studentEmail', '==', email)), setMessages);
      bindCollection<NotificationRecord>('notifications', query(collection(db, 'notifications'), where('recipientEmail', '==', email)), setNotifications);
    } else {
      // Teacher scoped strictly to own teacherId
      bindCollection<UserProfile>('profiles', query(collection(db, 'profiles'), where('uid', '==', uid)), setProfiles);
      bindCollection<StudentRecord>('students', query(collection(db, 'students'), where('teacherId', '==', uid)), setStudents);
      bindCollection<ClassRoom>('classes', query(collection(db, 'classes'), where('teacherId', '==', uid)), setClasses);
      bindCollection<LessonRecord>('lessons', query(collection(db, 'lessons'), where('teacherId', '==', uid)), setLessons);
      bindCollection<MaterialRecord>('materials', query(collection(db, 'materials'), where('teacherId', '==', uid)), setMaterials);
      bindCollection<MaterialFolderRecord>('folders', query(collection(db, 'folders'), where('teacherId', '==', uid)), setFolders);
      bindCollection<MaterialTrackingRecord>('materialTrackings', query(collection(db, 'materialTrackings'), where('teacherId', '==', uid)), setMaterialTrackings);
      bindCollection<MaterialAssignment>('materialAssignments', query(collection(db, 'materialAssignments'), where('teacherId', '==', uid)), setMaterialAssignments);
      bindCollection<ActivityRecord>('activities', query(collection(db, 'activities'), where('teacherId', '==', uid)), setActivities);
      bindCollection<SubmissionRecord>('submissions', query(collection(db, 'submissions'), where('teacherId', '==', uid)), setSubmissions);
      bindCollection<ResourceLink>('links', query(collection(db, 'links'), where('teacherId', '==', uid)), setLinks);
      bindCollection<DailyTask>('tasks', query(collection(db, 'tasks'), where('teacherId', '==', uid)), setTasks);
      bindCollection<MessageRecord>('messages', query(collection(db, 'messages'), where('teacherId', '==', uid)), setMessages);
      bindCollection<NotificationRecord>('notifications', query(collection(db, 'notifications'), where('teacherId', '==', uid)), setNotifications);
      bindCollection<FinancialRecord>('financialRecords', query(collection(db, 'financialRecords'), where('teacherId', '==', uid)), setFinancialRecords);
      bindCollection<SubscriptionRecord>('subscriptions', query(collection(db, 'subscriptions'), where('userId', '==', uid)), setSubscriptions);
      bindCollection<AppSettingRecord>('settings', query(collection(db, 'settings'), where('ownerId', '==', uid)), setSettings);
    }

    const timer = setTimeout(() => setLoadingData(false), 450);

    return () => {
      clearTimeout(timer);
      unsubs.forEach((fn) => fn());
    };
  }, [firebaseUser, profile, isSuperAdmin]);

  return (
    <DataContext.Provider
      value={{
        profiles,
        students,
        classes,
        lessons,
        materials,
        folders,
        materialTrackings,
        materialAssignments,
        activities,
        submissions,
        links,
        tasks,
        messages,
        notifications,
        financialRecords,
        subscriptions,
        auditLogs,
        settings,
        loadingData,
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside DataProvider');
  return ctx;
}
