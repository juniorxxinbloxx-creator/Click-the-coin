import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { resolveApiUrl } from './apiConfig';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
};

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

export async function reportAuthDiagnosticToServer(payload: {
  context: string;
  operationType?: OperationType | string;
  path?: string | null;
  code?: string;
  summary: string;
}): Promise<void> {
  if (typeof fetch !== 'function') return;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    await fetch(resolveApiUrl('/api/logs/auth-error'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        context: payload.context,
        operationType: payload.operationType || '',
        path: payload.path || '',
        code: payload.code || '',
        summary: payload.summary,
      }),
    }).catch(() => {});
  } catch {
    // Ignore logging transport errors
  }
}

export function getFriendlyErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';

  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Please sign in instead.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in window was closed before completing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Pop-up sign-in was blocked by your browser. Please allow pop-ups or sign in with email and password.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Google Sign-In is not yet enabled for this hosting domain. Please sign in with email and password.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is disabled on this Firebase project. Contact the administrator.';
  }

  // Never expose raw JSON FirestoreErrorInfo dumps or Firebase SDK internals to users
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed.error && /permission|insufficient/i.test(parsed.error)) {
        return 'Account setup could not be authorized. Please sign out, sign back in, and try again.';
      }
      return fallback;
    } catch {
      return fallback;
    }
  }

  if (/missing or insufficient permissions|permission-denied/i.test(raw)) {
    return 'Account setup could not be authorized. Please sign out, sign back in, and try again.';
  }
  if (raw.startsWith('Firebase:') || raw.includes('(auth/')) {
    return fallback;
  }

  return raw || fallback;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  void reportAuthDiagnosticToServer({
    context: 'firestore_operation_error',
    operationType,
    path,
    summary: errInfo.error,
  });
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
