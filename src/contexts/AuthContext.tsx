import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { auth, db, googleProvider, SUPER_ADMIN_EMAIL } from '../lib/firebase';
import { UserProfile, UserRole } from '../types/lms';
import { createProfileRecord } from '../services/firestoreService';
import { normalizeEmail } from '../utils/security';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  loading: boolean;
  activePortal: UserRole;
  setActivePortal: (portal: UserRole) => void;
  previewStudentEmail: string | null;
  setPreviewStudentEmail: (email: string | null) => void;
  isSuperAdmin: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  authError: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePortal, setActivePortal] = useState<UserRole>('teacher');
  const [previewStudentEmail, setPreviewStudentEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const isSuperAdmin =
    Boolean(firebaseUser?.emailVerified) &&
    normalizeEmail(firebaseUser?.email || '') === SUPER_ADMIN_EMAIL;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (!user) {
        setProfile(null);
        setLoading(false);
        return;
      }

      try {
        const profileRef = doc(db, 'profiles', user.uid);
        const snap = await getDoc(profileRef);
        const emailNorm = normalizeEmail(user.email || '');
        const superAdmin = Boolean(user.emailVerified) && emailNorm === SUPER_ADMIN_EMAIL;

        if (snap.exists()) {
          const data = snap.data() as Omit<UserProfile, 'id'>;
          const loaded: UserProfile = { id: snap.id, ...data };
          setProfile(loaded);
          if (superAdmin) {
            setActivePortal('teacher');
          } else {
            setActivePortal(loaded.role);
          }
        } else {
          // Determine initial role: superAdmin -> admin, existing student email -> student, else teacher
          let assignedRole: UserRole = superAdmin ? 'admin' : 'teacher';
          if (!superAdmin && emailNorm) {
            try {
              const stuQ = query(collection(db, 'students'), where('studentEmail', '==', emailNorm));
              const stuSnap = await getDocs(stuQ);
              if (!stuSnap.empty) {
                assignedRole = 'student';
              }
            } catch {
              // Default to teacher if no student record matches
            }
          }

          await createProfileRecord(user.uid, {
            uid: user.uid,
            displayName: user.displayName || emailNorm.split('@')[0] || 'Usuário',
            email: emailNorm,
            photoUrl: user.photoURL || '',
            role: assignedRole,
            status: 'active',
            plan: superAdmin ? 'pro' : 'free',
            phone: '',
            storageUsedMb: 0,
          });

          const createdSnap = await getDoc(profileRef);
          if (createdSnap.exists()) {
            const loaded = { id: createdSnap.id, ...(createdSnap.data() as Omit<UserProfile, 'id'>) };
            setProfile(loaded);
            setActivePortal(superAdmin ? 'teacher' : loaded.role);
          }
        }
      } catch (err) {
        console.error('Auth profile sync error:', err);
        setAuthError('Não foi possível sincronizar seu perfil. Tente novamente.');
      } finally {
        setLoading(false);
      }
    });

    return () => unsub();
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao autenticar com Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Erro ao entrar com Google. Verifique se pop-ups estão permitidos.');
      }
    }
  };

  const signInWithEmail = async (email: string, password: string): Promise<boolean> => {
    setAuthError(null);
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !password) {
      setAuthError('Informe seu e-mail e senha para entrar.');
      return false;
    }
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
      return true;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setAuthError('E-mail ou senha incorretos. Confira os dados enviados pelo seu professor.');
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError('Login por E-mail/Senha precisa estar ativado no Console do Firebase.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.');
      } else {
        setAuthError('Não foi possível fazer login com e-mail e senha.');
      }
      return false;
    }
  };

  const logout = async () => {
    setPreviewStudentEmail(null);
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        loading,
        activePortal,
        setActivePortal,
        previewStudentEmail,
        setPreviewStudentEmail,
        isSuperAdmin,
        signInWithGoogle,
        signInWithEmail,
        logout,
        authError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
