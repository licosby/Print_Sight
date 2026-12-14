import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  EmployeePreferencesRecord,
  sanitizeEmployeePreferences,
  ThemePreference,
} from './utils/preferencesValidation';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

/**
 * Startup connectivity validation required by Firebase integration guidelines.
 */
export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function signInEmployeeWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutEmployee() {
  return firebaseSignOut(auth);
}

/**
 * Loads the signed-in employee's preferences document from Firestore.
 */
export async function fetchEmployeePreferences(
  uid: string
): Promise<EmployeePreferencesRecord | null> {
  const path = `employeePreferences/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'employeePreferences', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return sanitizeEmployeePreferences({
      userId: uid,
      displayName: typeof data.displayName === 'string' ? data.displayName : 'HP Employee',
      department: typeof data.department === 'string' ? data.department : 'Additive Manufacturing',
      themeMode: (data.themeMode as ThemePreference) ?? 'light',
      activeMaterialId:
        typeof data.activeMaterialId === 'string' ? data.activeMaterialId : 'pla-standard',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Creates or updates the signed-in employee's preferences in Firestore adhering strictly
 * to the Eight Pillars blueprint (immutable createdAt/userId, serverTimestamp(), action keys).
 */
export async function saveEmployeePreferences(
  record: EmployeePreferencesRecord,
  docExists: boolean
): Promise<void> {
  const clean = sanitizeEmployeePreferences(record);
  const path = `employeePreferences/${clean.userId}`;
  const ref = doc(db, 'employeePreferences', clean.userId);

  if (!docExists) {
    try {
      await setDoc(ref, {
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  try {
    await updateDoc(ref, {
      displayName: clean.displayName,
      department: clean.department,
      themeMode: clean.themeMode,
      activeMaterialId: clean.activeMaterialId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveEmployeeThemeMode(
  uid: string,
  themeMode: ThemePreference,
  fallbackRecord: EmployeePreferencesRecord,
  docExists: boolean
): Promise<void> {
  if (!docExists) {
    await saveEmployeePreferences({ ...fallbackRecord, themeMode }, false);
    return;
  }
  const path = `employeePreferences/${uid}`;
  try {
    await updateDoc(doc(db, 'employeePreferences', uid), {
      themeMode,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
