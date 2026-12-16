import {
  User,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { ArrowLeft, Check, Copy, ExternalLink, Eye, EyeOff, Loader2, RefreshCw, UserRound } from 'lucide-react';
import { FormEvent, KeyboardEvent, ClipboardEvent, useEffect, useRef, useState } from 'react';
import { auth, googleProvider } from '../../firebase';
import { COPY } from '../../i18n/translations';
import { Language } from '../../utils/formatters';
import { BreakPointLogo } from '../BreakPointLogo';

export interface OtpAuthCompletedPayload {
  email: string;
  firstName: string;
  loginCount: number;
  needsName: boolean;
  token: string;
  preferredLanguage?: 'en' | 'ar' | 'de';
  preferredCurrency?: 'EGP' | 'USD' | 'EUR' | 'SAR' | 'AED' | 'GBP';
  preferredTheme?: 'light' | 'dark';
}

interface AuthScreenProps {
  language: Language;
  initialStep?: 'email' | 'name';
  pendingOtpUser?: {
    email: string;
    token: string | null;
    loginCount: number;
  } | null;
  onChangeLanguage: (lang: Language) => void;
  onOtpVerified: (payload: OtpAuthCompletedPayload) => void;
  onOtpNameSaved: (firstName: string) => void;
  onGoogleAuthenticated: (user: User, preferredFirstName?: string) => Promise<void>;
  onPrepareSignupName?: (firstName: string | null) => void;
  onContinueAsGuest: () => void;
  onCancelPendingName?: () => void;
}

const OFFICIAL_APP_HOST = 'breakpoit-app.vercel.app';
const OFFICIAL_APP_URL = `https://${OFFICIAL_APP_HOST}/`;
const PWA_HANDOFF_QUERY_KEY = 'auth_handoff';
const PWA_HANDOFF_QUERY_VALUE = 'google';
const PWA_HANDOFF_URL = `${OFFICIAL_APP_URL}?${PWA_HANDOFF_QUERY_KEY}=${PWA_HANDOFF_QUERY_VALUE}`;
const PWA_HANDOFF_INTENT_URL = `intent://${OFFICIAL_APP_HOST}/?${PWA_HANDOFF_QUERY_KEY}=${PWA_HANDOFF_QUERY_VALUE}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(PWA_HANDOFF_URL)};end`;
const PWA_HANDOFF_RELOAD_KEY = 'bp.pwaHandoffReloadAt';
const IPV4_PATTERN = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

// Detect strictly Android installed PWA standalone/minimal-ui/fullscreen contexts.
// Intentionally excludes document.referrer so links opened from apps like WhatsApp
// into a normal Chrome Android tab keep using signInWithPopup unchanged.
function isAndroidStandalonePwa(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (!/Android/i.test(navigator.userAgent || '')) return false;
  const matchMedia = window.matchMedia?.bind(window);
  if (!matchMedia) return false;
  return (
    matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: fullscreen)').matches ||
    matchMedia('(display-mode: minimal-ui)').matches
  );
}

// Read-only check against Firebase's shared IndexedDB without creating a second Auth instance
// or creating an empty database if none exists yet.
async function hasPersistedFirebaseAuthUser(apiKey: string | undefined): Promise<boolean> {
  if (!apiKey || typeof indexedDB === 'undefined') return false;
  const dbName = 'firebaseLocalStorageDb';
  const expectedPrefix = `firebase:authUser:${apiKey}:`;
  try {
    if (typeof indexedDB.databases === 'function') {
      const list = await indexedDB.databases();
      if (!list.some((item) => item?.name === dbName)) {
        return false;
      }
    }
  } catch {
    // Proceed with guarded open below if databases() is unavailable.
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(value);
      }
    };
    const timer = window.setTimeout(() => finish(false), 1_000);
    try {
      const req = indexedDB.open(dbName);
      req.onupgradeneeded = () => {
        try {
          req.transaction?.abort();
        } catch {
          // Ignore abort errors.
        }
        finish(false);
      };
      req.onerror = () => finish(false);
      req.onsuccess = () => {
        const idb = req.result;
        try {
          if (!idb.objectStoreNames.contains('firebaseLocalStorage')) {
            idb.close();
            finish(false);
            return;
          }
          const tx = idb.transaction('firebaseLocalStorage', 'readonly');
          const store = tx.objectStore('firebaseLocalStorage');
          const keysReq = store.getAllKeys();
          keysReq.onsuccess = () => {
            const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
            const found = keys.some(
              (key) => typeof key === 'string' && key.startsWith(expectedPrefix),
            );
            idb.close();
            finish(found);
          };
          keysReq.onerror = () => {
            idb.close();
            finish(false);
          };
        } catch {
          idb.close();
          finish(false);
        }
      };
    } catch {
      finish(false);
    }
  });
}

// TEMPORARY: diagnostic types and logger to capture real Google sign-in failure stage/code
// without logging any secrets, API keys, tokens, emails, display names, or UIDs.
type GoogleAuthStage =
  | 'mount_domain_check'
  | 'click'
  | 'popup_start'
  | 'popup_resolved'
  | 'email_unverified'
  | 'hydrate_start'
  | 'hydrate_done'
  | 'timeout_10s'
  | 'cancelled'
  | 'pwa_handoff_prompt'
  | 'pwa_handoff_open'
  | 'pwa_handoff_sync';

interface GoogleAuthDiagnostic {
  stage: GoogleAuthStage;
  code: string;
  host: string;
}

function getCurrentHost(): string {
  if (typeof window === 'undefined') return 'unknown';
  return window.location.host || window.location.hostname || 'unknown';
}

function logGoogleAuthDiag(
  level: 'info' | 'warn' | 'error',
  stage: GoogleAuthStage,
  details?: {
    code?: string;
    domainStatus?: 'unknown' | 'authorized' | 'unauthorized';
    httpStatus?: number;
  },
) {
  try {
    const payload = {
      stage,
      origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
      authDomain: auth.config.authDomain ?? 'unknown',
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      ...(details?.domainStatus ? { domainStatus: details.domainStatus } : {}),
      ...(details?.httpStatus !== undefined ? { httpStatus: details.httpStatus } : {}),
      ...(details?.code ? { code: details.code } : {}),
    };
    if (level === 'error') {
      console.error('[BreakPoint Auth]', payload);
    } else if (level === 'warn') {
      console.warn('[BreakPoint Auth]', payload);
    } else {
      console.info('[BreakPoint Auth]', payload);
    }
  } catch {
    // Never let diagnostic logging interrupt sign-in.
  }
}

function isUrlInAuthorizedDomains(domains: string[], urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const protocol = parsed.protocol;
    const hostname = parsed.hostname.toLowerCase();
    for (const raw of domains) {
      const domain = String(raw || '').trim().toLowerCase();
      if (!domain) continue;
      if (domain.startsWith('chrome-extension://')) {
        if (protocol === 'chrome-extension:' && new URL(domain).hostname === hostname) {
          return true;
        }
        continue;
      }
      if (protocol !== 'http:' && protocol !== 'https:') continue;
      if (IPV4_PATTERN.test(domain)) {
        if (hostname === domain) return true;
        continue;
      }
      if (hostname === domain || hostname.endsWith(`.${domain}`)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function GoogleGIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.225 1.16-3.25 0-6.01-2.19-6.995-5.14H1.01v3.14C3.055 21.2 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.005 14.01A7.19 7.19 0 0 1 4.62 12c0-.7.13-1.38.385-2.01V6.85H1.01A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.01 5.15l3.995-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.85c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.29 0 12 0 7.21 0 3.055 2.8 1.01 6.85l3.995 3.14C5.99 7.04 8.75 4.85 12 4.85Z"
      />
    </svg>
  );
}

export function AuthScreen({
  language,
  initialStep = 'email',
  pendingOtpUser = null,
  onChangeLanguage,
  onOtpVerified,
  onOtpNameSaved,
  onGoogleAuthenticated,
  onPrepareSignupName,
  onContinueAsGuest,
  onCancelPendingName,
}: AuthScreenProps) {
  const t = COPY[language].auth;
  const brand = COPY[language].brand;

  const [step, setStep] = useState<'email' | 'otp-email' | 'code' | 'name'>(initialStep);
  const [passwordMode, setPasswordMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState(pendingOtpUser?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [firstName, setFirstName] = useState('');
  const [activeToken, setActiveToken] = useState<string | null>(
    pendingOtpUser?.token ?? null,
  );
  const [activeLoginCount, setActiveLoginCount] = useState<number>(
    pendingOtpUser?.loginCount ?? 1,
  );

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showOfficialLink, setShowOfficialLink] = useState(false);
  const [authDiagnostic, setAuthDiagnostic] = useState<GoogleAuthDiagnostic | null>(null);
  const [showPwaChromeHandoff, setShowPwaChromeHandoff] = useState(false);
  const [pwaHandoffStarted, setPwaHandoffStarted] = useState(false);
  const [pwaCheckingSession, setPwaCheckingSession] = useState(false);
  const [pwaSessionNotFound, setPwaSessionNotFound] = useState(false);
  const [handoffLinkCopied, setHandoffLinkCopied] = useState(false);
  const [fromPwaHandoffHint, setFromPwaHandoffHint] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [lockedOut, setLockedOut] = useState(false);

  const boxRefs = useRef<(HTMLInputElement | null)[]>([]);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const lastSubmittedCodeRef = useRef<string>('');
  const googleTimeoutRef = useRef<number | null>(null);
  const googleAttemptIdRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const domainAuthStatusRef = useRef<'unknown' | 'authorized' | 'unauthorized'>('unknown');
  const pwaCheckInFlightRef = useRef<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);

  // Sync external initialStep changes (e.g., restored cookie session needing name)
  useEffect(() => {
    if (initialStep === 'name' && pendingOtpUser) {
      setStep('name');
      setEmail(pendingOtpUser.email);
      setActiveToken(pendingOtpUser.token);
      setActiveLoginCount(pendingOtpUser.loginCount);
    }
  }, [initialStep, pendingOtpUser]);

  // Resend 30-second countdown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  // Autofocus first box or name box on step transition
  useEffect(() => {
    if (step === 'code') {
      const id = window.setTimeout(() => boxRefs.current[0]?.focus(), 60);
      return () => window.clearTimeout(id);
    }
    if (step === 'name') {
      const id = window.setTimeout(() => nameInputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [step]);

  // Clear Google-specific helper link and temporary diagnostic info whenever the alert clears
  useEffect(() => {
    if (!errorMsg) {
      setShowOfficialLink(false);
      setAuthDiagnostic(null);
    }
  }, [errorMsg]);

  // Handle ?auth_handoff=google query flag cleanly in both Chrome (show return hint)
  // and Android standalone PWA (if the OS routed the intent back into the PWA, show copy fallback).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get(PWA_HANDOFF_QUERY_KEY) !== PWA_HANDOFF_QUERY_VALUE) {
        return;
      }
      url.searchParams.delete(PWA_HANDOFF_QUERY_KEY);
      const cleaned = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(window.history.state, '', cleaned || '/');
      if (isAndroidStandalonePwa()) {
        setShowPwaChromeHandoff(true);
        setPwaHandoffStarted(true);
      } else {
        setFromPwaHandoffHint(true);
      }
    } catch {
      // Ignore malformed URLs or restricted history API.
    }
  }, []);

  const requestOtpForEmail = async (targetEmail: string, isResend: boolean) => {
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email: targetEmail }),
      });
      const data = (await res.json()) as {
        sent?: boolean;
        errorCode?: string;
        retryAfterSeconds?: number;
        cooldownSeconds?: number;
        message?: string;
      };

      if (!res.ok) {
        if (data.errorCode === 'EMAIL_NOT_CONFIGURED') {
          setErrorMsg(t.errEmailNotConfigured);
        } else if (data.errorCode === 'OTP_COOLDOWN') {
          setCooldown(data.retryAfterSeconds ?? 30);
          setErrorMsg(t.errCooldown);
        } else if (data.errorCode === 'INVALID_EMAIL') {
          setErrorMsg(t.errInvalidEmail);
        } else {
          setErrorMsg(data.message || t.errNetwork);
        }
        return;
      }

      setDigits(['', '', '', '', '', '']);
      lastSubmittedCodeRef.current = '';
      setLockedOut(false);
      setCooldown(data.cooldownSeconds ?? 30);
      setStep('code');
      if (isResend) {
        setInfoMsg(t.codeResent);
        window.setTimeout(() => boxRefs.current[0]?.focus(), 60);
      }
    } catch {
      setErrorMsg(t.errNetwork);
    } finally {
      setSubmitting(false);
    }
  };

  const mapPasswordAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    switch (code) {
      case 'auth/invalid-email':
        return t.errInvalidEmail;
      case 'auth/weak-password':
        return t.errWeakPassword;
      case 'auth/email-already-in-use':
        return t.errEmailInUse;
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
      case 'auth/invalid-login-credentials':
        return t.errInvalidCredentials;
      case 'auth/too-many-requests':
        return t.errTooManyRequests;
      case 'auth/operation-not-allowed':
        return t.errPasswordNotEnabled;
      case 'auth/network-request-failed':
        return t.errNetwork;
      default:
        return t.errNetwork;
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setShowOfficialLink(false);
    setAuthDiagnostic(null);
    setShowPwaChromeHandoff(false);
    setPwaSessionNotFound(false);
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg(t.errInvalidEmail);
      return;
    }
    if (password.length < 6) {
      setErrorMsg(t.errWeakPassword);
      return;
    }
    const cleanName = firstName.trim().slice(0, 64);
    if (passwordMode === 'signup' && !cleanName) {
      setErrorMsg(t.errNameRequired);
      return;
    }

    setEmail(cleanEmail);
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      if (passwordMode === 'signup') {
        onPrepareSignupName?.(cleanName);
        const credential = await createUserWithEmailAndPassword(
          auth,
          cleanEmail,
          password,
        );
        try {
          await updateProfile(credential.user, { displayName: cleanName });
        } catch {
          // Non-fatal: Firestore profile stores cleanName directly.
        }
        await onGoogleAuthenticated(credential.user, cleanName);
      } else {
        const credential = await signInWithEmailAndPassword(
          auth,
          cleanEmail,
          password,
        );
        await onGoogleAuthenticated(credential.user);
      }
    } catch (err) {
      onPrepareSignupName?.(null);
      setErrorMsg(mapPasswordAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setShowOfficialLink(false);
    setAuthDiagnostic(null);
    setShowPwaChromeHandoff(false);
    setPwaSessionNotFound(false);
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg(t.errInvalidEmail);
      return;
    }
    setResetBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setInfoMsg(t.passwordResetSent);
    } catch (err) {
      setErrorMsg(mapPasswordAuthError(err));
    } finally {
      setResetBusy(false);
    }
  };

  const handleOtpEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
      setErrorMsg(t.errInvalidEmail);
      return;
    }
    setEmail(clean);
    await requestOtpForEmail(clean, false);
  };

  const verifyOtpCode = async (code: string) => {
    if (submitting || lockedOut) return;
    if (!/^\d{6}$/.test(code)) return;
    lastSubmittedCodeRef.current = code;
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ email: email.trim().toLowerCase(), code }),
      });

      const data = (await res.json()) as {
        authenticated?: boolean;
        email?: string;
        firstName?: string;
        loginCount?: number;
        preferredLanguage?: 'en' | 'ar' | 'de';
        preferredCurrency?: 'EGP' | 'USD' | 'EUR';
        preferredTheme?: 'light' | 'dark';
        needsName?: boolean;
        token?: string;
        errorCode?: string;
        attemptsRemaining?: number;
        message?: string;
      };

      if (!res.ok || !data.authenticated || !data.email || !data.token) {
        if (data.errorCode === 'TOO_MANY_ATTEMPTS') {
          setLockedOut(true);
          setErrorMsg(t.errMaxAttempts);
        } else if (data.errorCode === 'OTP_EXPIRED') {
          setLockedOut(true);
          setErrorMsg(t.errCodeExpired);
        } else if (data.errorCode === 'OTP_INVALID') {
          const left = data.attemptsRemaining ?? 0;
          const suffix = left === 1 ? t.attemptLeftSuffix : t.attemptsLeftSuffix;
          setErrorMsg(`${t.errWrongCode} ${left} ${suffix}.`);
          setDigits(['', '', '', '', '', '']);
          window.setTimeout(() => boxRefs.current[0]?.focus(), 40);
        } else {
          setErrorMsg(data.message || t.errNetwork);
        }
        return;
      }

      if (data.needsName) {
        setActiveToken(data.token);
        setActiveLoginCount(data.loginCount ?? 1);
        onOtpVerified({
          email: data.email,
          firstName: '',
          loginCount: data.loginCount ?? 1,
          preferredLanguage: data.preferredLanguage,
          preferredCurrency: data.preferredCurrency,
          preferredTheme: data.preferredTheme,
          needsName: true,
          token: data.token,
        });
        setStep('name');
      } else {
        onOtpVerified({
          email: data.email,
          firstName: data.firstName || '',
          loginCount: data.loginCount ?? 1,
          preferredLanguage: data.preferredLanguage,
          preferredCurrency: data.preferredCurrency,
          preferredTheme: data.preferredTheme,
          needsName: false,
          token: data.token,
        });
      }
    } catch {
      setErrorMsg(t.errNetwork);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBoxChange = (index: number, rawValue: string) => {
    const cleanDigits = rawValue.replace(/\D/g, '');
    if (!cleanDigits) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      setErrorMsg(null);
      lastSubmittedCodeRef.current = '';
      return;
    }

    // Handle multi-digit paste/autofill directly inside onChange
    if (cleanDigits.length > 1) {
      const next = [...digits];
      for (let offset = 0; offset < cleanDigits.length && index + offset < 6; offset++) {
        next[index + offset] = cleanDigits[offset];
      }
      setDigits(next);
      setErrorMsg(null);
      const nextFocus = Math.min(5, index + cleanDigits.length);
      boxRefs.current[nextFocus]?.focus();
      const joined = next.join('');
      if (joined.length === 6 && joined !== lastSubmittedCodeRef.current) {
        void verifyOtpCode(joined);
      }
      return;
    }

    const next = [...digits];
    next[index] = cleanDigits[0];
    setDigits(next);
    setErrorMsg(null);
    if (index < 5) {
      boxRefs.current[index + 1]?.focus();
    }
    const joined = next.join('');
    if (joined.length === 6 && joined !== lastSubmittedCodeRef.current) {
      void verifyOtpCode(joined);
    }
  };

  const handleBoxKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        boxRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      boxRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      boxRefs.current[index + 1]?.focus();
    }
  };

  const handleBoxPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    setErrorMsg(null);
    const focusIdx = Math.min(5, pasted.length - 1);
    boxRefs.current[Math.max(0, focusIdx)]?.focus();
    if (pasted.length === 6 && pasted !== lastSubmittedCodeRef.current) {
      void verifyOtpCode(pasted);
    }
  };

  const clearGooglePopupTimer = () => {
    if (googleTimeoutRef.current !== null) {
      window.clearTimeout(googleTimeoutRef.current);
      googleTimeoutRef.current = null;
    }
  };

  // Track unmount and reset spinner if the user returns via browser back/forward cache (bfcache)
  useEffect(() => {
    isMountedRef.current = true;
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && !auth.currentUser) {
        googleAttemptIdRef.current += 1;
        clearGooglePopupTimer();
        setGoogleBusy(false);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      isMountedRef.current = false;
      clearGooglePopupTimer();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  // Check in the background whether the current origin is in Firebase Authorized Domains so
  // clicking Google Sign-In on an unauthorized alias/preview URL shows a clear in-app message
  // instead of letting signInWithPopup optimistically open a white "The requested action is invalid." tab.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const apiKey = auth.config.apiKey;
    if (!apiKey) {
      logGoogleAuthDiag('warn', 'mount_domain_check', {
        code: 'missing-api-key',
        domainStatus: 'unknown',
      });
      return;
    }
    const controller = new AbortController();
    fetch(
      `https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${encodeURIComponent(apiKey)}`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (!res.ok) {
          logGoogleAuthDiag('warn', 'mount_domain_check', {
            code: 'config-http-error',
            httpStatus: res.status,
            domainStatus: 'unknown',
          });
          return null;
        }
        return res.json();
      })
      .then((data: { authorizedDomains?: unknown } | null) => {
        if (!data || !Array.isArray(data.authorizedDomains)) return;
        const domains = data.authorizedDomains.filter(
          (item): item is string => typeof item === 'string',
        );
        const status = isUrlInAuthorizedDomains(domains, window.location.href)
          ? 'authorized'
          : 'unauthorized';
        domainAuthStatusRef.current = status;
        logGoogleAuthDiag(status === 'authorized' ? 'info' : 'warn', 'mount_domain_check', {
          domainStatus: status,
          httpStatus: 200,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const code = err instanceof Error && err.name ? err.name : 'config-fetch-failed';
        logGoogleAuthDiag('warn', 'mount_domain_check', {
          code,
          domainStatus: 'unknown',
        });
        // Leave as 'unknown' so offline/transient failures never block signInWithPopup.
      });
    return () => controller.abort();
  }, []);

  const reportUnauthorizedDomain = (stage: GoogleAuthStage) => {
    const currentHost = getCurrentHost();
    const currentHostname =
      typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
    setShowOfficialLink(currentHostname !== OFFICIAL_APP_HOST);
    setAuthDiagnostic({
      stage,
      code: 'auth/unauthorized-domain',
      host: currentHost,
    });
    setErrorMsg(t.errGoogleUnauthorizedDomain.replace('{host}', currentHost));
  };

  const checkPwaSyncedSession = async (showNotFound: boolean) => {
    if (pwaCheckInFlightRef.current || !isMountedRef.current) return;
    pwaCheckInFlightRef.current = true;
    setPwaCheckingSession(true);
    setPwaSessionNotFound(false);
    try {
      await auth.authStateReady();
      let candidate = auth.currentUser;
      if (!candidate) {
        // Give the existing auth instance's IndexedDB poller (800ms) up to ~1.8s to surface
        // a newly persisted session written from a Chrome Android tab.
        for (let i = 0; i < 6 && !candidate && isMountedRef.current; i++) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 300));
          candidate = auth.currentUser;
        }
      }
      if (!isMountedRef.current) return;
      if (candidate) {
        if (!candidate.emailVerified && !candidate.providerData.some((p) => p.providerId === 'password')) {
          await signOut(auth);
          if (isMountedRef.current) {
            setAuthDiagnostic({
              stage: 'pwa_handoff_sync',
              code: 'auth/email-not-verified',
              host: getCurrentHost(),
            });
            setErrorMsg(t.errGoogleEmailUnverified);
          }
          return;
        }
        logGoogleAuthDiag('info', 'pwa_handoff_sync', {
          code: 'session-found',
          domainStatus: domainAuthStatusRef.current,
        });
        await onGoogleAuthenticated(candidate);
        return;
      }

      // If Android throttled background polling, check read-only whether Chrome persisted
      // a Firebase auth record for this API key and reload once (rate-limited to avoid loops).
      const hasPersisted = await hasPersistedFirebaseAuthUser(auth.config.apiKey);
      if (!isMountedRef.current) return;
      if (hasPersisted) {
        let canReload = true;
        try {
          const lastReload = Number(sessionStorage.getItem(PWA_HANDOFF_RELOAD_KEY) || '0');
          if (Number.isFinite(lastReload) && Date.now() - lastReload < 15_000) {
            canReload = false;
          } else {
            sessionStorage.setItem(PWA_HANDOFF_RELOAD_KEY, String(Date.now()));
          }
        } catch {
          // Ignore storage restrictions.
        }
        if (canReload) {
          logGoogleAuthDiag('info', 'pwa_handoff_sync', {
            code: 'persisted-user-reload',
            domainStatus: domainAuthStatusRef.current,
          });
          window.location.reload();
          return;
        }
      }

      logGoogleAuthDiag('info', 'pwa_handoff_sync', {
        code: 'no-session',
        domainStatus: domainAuthStatusRef.current,
      });
      if (showNotFound) {
        setPwaSessionNotFound(true);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '').trim()
          : '';
      const diagCode = code || (err instanceof Error && err.name ? err.name : 'unknown');
      logGoogleAuthDiag('error', 'pwa_handoff_sync', {
        code: diagCode,
        domainStatus: domainAuthStatusRef.current,
      });
      setAuthDiagnostic({
        stage: 'pwa_handoff_sync',
        code: diagCode,
        host: getCurrentHost(),
      });
      setErrorMsg(t.errGoogleFailed);
    } finally {
      pwaCheckInFlightRef.current = false;
      if (isMountedRef.current) {
        setPwaCheckingSession(false);
      }
    }
  };

  // Re-check the shared Chrome/PWA IndexedDB session only when returning after a user-initiated handoff.
  useEffect(() => {
    if (!showPwaChromeHandoff || !pwaHandoffStarted) return;
    const handleReturn = () => {
      if (document.visibilityState === 'visible') {
        void checkPwaSyncedSession(false);
      }
    };
    const handleFocus = () => {
      void checkPwaSyncedSession(false);
    };
    const handlePageShowReturn = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void checkPwaSyncedSession(false);
      }
    };
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShowReturn);
    return () => {
      document.removeEventListener('visibilitychange', handleReturn);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShowReturn);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPwaChromeHandoff, pwaHandoffStarted]);

  const handleCopyHandoffLink = async () => {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(PWA_HANDOFF_URL);
      if (!isMountedRef.current) return;
      setHandoffLinkCopied(true);
      setPwaHandoffStarted(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        if (isMountedRef.current) {
          setHandoffLinkCopied(false);
        }
      }, 2_500);
    } catch {
      // Selectable URL remains visible in the card if clipboard access is denied.
    }
  };

  const handleGoogleClick = async () => {
    let activeStage: GoogleAuthStage = 'click';
    if (domainAuthStatusRef.current === 'unauthorized') {
      logGoogleAuthDiag('warn', 'click', {
        code: 'auth/unauthorized-domain',
        domainStatus: 'unauthorized',
      });
      setInfoMsg(null);
      reportUnauthorizedDomain('click');
      return;
    }

    if (isAndroidStandalonePwa()) {
      logGoogleAuthDiag('info', 'pwa_handoff_prompt', {
        domainStatus: domainAuthStatusRef.current,
      });
      setErrorMsg(null);
      setInfoMsg(null);
      setShowOfficialLink(false);
      setAuthDiagnostic(null);
      setPwaSessionNotFound(false);
      setShowPwaChromeHandoff(true);
      return;
    }

    const attemptId = googleAttemptIdRef.current + 1;
    googleAttemptIdRef.current = attemptId;
    clearGooglePopupTimer();
    setGoogleBusy(true);
    setShowOfficialLink(false);
    setAuthDiagnostic(null);
    setErrorMsg(null);
    setInfoMsg(null);

    let timedOut = false;
    // Safety timeout: stop the spinner without misclassifying an open/slow popup as popup-blocked.
    googleTimeoutRef.current = window.setTimeout(() => {
      googleTimeoutRef.current = null;
      if (!isMountedRef.current || googleAttemptIdRef.current !== attemptId) {
        return;
      }
      timedOut = true;
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const timeoutCode = isOffline ? 'network-offline' : 'popup-timeout-10s';
      logGoogleAuthDiag('warn', 'timeout_10s', {
        code: timeoutCode,
        domainStatus: domainAuthStatusRef.current,
      });
      setGoogleBusy(false);
      setAuthDiagnostic({
        stage: 'timeout_10s',
        code: timeoutCode,
        host: getCurrentHost(),
      });
      setErrorMsg(isOffline ? t.errNetwork : t.errGoogleTimeout);
    }, 10_000);

    try {
      activeStage = 'popup_start';
      logGoogleAuthDiag('info', 'popup_start', {
        domainStatus: domainAuthStatusRef.current,
      });
      // Invoke signInWithPopup synchronously inside the click gesture so mobile browsers allow the popup.
      const credential = await signInWithPopup(
        auth,
        googleProvider,
        browserPopupRedirectResolver,
      );
      if (googleAttemptIdRef.current === attemptId) {
        clearGooglePopupTimer();
      }
      if (!isMountedRef.current || googleAttemptIdRef.current !== attemptId) {
        return;
      }
      activeStage = 'popup_resolved';
      logGoogleAuthDiag('info', 'popup_resolved', {
        domainStatus: domainAuthStatusRef.current,
      });
      if (timedOut) {
        setShowOfficialLink(false);
        setAuthDiagnostic(null);
        setErrorMsg(null);
        setGoogleBusy(true);
      }
      if (!credential.user.emailVerified) {
        activeStage = 'email_unverified';
        logGoogleAuthDiag('warn', 'email_unverified', {
          code: 'auth/email-not-verified',
          domainStatus: domainAuthStatusRef.current,
        });
        await signOut(auth);
        if (isMountedRef.current && googleAttemptIdRef.current === attemptId) {
          setAuthDiagnostic({
            stage: 'email_unverified',
            code: 'auth/email-not-verified',
            host: getCurrentHost(),
          });
          setErrorMsg(t.errGoogleEmailUnverified);
        }
        return;
      }
      activeStage = 'hydrate_start';
      logGoogleAuthDiag('info', 'hydrate_start', {
        domainStatus: domainAuthStatusRef.current,
      });
      await onGoogleAuthenticated(credential.user);
      activeStage = 'hydrate_done';
      logGoogleAuthDiag('info', 'hydrate_done', {
        domainStatus: domainAuthStatusRef.current,
      });
    } catch (err) {
      if (googleAttemptIdRef.current === attemptId) {
        clearGooglePopupTimer();
      }
      if (!isMountedRef.current || googleAttemptIdRef.current !== attemptId) {
        return;
      }
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '').trim()
          : '';
      const diagCode = code || (err instanceof Error && err.name ? err.name : 'unknown');
      const msg = err instanceof Error ? err.message : '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        msg.includes('popup-closed-by-user') ||
        msg.includes('cancelled-popup-request')
      ) {
        logGoogleAuthDiag('info', 'cancelled', {
          code: diagCode,
          domainStatus: domainAuthStatusRef.current,
        });
        setAuthDiagnostic(null);
        setErrorMsg(null);
      } else {
        logGoogleAuthDiag('error', activeStage, {
          code: diagCode,
          domainStatus: domainAuthStatusRef.current,
        });
        if (code === 'auth/unauthorized-domain') {
          domainAuthStatusRef.current = 'unauthorized';
          reportUnauthorizedDomain(activeStage);
        } else {
          setAuthDiagnostic({
            stage: activeStage,
            code: diagCode,
            host: getCurrentHost(),
          });
          if (code === 'auth/popup-blocked') {
            setErrorMsg(t.errGooglePopupBlocked);
          } else if (
            code === 'auth/operation-not-supported-in-this-environment' ||
            code === 'auth/web-storage-unsupported' ||
            code === 'auth/missing-initial-state'
          ) {
            setErrorMsg(t.errGoogleUnsupported);
          } else if (code === 'auth/network-request-failed') {
            setErrorMsg(t.errNetwork);
          } else {
            setErrorMsg(t.errGoogleFailed);
          }
        }
      }
    } finally {
      if (isMountedRef.current && googleAttemptIdRef.current === attemptId) {
        clearGooglePopupTimer();
        setGoogleBusy(false);
      }
    }
  };

  const handleNameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = firstName.trim().slice(0, 64);
    if (!clean) {
      setErrorMsg(t.errNameRequired);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (activeToken) {
        headers.Authorization = `Bearer ${activeToken}`;
      }
      const res = await fetch('/api/auth/profile', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ firstName: clean }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string };
        setErrorMsg(data.message || t.errNetwork);
        return;
      }
      onOtpNameSaved(clean);
    } catch {
      setErrorMsg(t.errNetwork);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh w-full max-w-full flex-col justify-between bg-transparent pt-[calc(16px+env(safe-area-inset-top,0px))] pb-[calc(16px+env(safe-area-inset-bottom,0px))] pl-[calc(var(--bp-page-px)+env(safe-area-inset-left,0px))] pr-[calc(var(--bp-page-px)+env(safe-area-inset-right,0px))] text-[var(--text-primary)]">
      {/* Top minimal bar: Brand + Language switch */}
      <div className="mx-auto flex w-full max-w-md flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <BreakPointLogo size={34} />
          <span className="text-[16px] font-bold tracking-tight text-[var(--text-primary)]">
            {brand}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1">
          {(
            [
              ['en', 'EN'],
              ['ar', 'العربية'],
              ['de', 'DE'],
            ] as [Language, string][]
          ).map(([code, label]) => (
            <button
              key={code}
              type="button"
              onClick={() => onChangeLanguage(code)}
              className={`min-h-[32px] rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                language === code
                  ? 'liquid-glass-chip text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Centered Apple-minimal Auth Card */}
      <main className="mx-auto my-6 w-full max-w-[26rem]">
        <div className="rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[clamp(1.125rem,4vw,1.75rem)] shadow-[0_8px_30px_rgba(0,0,0,0.04)]">
          <BreakPointLogo
            size={56}
            className="mb-3.5 shadow-md ring-1 ring-black/10 dark:ring-white/12"
          />
          {step === 'email' && (
            <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-[clamp(1.375rem,4vw,1.625rem)] leading-tight font-bold tracking-tight text-[var(--text-primary)]">
                  {passwordMode === 'signin' ? t.signInTitle : t.createAccountTitle}
                </h1>
                <p className="text-[13.5px] text-[var(--text-secondary)]">
                  {passwordMode === 'signin'
                    ? t.signInSubtitle
                    : t.createAccountSubtitle}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-[18px] bg-[var(--bg-input)] p-1">
                <button
                  type="button"
                  disabled={submitting || googleBusy || resetBusy}
                  onClick={() => {
                    setPasswordMode('signin');
                    if (errorMsg) setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`min-h-[38px] rounded-[14px] text-[13px] font-semibold transition-colors ${
                    passwordMode === 'signin'
                      ? 'liquid-glass-chip text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.signInTab}
                </button>
                <button
                  type="button"
                  disabled={submitting || googleBusy || resetBusy}
                  onClick={() => {
                    setPasswordMode('signup');
                    if (errorMsg) setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`min-h-[38px] rounded-[14px] text-[13px] font-semibold transition-colors ${
                    passwordMode === 'signup'
                      ? 'liquid-glass-chip text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t.signUpTab}
                </button>
              </div>

              <div className="space-y-2.5">
                {passwordMode === 'signup' && (
                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 transition-colors focus-within:border-[#B6E21E]">
                    <label
                      htmlFor="auth-signup-name"
                      className="block text-[11px] font-medium text-[var(--text-muted)]"
                    >
                      {t.firstNameLabel}
                    </label>
                    <input
                      id="auth-signup-name"
                      type="text"
                      maxLength={64}
                      autoComplete="given-name"
                      value={firstName}
                      onChange={(e) => {
                        setFirstName(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder={t.firstNamePlaceholder}
                      className="mt-0.5 min-h-[42px] w-full bg-transparent text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />
                  </div>
                )}

                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 transition-colors focus-within:border-[#B6E21E]">
                  <label
                    htmlFor="auth-email"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {t.emailLabel}
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    dir="ltr"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                      if (infoMsg) setInfoMsg(null);
                    }}
                    placeholder={t.emailPlaceholder}
                    className="mt-0.5 min-h-[42px] w-full bg-transparent text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                </div>

                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 transition-colors focus-within:border-[#B6E21E]">
                  <label
                    htmlFor="auth-password"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {t.passwordLabel}
                  </label>
                  <div className="mt-0.5 flex items-center gap-2">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete={
                        passwordMode === 'signup'
                          ? 'new-password'
                          : 'current-password'
                      }
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder={
                        passwordMode === 'signup'
                          ? t.newPasswordPlaceholder
                          : t.passwordPlaceholder
                      }
                      className="min-h-[42px] w-full min-w-0 bg-transparent text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t.hidePassword : t.showPassword}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12px]">
                  {passwordMode === 'signin' ? (
                    <>
                      <button
                        type="button"
                        disabled={submitting || googleBusy || resetBusy}
                        onClick={() => void handleForgotPassword()}
                        className="font-medium text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline disabled:opacity-50"
                      >
                        {resetBusy ? t.resettingPassword : t.forgotPassword}
                      </button>
                      <button
                        type="button"
                        disabled={submitting || googleBusy || resetBusy}
                        onClick={() => {
                          setStep('otp-email');
                          if (errorMsg) setErrorMsg(null);
                          setInfoMsg(null);
                        }}
                        className="font-medium text-[var(--text-muted)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline disabled:opacity-50"
                      >
                        {t.useEmailCode}
                      </button>
                    </>
                  ) : (
                    <span className="text-[11.5px] text-[var(--text-muted)]">
                      {t.passwordMinHint}
                    </span>
                  )}
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="space-y-1.5 rounded-xl bg-[var(--semantic-loss-soft)] px-3.5 py-2.5 text-[12.5px] font-medium text-[#E5484D]"
                  >
                    <p>{errorMsg}</p>
                    {showOfficialLink && (
                      <a
                        href={OFFICIAL_APP_URL}
                        className="inline-block font-semibold underline underline-offset-4 hover:opacity-80"
                      >
                        {t.openOfficialApp}
                      </a>
                    )}
                    {authDiagnostic && (
                      <p
                        dir="ltr"
                        className="font-mono text-[11px] font-normal break-all text-[#E5484D]/80 select-all"
                      >
                        {`${authDiagnostic.stage} · ${authDiagnostic.code} · ${authDiagnostic.host}`}
                      </p>
                    )}
                  </div>
                )}

                {infoMsg && !errorMsg && (
                  <p className="rounded-xl bg-[var(--accent-lime-soft)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                    {infoMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || googleBusy || resetBusy}
                  className="liquid-glass-btn flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[20px] px-4 text-[14.5px] font-semibold text-white disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>
                    {passwordMode === 'signin'
                      ? submitting
                        ? t.signingIn
                        : t.signInBtn
                      : submitting
                        ? t.creatingAccount
                        : t.createAccountBtn}
                  </span>
                </button>
              </div>

              <div className="relative flex items-center justify-center py-0.5">
                <span className="h-px w-full bg-[var(--border-hairline)]" />
                <span className="bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-muted)]">
                  {t.orDivider}
                </span>
                <span className="h-px w-full bg-[var(--border-hairline)]" />
              </div>

              <div className="space-y-2.5">
                {fromPwaHandoffHint && !errorMsg && (
                  <p className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    {t.pwaChromeReturnHint}
                  </p>
                )}

                <button
                  type="button"
                  disabled={submitting || googleBusy || resetBusy}
                  onClick={() => void handleGoogleClick()}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-white px-4 text-[14px] font-semibold text-[#0B0B0B] transition-colors hover:bg-zinc-50 active:scale-[0.99] disabled:opacity-50"
                >
                  {googleBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#0B0B0B]" />
                  ) : (
                    <GoogleGIcon />
                  )}
                  <span>{t.continueWithGoogle}</span>
                </button>

                {showPwaChromeHandoff && (
                  <div className="space-y-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] p-3.5 text-[12.5px]">
                    <div className="space-y-1">
                      <p className="font-semibold text-[var(--text-primary)]">
                        {t.pwaGoogleHandoffTitle}
                      </p>
                      <p className="leading-relaxed text-[var(--text-secondary)]">
                        {t.pwaGoogleHandoffDesc}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <a
                        href={PWA_HANDOFF_INTENT_URL}
                        rel="noopener noreferrer"
                        onClick={() => {
                          logGoogleAuthDiag('info', 'pwa_handoff_open', {
                            domainStatus: domainAuthStatusRef.current,
                          });
                          setPwaHandoffStarted(true);
                          setPwaSessionNotFound(false);
                        }}
                        className="liquid-glass-btn flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span>{t.pwaOpenInChrome}</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => void handleCopyHandoffLink()}
                        className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[13px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[#B6E21E]"
                      >
                        {handoffLinkCopied ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#B6E21E]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{handoffLinkCopied ? t.pwaLinkCopied : t.pwaCopyLink}</span>
                      </button>
                    </div>

                    <p
                      dir="ltr"
                      className="rounded-lg bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[11px] break-all text-[var(--text-secondary)] select-all"
                    >
                      {OFFICIAL_APP_URL}
                    </p>

                    <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                      {t.pwaCopyFallbackHint}
                    </p>

                    <button
                      type="button"
                      disabled={pwaCheckingSession}
                      onClick={() => void checkPwaSyncedSession(true)}
                      className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-transparent px-3 text-[12px] font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface)] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 shrink-0 ${pwaCheckingSession ? 'animate-spin' : ''}`}
                      />
                      <span>
                        {pwaCheckingSession ? t.pwaCheckingSignIn : t.pwaCheckSignIn}
                      </span>
                    </button>

                    {pwaSessionNotFound && !pwaCheckingSession && (
                      <p
                        role="alert"
                        className="rounded-xl bg-[var(--semantic-loss-soft)] px-3 py-2 text-[12px] leading-relaxed font-medium text-[#E5484D]"
                      >
                        {t.pwaSessionNotFound}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting || googleBusy || resetBusy}
                  onClick={onContinueAsGuest}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 text-[14px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[#B6E21E] active:scale-[0.99] disabled:opacity-50"
                >
                  <UserRound className="h-4 w-4 text-[var(--text-secondary)]" />
                  <span>{t.continueAsGuest}</span>
                </button>

                <p className="text-center text-[11.5px] text-[var(--text-muted)]">
                  {t.guestLocalHint}
                </p>
              </div>
            </form>
          )}

          {step === 'otp-email' && (
            <form onSubmit={(e) => void handleOtpEmailSubmit(e)} className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-[clamp(1.375rem,4vw,1.625rem)] leading-tight font-bold tracking-tight text-[var(--text-primary)]">
                  {t.signInTitle}
                </h1>
                <p className="text-[13.5px] text-[var(--text-secondary)]">
                  {t.signInOtpSubtitle}
                </p>
              </div>

              <div className="space-y-3">
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 transition-colors focus-within:border-[#B6E21E]">
                  <label
                    htmlFor="auth-otp-email"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {t.emailLabel}
                  </label>
                  <input
                    id="auth-otp-email"
                    type="email"
                    dir="ltr"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder={t.emailPlaceholder}
                    className="mt-0.5 min-h-[44px] w-full bg-transparent text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                </div>

                {errorMsg && (
                  <p
                    role="alert"
                    className="rounded-xl bg-[var(--semantic-loss-soft)] px-3.5 py-2.5 text-[12.5px] font-medium text-[#E5484D]"
                  >
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || googleBusy}
                  className="liquid-glass-btn flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[20px] px-4 text-[14.5px] font-semibold text-white disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{submitting ? t.sendingCode : t.continueBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setStep('email');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:scale-x-[-1]" />
                  <span>{t.backToPasswordLogin}</span>
                </button>
              </div>
            </form>
          )}

          {step === 'code' && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-[24px] leading-tight font-bold tracking-tight text-[var(--text-primary)]">
                  {t.enterCodeTitle}
                </h1>
                <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                  {t.codeSentTo}{' '}
                  <span dir="ltr" className="font-semibold text-[var(--text-primary)]">
                    {email}
                  </span>
                </p>
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  {t.codeExpiresHint}
                </p>
              </div>

              {/* 6 Separate Digit Boxes (always LTR for numeric OTP entry) */}
              <div dir="ltr" className="grid grid-cols-6 gap-[clamp(0.25rem,1.6vw,0.5rem)]">
                {digits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      boxRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    disabled={submitting || lockedOut}
                    aria-label={`${t.enterCodeTitle} ${idx + 1}`}
                    value={digit}
                    onChange={(e) => handleBoxChange(idx, e.target.value)}
                    onKeyDown={(e) => handleBoxKeyDown(idx, e)}
                    onPaste={handleBoxPaste}
                    className={`font-num min-h-[44px] h-[clamp(2.75rem,12vw,3.25rem)] w-full min-w-0 rounded-2xl border bg-[var(--bg-input)] text-center text-[20px] font-bold text-[var(--text-primary)] transition-colors focus:border-[#B6E21E] focus:bg-[var(--bg-surface)] focus:outline-none disabled:opacity-50 ${
                      errorMsg
                        ? 'border-[#E5484D]'
                        : digit
                          ? 'border-[var(--border-strong)]'
                          : 'border-[var(--border-hairline)]'
                    }`}
                  />
                ))}
              </div>

              {errorMsg && (
                <p
                  role="alert"
                  className="rounded-xl bg-[var(--semantic-loss-soft)] px-3.5 py-2.5 text-[12.5px] font-medium text-[#E5484D]"
                >
                  {errorMsg}
                </p>
              )}

              {infoMsg && !errorMsg && (
                <p className="rounded-xl bg-[var(--accent-lime-soft)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                  {infoMsg}
                </p>
              )}

              <button
                type="button"
                disabled={submitting || lockedOut || digits.join('').length < 6}
                onClick={() => void verifyOtpCode(digits.join(''))}
                className="liquid-glass-btn flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[20px] px-4 text-[14.5px] font-semibold text-white disabled:opacity-45"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{submitting ? t.verifyingCode : t.continueBtn}</span>
              </button>

              <div className="flex items-center justify-between pt-1 text-[13px]">
                <button
                  type="button"
                  disabled={submitting || cooldown > 0}
                  onClick={() => void requestOtpForEmail(email, true)}
                  className="font-semibold text-[var(--text-primary)] underline-offset-4 hover:underline disabled:text-[var(--text-muted)] disabled:no-underline"
                >
                  {cooldown > 0 ? `${t.resendIn} ${cooldown}s` : t.resendCode}
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setStep('otp-email');
                    setDigits(['', '', '', '', '', '']);
                    setErrorMsg(null);
                    setInfoMsg(null);
                    setLockedOut(false);
                  }}
                  className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:scale-x-[-1]" />
                  <span>{t.changeEmail}</span>
                </button>
              </div>
            </div>
          )}

          {step === 'name' && (
            <form onSubmit={(e) => void handleNameSubmit(e)} className="space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-[24px] leading-tight font-bold tracking-tight text-[var(--text-primary)]">
                  {t.nameTitle}
                </h1>
                <p className="text-[13.5px] text-[var(--text-secondary)]">
                  {t.nameSubtitle}
                </p>
              </div>

              <div className="space-y-3">
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 focus-within:border-[#B6E21E]">
                  <label
                    htmlFor="auth-first-name"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {t.firstNameLabel}
                  </label>
                  <input
                    ref={nameInputRef}
                    id="auth-first-name"
                    type="text"
                    maxLength={64}
                    autoComplete="given-name"
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder={t.firstNamePlaceholder}
                    className="mt-0.5 min-h-[44px] w-full bg-transparent text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                </div>

                {errorMsg && (
                  <p
                    role="alert"
                    className="rounded-xl bg-[var(--semantic-loss-soft)] px-3.5 py-2.5 text-[12.5px] font-medium text-[#E5484D]"
                  >
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="liquid-glass-btn flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[20px] px-4 text-[14.5px] font-semibold text-white disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{submitting ? t.savingName : t.continueBtn}</span>
                </button>

                {onCancelPendingName && (
                  <button
                    type="button"
                    onClick={onCancelPendingName}
                    className="w-full py-1 text-center text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {t.changeEmail}
                  </button>
                )}
              </div>

              <span className="sr-only">{activeLoginCount}</span>
            </form>
          )}
        </div>
      </main>

      <footer className="mx-auto w-full max-w-md text-center text-[11.5px] text-[var(--text-muted)]">
        {COPY[language].tagline}
      </footer>
    </div>
  );
}
