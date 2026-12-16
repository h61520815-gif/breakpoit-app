import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import {
  Firestore,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const VERCEL_AUTH_DOMAIN = 'breakpoit-app-o8go.vercel.app';

function resolveAuthDomain(): string {
  if (typeof window === 'undefined') {
    return VERCEL_AUTH_DOMAIN;
  }
  const { hostname } = window.location;
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname.endsWith('.run.app')
  ) {
    return firebaseConfig.authDomain;
  }
  return hostname;
}

const app = initializeApp({
  ...firebaseConfig,
  authDomain: resolveAuthDomain(),
});

// Genuine Firestore permission/query errors are caught, logged, and rethrown via
// handleFirestoreError(); silence noisy internal SDK reconnect warnings on transient blips.
setLogLevel('silent');

function createFirestoreClient(): Firestore {
  const isBrowser = typeof window !== 'undefined';
  const canPersist = isBrowser && typeof indexedDB !== 'undefined';
  const transportSettings = isBrowser
    ? { experimentalForceLongPolling: true }
    : {};

  try {
    return initializeFirestore(
      app,
      canPersist
        ? {
            ...transportSettings,
            localCache: persistentLocalCache({
              tabManager: persistentMultipleTabManager(),
            }),
          }
        : transportSettings,
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        transportSettings,
        firebaseConfig.firestoreDatabaseId,
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void enableNetwork(db).catch(() => {});
  });
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  const retryDelaysMs = [1200, 2500];
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      const isOfflineError =
        error instanceof Error &&
        error.message.toLowerCase().includes('the client is offline');
      if (!isOfflineError) {
        return;
      }
      if (attempt < retryDelaysMs.length) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          return;
        }
        await enableNetwork(db).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        continue;
      }
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    void testConnection();
  }, 800);
} else {
  void testConnection();
}
