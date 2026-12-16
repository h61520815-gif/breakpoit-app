import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  UserCredential,
  browserPopupRedirectResolver,
  getAuth,
  getRedirectResult,
} from 'firebase/auth';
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

const app = initializeApp(firebaseConfig);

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

const GOOGLE_REDIRECT_PENDING_KEY = 'bp.googleRedirectPending.v1';

/**
 * Returns true on mobile devices and embedded WebViews where popup OAuth fails,
 * and false on desktop browsers (Windows/macOS/Linux) so signInWithPopup is used.
 */
export function shouldUseGoogleRedirect(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isMobileUa =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(
      ua,
    );
  const isIpadOsDesktopUa =
    navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const isAndroidWebView =
    /\bwv\b/i.test(ua) ||
    /WebView/i.test(ua) ||
    (/Android/i.test(ua) && /Version\/[\d.]+/i.test(ua));
  const isIosWebView =
    /(iPhone|iPod|iPad).*AppleWebKit(?!.*Safari)/i.test(ua);
  const isInAppBrowser =
    /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Twitter|Snapchat|LinkedInApp|TikTok|WhatsApp/i.test(
      ua,
    );
  const win = window as unknown as Record<string, unknown>;
  const hasNativeBridge = Boolean(
    win.ReactNativeWebView || win.Capacitor || win.cordova || win.Android,
  );

  const navWithUaData = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
  };
  const isUaDataMobile = navWithUaData.userAgentData?.mobile === true;
  const isAndroidTwaReferrer =
    typeof document !== 'undefined' &&
    document.referrer.startsWith('android-app://');

  return (
    isUaDataMobile ||
    isAndroidTwaReferrer ||
    isMobileUa ||
    isIpadOsDesktopUa ||
    isAndroidWebView ||
    isIosWebView ||
    isInAppBrowser ||
    hasNativeBridge
  );
}

let pendingRedirectPromise: Promise<UserCredential | null> | null = null;

/**
 * Resolves Firebase Auth's redirect result at most once per page load so
 * React remounts or StrictMode cannot lose or double-consume the credential.
 */
export function consumeGoogleRedirectResult(): Promise<UserCredential | null> {
  if (!pendingRedirectPromise) {
    pendingRedirectPromise = getRedirectResult(
      auth,
      browserPopupRedirectResolver,
    );
  }
  return pendingRedirectPromise;
}

export function markGoogleRedirectPending(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, String(Date.now()));
  } catch {
    // ignore storage failures
  }
}

export function isGoogleRedirectPending(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > 10 * 60 * 1000) {
      sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function clearGoogleRedirectPending(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
  } catch {
    // ignore storage failures
  }
}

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
