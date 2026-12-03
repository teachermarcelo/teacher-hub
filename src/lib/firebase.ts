import { deleteApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const SUPER_ADMIN_EMAIL = 'marcellospropaganda@gmail.com';

export interface ProvisionAccountResult {
  ok: boolean;
  uid?: string;
  code?: string;
  message: string;
}

/**
 * Provisions a real Firebase Email/Password account using a secondary isolated
 * Firebase App instance so the currently logged-in Teacher/Admin session is never interrupted.
 */
export async function provisionEmailPasswordAccount(
  email: string,
  password: string,
  displayName: string
): Promise<ProvisionAccountResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, code: 'auth/invalid-email', message: 'Informe um endereço de e-mail válido.' };
  }
  if (!password || password.length < 6) {
    return { ok: false, code: 'auth/weak-password', message: 'A senha deve ter pelo menos 6 caracteres.' };
  }

  const secondaryName = `thp-provisioner-${Date.now()}`;
  const existing = getApps().find((a) => a.name === secondaryName);
  const secondaryApp = existing || initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 120) });
    }
    const uid = cred.user.uid;
    await signOut(secondaryAuth);
    return {
      ok: true,
      uid,
      message: `Acesso criado para ${cleanEmail}. O aluno já pode entrar com e-mail e senha.`,
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || 'unknown';
    if (code === 'auth/email-already-in-use') {
      return {
        ok: false,
        code,
        message: 'Este e-mail já possui login cadastrado. Você pode enviar um link de redefinição de senha.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        code,
        message:
          'O provedor "E-mail/senha" ainda não foi ativado no Console do Firebase (Authentication > Sign-in method > E-mail/senha).',
      };
    }
    if (code === 'auth/invalid-email') {
      return { ok: false, code, message: 'Formato de e-mail inválido.' };
    }
    if (code === 'auth/weak-password') {
      return { ok: false, code, message: 'Senha muito fraca. Utilize ao menos 6 caracteres.' };
    }
    return {
      ok: false,
      code,
      message: 'Não foi possível criar o acesso agora. Tente novamente.',
    };
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore cleanup signout error
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // Ignore cleanup delete error
    }
  }
}

export async function sendAccountPasswordReset(email: string): Promise<{ ok: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, message: 'Informe um e-mail válido.' };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return { ok: true, message: `Link de redefinição enviado para ${cleanEmail}.` };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/user-not-found') {
      return { ok: false, message: 'Nenhuma conta com senha encontrada para este e-mail.' };
    }
    return { ok: false, message: 'Não foi possível enviar o e-mail de redefinição.' };
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
