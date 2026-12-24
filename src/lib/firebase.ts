import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  initializeFirestore,
  type DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const FIRESTORE_DATABASE_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-2424c0ac-9187-417c-9588-6f01ddb8dc55';
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true,
  },
  FIRESTORE_DATABASE_ID,
);
export const auth = getAuth(app);

// Primary Google Sign-In provider (basic email/profile only; shows full Gmail account chooser without Drive verification blocks)
export const googleSignInProvider = new GoogleAuthProvider();
googleSignInProvider.setCustomParameters({ prompt: 'select_account' });

// Separate Google Drive provider used only when the user connects Google Drive backup from Library
export const googleDriveProvider = new GoogleAuthProvider();
googleDriveProvider.addScope('https://www.googleapis.com/auth/drive.file');
googleDriveProvider.setCustomParameters({ prompt: 'consent select_account' });

export const googleProvider = googleSignInProvider;

// In-memory Google Drive access token cache (never stored in localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;

export function setDriveAccessToken(token: string | null): void {
  cachedDriveAccessToken = token;
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

// Automatically wake Firestore back up if the browser briefly drops offline and reconnects
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void enableNetwork(db).catch(() => {
      // ignore transient reconnect errors
    });
  });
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
  path: string | null,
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Single deduplicated startup connection check & public branding read
let startupCheckPromise: Promise<DocumentData | null> | null = null;

export async function testConnection(retryCount = 1): Promise<DocumentData | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    console.warn('Device appears offline; Firestore will reconnect automatically when online.');
    return null;
  }
  try {
    const snap = await getDocFromServer(doc(db, 'appConfig', 'branding'));
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline') || msg.includes('unavailable')) {
      if (retryCount > 0) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        return testConnection(retryCount - 1);
      }
      console.warn(
        'Cloud Firestore could not be reached right now. Check your internet connection or firewall/VPN settings; data will sync automatically once connected.',
      );
    }
    return null;
  }
}

export function getInitialBranding(): Promise<DocumentData | null> {
  if (!startupCheckPromise) {
    startupCheckPromise = testConnection(1);
  }
  return startupCheckPromise;
}

void getInitialBranding();
