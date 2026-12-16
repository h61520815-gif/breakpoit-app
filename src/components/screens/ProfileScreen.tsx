import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Cloud,
  FileArchive,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Mic,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { COPY } from '../../i18n/translations';
import { CurrencyCode, Language, ThemeMode } from '../../utils/formatters';
import { BreakPointLogo } from '../BreakPointLogo';
import { PWAInstallButton } from '../PWAInstallControls';

interface ProfileScreenProps {
  language: Language;
  theme: ThemeMode;
  currency: CurrencyCode;
  userName: string;
  authEmail: string | null;
  authMethod: 'google' | 'password' | 'otp' | 'guest' | null;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedAt: string | null;
  historyCount: number;
  onSaveUserName: (name: string) => Promise<void> | void;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeLanguage: (lang: Language) => void;
  onChangeCurrency: (currency: CurrencyCode) => void;
  onSignOut: () => Promise<void> | void;
  onSyncNow: () => Promise<void> | void;
  onExportAllJson?: () => void;
  onClearLocalHistory: () => void;
  onReplaySplash: () => void;
  onOpenAbout: () => void;
  onBack: () => void;
}

const CURRENCIES: CurrencyCode[] = ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'];

export function ProfileScreen({
  language,
  theme,
  currency,
  userName,
  authEmail,
  authMethod,
  syncStatus,
  lastSyncedAt,
  historyCount,
  onSaveUserName,
  onChangeTheme,
  onChangeLanguage,
  onChangeCurrency,
  onSignOut,
  onSyncNow,
  onExportAllJson,
  onClearLocalHistory,
  onReplaySplash,
  onOpenAbout,
  onBack,
}: ProfileScreenProps) {
  const t = COPY[language].profile;
  const a = COPY[language].auth;
  const c = COPY[language].common;

  const [nameDraft, setNameDraft] = useState(userName);
  const [savingName, setSavingName] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportJsonDone, setExportJsonDone] = useState(false);
  const [micTesting, setMicTesting] = useState(false);
  const [micDiag, setMicDiag] = useState<{
    getUserMediaResult: string;
    permissionState: string;
    audioInputs: string[];
    hasMediaRecorder: boolean;
    supportedMimeTypes: string[];
    isStandalone: boolean;
    isSecureContext: boolean;
    protocol: string;
  } | null>(null);

  useEffect(() => {
    setNameDraft(userName);
  }, [userName]);

  const initial = (userName.trim() || authEmail || 'U').charAt(0).toUpperCase();

  const handleSaveName = async () => {
    const clean = nameDraft.trim().slice(0, 64);
    if (!clean || clean === userName.trim()) return;
    setSavingName(true);
    try {
      await onSaveUserName(clean);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSavingName(false);
    }
  };

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3500);
      return;
    }
    setConfirmClear(false);
    onClearLocalHistory();
  };

  const handleSignOutClick = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  const handleTestMicrophone = async () => {
    setMicTesting(true);
    let getUserMediaResult: string = t.micDiagOk;
    let streamPromise: Promise<MediaStream> | null = null;

    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    ) {
      try {
        streamPromise = navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (syncErr) {
        const e = syncErr as { name?: string; message?: string };
        getUserMediaResult = `${e?.name || 'Error'}${e?.message ? `: ${e.message}` : ''}`;
      }
    } else {
      getUserMediaResult = 'TypeError: navigator.mediaDevices.getUserMedia is unavailable';
    }

    if (streamPromise) {
      try {
        const stream = await streamPromise;
        const count = stream.getAudioTracks().length;
        stream.getTracks().forEach((tr) => {
          try {
            tr.stop();
          } catch {
            // ignore
          }
        });
        getUserMediaResult = `${t.micDiagOk} (${count} track${count === 1 ? '' : 's'})`;
      } catch (err) {
        const e = err as { name?: string; message?: string };
        const name = e?.name || (err instanceof TypeError ? 'TypeError' : 'Error');
        const msg = e?.message || String(err || '');
        console.error('[BreakPoint Mic Diagnostic] getUserMedia failed:', name, msg, err);
        getUserMediaResult = msg ? `${name}: ${msg}` : name;
      }
    }

    let permissionState: string = t.micDiagUnsupportedPerm;
    if (
      typeof navigator !== 'undefined' &&
      navigator.permissions &&
      typeof navigator.permissions.query === 'function'
    ) {
      try {
        const status = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        permissionState = status.state;
      } catch {
        permissionState = t.micDiagUnsupportedPerm;
      }
    }

    let audioInputs: string[] = [];
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.enumerateDevices === 'function'
    ) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        audioInputs = devices
          .filter((d) => d.kind === 'audioinput')
          .map((d, idx) => d.label?.trim() || `audioinput #${idx + 1} (${d.deviceId ? d.deviceId.slice(0, 8) : 'no-id'})`);
      } catch (err) {
        const e = err as { name?: string; message?: string };
        audioInputs = [`${e?.name || 'Error'}: ${e?.message || 'enumerateDevices failed'}`];
      }
    }

    const hasMediaRecorder = typeof MediaRecorder !== 'undefined';
    const mimeCandidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/aac',
      'audio/wav',
    ];
    const supportedMimeTypes =
      hasMediaRecorder && typeof MediaRecorder.isTypeSupported === 'function'
        ? mimeCandidates.filter((m) => {
            try {
              return MediaRecorder.isTypeSupported(m);
            } catch {
              return false;
            }
          })
        : [];

    const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { standalone?: boolean }) : null;
    const isStandalone =
      typeof window !== 'undefined' &&
      (Boolean(nav?.standalone) ||
        Boolean(window.matchMedia?.('(display-mode: standalone)').matches));
    const isSecureContext =
      typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;
    const protocol =
      typeof window !== 'undefined' ? window.location.protocol : '';

    setMicDiag({
      getUserMediaResult,
      permissionState,
      audioInputs,
      hasMediaRecorder,
      supportedMimeTypes,
      isStandalone,
      isSecureContext,
      protocol,
    });
    setMicTesting(false);
  };

  return (
    <div className="w-full max-w-full space-y-[var(--bp-section-gap)]">
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={c.back}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
        >
          <ArrowLeft className="h-5 w-5 rtl:scale-x-[-1]" strokeWidth={1.85} />
        </button>

        <h1 className="truncate text-[clamp(1rem,3vw,1.0625rem)] font-semibold text-[var(--text-primary)]">
          {t.title}
        </h1>

        <div className="w-[44px]" />
      </header>

      {/* Signed-in Identity Card with Avatar Initial */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)]">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="liquid-glass flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[19px] font-bold text-[#B6E21E]">
            {initial}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[16px] font-bold text-[var(--text-primary)]">
              {userName || c.defaultName}
            </p>
            <p dir={authEmail ? 'ltr' : undefined} className="mt-0.5 truncate text-[12.5px] text-[var(--text-secondary)]">
              {authEmail || (authMethod === 'guest' ? c.localGuest : '—')}
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-1 text-[11.5px] font-semibold text-[var(--text-primary)]">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--semantic-profit)]" />
          <span>
            {authMethod === 'google'
              ? a.methodGoogle
              : authMethod === 'password'
                ? a.methodPassword
                : authMethod === 'guest'
                  ? a.methodGuest
                  : a.methodOtp}
          </span>
        </span>
      </section>

      <div className="grid grid-cols-1 gap-[var(--bp-section-gap)] md:grid-cols-2">
        {/* User Preferences */}
        <section className="space-y-4 rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)]">
          {/* Editable First Name */}
          <div className="rounded-2xl bg-[var(--bg-input)] px-3.5 py-2">
            <label
              htmlFor="prof-name"
              className="block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {a.firstNameLabel}
            </label>
            <div className="mt-0.5 flex items-center gap-2">
              <input
                id="prof-name"
                type="text"
                maxLength={64}
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={() => void handleSaveName()}
                placeholder={t.userNamePlaceholder}
                className="min-h-[44px] w-full min-w-0 bg-transparent text-[16px] font-medium text-[var(--text-primary)] focus:outline-none"
              />
              {nameDraft.trim() && nameDraft.trim() !== userName.trim() && (
                  <button
                    type="button"
                    disabled={savingName}
                    onClick={() => void handleSaveName()}
                    className="liquid-glass-btn shrink-0 rounded-[16px] px-3 py-1 text-[11.5px] font-semibold text-white"
                  >
                  {savingName ? '...' : a.saveName}
                </button>
              )}
              {savedNotice && (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-semibold text-[var(--semantic-profit)]">
                  <Check className="h-3.5 w-3.5" />
                  {a.nameSaved}
                </span>
              )}
            </div>
          </div>

          {/* Appearance */}
          <div>
            <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              {t.appearanceLabel}
            </span>
            <div className="grid grid-cols-2 gap-1.5 rounded-[22px] bg-[var(--bg-input)] p-1">
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-[18px] text-[13px] font-medium transition-colors ${
                  theme === 'light'
                    ? 'liquid-glass-chip font-semibold text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Sun className="h-4 w-4" />
                <span>{t.light}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-[18px] text-[13px] font-medium transition-colors ${
                  theme === 'dark'
                    ? 'liquid-glass-chip font-semibold text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Moon className="h-4 w-4" />
                <span>{t.dark}</span>
              </button>
            </div>
          </div>

          {/* Language (English LTR / Arabic RTL / German LTR) */}
          <div>
            <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              {t.languageLabel}
            </span>
            <div className="grid grid-cols-3 gap-1.5 rounded-[22px] bg-[var(--bg-input)] p-1">
              {(
                [
                  ['en', t.english],
                  ['ar', t.arabic],
                  ['de', t.german],
                ] as [Language, string][]
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onChangeLanguage(code)}
                  className={`min-h-[40px] truncate rounded-[18px] px-1.5 text-[12px] font-medium transition-colors ${
                    language === code
                      ? 'liquid-glass-chip font-semibold text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Default Currency */}
          <div>
            <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              {t.currencyLabel}
            </span>
            <div className="grid grid-cols-3 gap-1.5 rounded-[22px] bg-[var(--bg-input)] p-1 sm:grid-cols-6 md:grid-cols-3">
              {CURRENCIES.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onChangeCurrency(code)}
                  className={`font-num min-h-[38px] rounded-[18px] text-[12px] font-semibold transition-colors ${
                    currency === code
                      ? 'liquid-glass-chip text-[#B6E21E]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Cloud / Account Sync & Sign Out */}
        <div className="space-y-4">
          <section className="space-y-3 rounded-[22px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4.5">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[#84A80C] dark:text-[#B6E21E]" />
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                {t.storageTitle}
              </h2>
            </div>

            <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
              {authMethod === 'guest' ? t.storageLocalOnly : t.storageHybridActive}
            </p>

            {authMethod !== 'guest' && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-input)] px-3 py-2 text-[11.5px]">
                <span className="text-[var(--text-secondary)]">
                  {syncStatus === 'syncing'
                    ? c.syncing
                    : syncStatus === 'error'
                      ? c.syncError
                      : syncStatus === 'synced' && lastSyncedAt
                        ? `${c.syncDone} · ${new Date(lastSyncedAt).toLocaleTimeString()}`
                        : c.syncedAccount}
                </span>
                <button
                  type="button"
                  disabled={syncStatus === 'syncing'}
                  onClick={() => void onSyncNow()}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                  />
                  <span>{c.syncNow}</span>
                </button>
              </div>
            )}

            {onExportAllJson && (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    onExportAllJson();
                    setExportJsonDone(true);
                    window.setTimeout(() => setExportJsonDone(false), 2200);
                  }}
                  className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[#B6E21E]"
                >
                  {exportJsonDone ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--semantic-profit)]" />
                      <span>{t.exportAllJsonDone}</span>
                    </>
                  ) : (
                    <>
                      <FileArchive className="h-3.5 w-3.5 text-[#84A80C] dark:text-[#B6E21E]" />
                      <span>{t.exportAllJsonBtn}</span>
                    </>
                  )}
                </button>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {t.exportAllJsonHint}
                </p>
              </div>
            )}

            {historyCount > 0 && (
              <button
                type="button"
                onClick={handleClearClick}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] text-[12px] font-medium text-[var(--semantic-loss)] hover:bg-[var(--semantic-loss-soft)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {confirmClear ? t.storageClearConfirm : t.storageClearLocal}
                </span>
              </button>
            )}
          </section>

          {/* Brand Card & Sign out */}
          <section className="space-y-3 rounded-[22px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4.5">
            <div className="flex items-center gap-3">
              <BreakPointLogo size={38} />
              <div className="min-w-0">
                <p className="text-[14.5px] font-bold text-[var(--text-primary)]">
                  {COPY[language].about.appName}
                </p>
                <p className="text-[11.5px] font-medium text-[#608206] dark:text-[#B6E21E]">
                  {COPY[language].about.supervisor}
                </p>
                <p className="truncate text-[11.5px] text-[var(--text-secondary)]">
                  {COPY[language].tagline}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenAbout}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] text-[13px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[#B6E21E]"
            >
              <Info className="h-4 w-4 text-[#84A80C] dark:text-[#B6E21E]" />
              <span>{COPY[language].about.title}</span>
            </button>

            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOutClick()}
              className={`flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] text-[13.5px] font-semibold transition-colors disabled:opacity-50 ${
                authMethod === 'guest'
                  ? 'text-[var(--text-primary)] hover:border-[#B6E21E]'
                  : 'text-[var(--semantic-loss)] hover:bg-[var(--semantic-loss-soft)]'
              }`}
            >
              {signingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : authMethod === 'guest' ? (
                <LogIn className="h-4 w-4" />
              ) : (
                <LogOut className="h-4 w-4" />
              )}
              <span>{authMethod === 'guest' ? a.signInWithAccount : a.signOut}</span>
            </button>
          </section>
        </div>
      </div>

      <PWAInstallButton language={language} variant="card" />

      <button
        type="button"
        onClick={onReplaySplash}
        className="min-h-[48px] w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
      >
        {t.replaySplash}
      </button>

      {/* Discreet hidden microphone diagnostic trigger */}
      <div className="pt-1 text-center">
        <button
          type="button"
          disabled={micTesting}
          onClick={() => void handleTestMicrophone()}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-muted)] opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
        >
          {micTesting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Mic className="h-3.5 w-3.5" />
          )}
          <span>{micTesting ? t.micTesting : t.micTestBtn}</span>
        </button>

        {micDiag && (
          <div className="mt-2 space-y-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 text-start text-[11.5px]">
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t.micDiagGetUserMedia}:
              </span>
              <span dir="ltr" className="font-mono break-all text-end text-[var(--text-primary)]">
                {micDiag.getUserMediaResult}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t.micDiagPermission}:
              </span>
              <span dir="ltr" className="font-mono text-end text-[var(--text-primary)]">
                {micDiag.permissionState}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t.micDiagInputs} ({micDiag.audioInputs.length}):
              </span>
              <span dir="ltr" className="font-mono break-all text-end text-[var(--text-primary)]">
                {micDiag.audioInputs.length > 0
                  ? micDiag.audioInputs.join(' | ')
                  : t.micDiagNone}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t.micDiagMediaRecorder}:
              </span>
              <span className="font-mono text-[var(--text-primary)]">
                {micDiag.hasMediaRecorder ? t.micDiagYes : t.micDiagNo}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t.micDiagMimeTypes}:
              </span>
              <span dir="ltr" className="font-mono break-all text-end text-[var(--text-primary)]">
                {micDiag.supportedMimeTypes.length > 0
                  ? micDiag.supportedMimeTypes.join(', ')
                  : t.micDiagNone}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t.micDiagDisplayMode}:
              </span>
              <span className="text-end text-[var(--text-primary)]">
                {micDiag.isStandalone ? t.micDiagStandalone : t.micDiagBrowserTab}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-[var(--text-secondary)]">
                {t.micDiagSecureContext}:
              </span>
              <span dir="ltr" className="font-mono text-end text-[var(--text-primary)]">
                {micDiag.isSecureContext ? t.micDiagYes : t.micDiagNo} ({micDiag.protocol})
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
