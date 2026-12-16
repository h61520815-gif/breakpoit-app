import { User, onAuthStateChanged, signOut } from 'firebase/auth';
import { Loader2, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { BreakPointLogo } from './components/BreakPointLogo';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DesktopTopBar } from './components/DesktopTopBar';
import { FloatingBottomNav } from './components/FloatingBottomNav';
import { OfflineIndicator } from './components/PWAInstallControls';
import { SplashScreen } from './components/SplashScreen';
import {
  BasketFormDraftState,
  buildBasketDraftFromImport,
  buildBasketDraftFromSaved,
  createInitialBasketFormDraft,
} from './components/MultiProductBreakEvenTab';
import {
  ImportedBasketFormPayload,
  SpreadsheetImportModal,
} from './components/SpreadsheetImportModal';
import { ViewOnlyShareView } from './components/ViewOnlyShareView';
import { AboutScreen } from './components/screens/AboutScreen';
import { AnalysesScreen } from './components/screens/AnalysesScreen';
import { AuthScreen, OtpAuthCompletedPayload } from './components/screens/AuthScreen';
import { HomeScreen } from './components/screens/HomeScreen';
import {
  AnalysisStep,
  NewAnalysisScreen,
  SingleStep2Tab,
} from './components/screens/NewAnalysisScreen';
import { ProfileScreen } from './components/screens/ProfileScreen';
import { ReportsScreen } from './components/screens/ReportsScreen';
import { ScenariosScreen } from './components/screens/ScenariosScreen';
import {
  ActiveScreen,
  MultiProductAssistantContext,
  SavedAnalysis,
  SavedMultiProductAnalysis,
  SavedScenarioSet,
  ScenarioPlanInputs,
} from './engines/analysisTypes';
import {
  AiEnabledSkillsMap,
  AiSkillId,
  DEFAULT_ENABLED_SKILLS,
  normalizeEnabledSkills,
} from './engines/aiSkills';
import {
  AiChatThread,
  AiProposedScenarioValues,
  AiUserMemory,
} from './engines/aiTypes';
import {
  evaluateAnalysis,
  normalizeAnalysisRecord,
} from './engines/evaluateAnalysis';
import {
  cloneMultiProductRows,
  evaluateMultiProductBasket,
  normalizeMultiProductRecord,
} from './engines/multiProductBreakeven';
import {
  clonePlan,
  normalizeScenarioSetRecord,
} from './engines/scenarioComparison';
import {
  auth,
  clearGoogleRedirectPending,
  consumeGoogleRedirectResult,
  isGoogleRedirectPending,
} from './firebase';
import {
  COPY,
  createEmptyDraft,
  getBreakEvenSampleDraft,
} from './i18n/translations';
import {
  clearAiMemoryFromFirestore,
  deleteAiChatFromFirestore,
  deleteAnalysisFromFirestore,
  deleteMultiProductAnalysisFromFirestore,
  deleteScenarioSetFromFirestore,
  extractFirstName,
  fetchUserAiChatsFromFirestore,
  fetchUserAiMemoryFromFirestore,
  fetchUserAnalysesFromFirestore,
  fetchUserMultiProductAnalysesFromFirestore,
  fetchUserScenarioSetsFromFirestore,
  saveAiChatToFirestore,
  saveAiMemoryToFirestore,
  saveAnalysisToFirestore,
  saveMultiProductAnalysisToFirestore,
  saveScenarioSetToFirestore,
  syncGoogleUserProfile,
  updateFirestoreUserProfileFields,
} from './services/firestoreUserService';
import {
  BreakPointJsonBackup,
  buildFullJsonBackup,
  downloadJsonBackupFile,
} from './utils/backupJson';
import { CurrencyCode, Language, ThemeMode } from './utils/formatters';
import {
  buildViewOnlyShareUrl,
  clearShareFromLocation,
  parseShareFromLocation,
} from './utils/shareLink';

const DEVICE_PREF_KEYS = {
  language: 'breakpoint.lang.v4',
  theme: 'breakpoint.theme.v4',
  currency: 'breakpoint.currency.v4',
  guestSession: 'breakpoint.guestSession.v1',
};

const GUEST_UID = 'guest:local';
const SESSION_UID_MARKER = 'bp.activeSessionUid';
const SHARED_FORM_DRAFT_KEY = 'bp.sharedFormDraft.v1';

interface SharedFormDraftSnapshot {
  uid: string | null;
  isMultiProductTabOpen: boolean;
  draft: SavedAnalysis;
  calculatedDraft: SavedAnalysis | null;
  basketDraft: BasketFormDraftState;
  activeId: string | null;
  step2Tab: SingleStep2Tab;
  activeScreen: ActiveScreen;
  analysisStep: AnalysisStep;
}

function readSharedFormDraft(): SharedFormDraftSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(SHARED_FORM_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SharedFormDraftSnapshot>;
    if (!parsed || !parsed.draft || !parsed.basketDraft) return null;
    const validScreen: ActiveScreen =
      parsed.activeScreen === 'home' ||
      parsed.activeScreen === 'new_analysis' ||
      parsed.activeScreen === 'results' ||
      parsed.activeScreen === 'table' ||
      parsed.activeScreen === 'analyses' ||
      parsed.activeScreen === 'scenarios' ||
      parsed.activeScreen === 'reports' ||
      parsed.activeScreen === 'profile' ||
      parsed.activeScreen === 'about'
        ? parsed.activeScreen
        : 'home';
    const validStep: AnalysisStep =
      parsed.analysisStep === 'results' ? 'results' : 'inputs';
    const validTab: SingleStep2Tab =
      parsed.step2Tab === 'chart' || parsed.step2Tab === 'table'
        ? parsed.step2Tab
        : 'analysis';
    const fallbackCurrency = parsed.basketDraft.basketCurrency || 'EGP';
    const baseBasket = createInitialBasketFormDraft(fallbackCurrency);
    return {
      uid: typeof parsed.uid === 'string' ? parsed.uid : null,
      isMultiProductTabOpen: Boolean(parsed.isMultiProductTabOpen),
      draft: normalizeAnalysisRecord(parsed.draft),
      calculatedDraft: parsed.calculatedDraft
        ? normalizeAnalysisRecord(parsed.calculatedDraft)
        : null,
      basketDraft: {
        ...baseBasket,
        ...parsed.basketDraft,
        products:
          Array.isArray(parsed.basketDraft.products) &&
          parsed.basketDraft.products.length >= 2
            ? cloneMultiProductRows(parsed.basketDraft.products)
            : baseBasket.products,
      },
      activeId: typeof parsed.activeId === 'string' ? parsed.activeId : null,
      step2Tab: validTab,
      activeScreen: validScreen,
      analysisStep: validStep,
    };
  } catch {
    return null;
  }
}

function writeSharedFormDraft(snapshot: SharedFormDraftSnapshot) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(SHARED_FORM_DRAFT_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore
  }
}

function clearSharedFormDraft() {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(SHARED_FORM_DRAFT_KEY);
  } catch {
    // ignore
  }
}

type AuthMode = 'google' | 'password' | 'otp' | 'guest';

interface AuthSessionState {
  mode: AuthMode;
  uid: string;
  email: string;
  firstName: string;
  loginCount: number;
  needsName: boolean;
  token: string | null;
}

function isFirebaseCloudMode(mode: AuthMode | null | undefined): boolean {
  return mode === 'google' || mode === 'password';
}

interface StoredGuestSession {
  active: boolean;
  firstName: string;
}

function readGuestSession(): StoredGuestSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DEVICE_PREF_KEYS.guestSession);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGuestSession>;
    return {
      active: Boolean(parsed.active),
      firstName: typeof parsed.firstName === 'string' ? parsed.firstName.slice(0, 64) : '',
    };
  } catch {
    return null;
  }
}

function writeGuestSession(next: StoredGuestSession) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DEVICE_PREF_KEYS.guestSession, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function deactivateGuestSession() {
  const prev = readGuestSession();
  writeGuestSession({ active: false, firstName: prev?.firstName ?? '' });
}

function getScopedStorageKeys(uid: string) {
  const safeUid = uid.replace(/[^a-zA-Z0-9._:@-]/g, '_');
  return {
    history: `breakpoint.v5.${safeUid}.history`,
    activeId: `breakpoint.v5.${safeUid}.activeId`,
    scenarioSets: `breakpoint.v5.${safeUid}.scenarioSets`,
    multiProductAnalyses: `breakpoint.v5.${safeUid}.multiProductAnalyses`,
    aiChats: `breakpoint.v5.${safeUid}.aiChats`,
    aiSkills: `breakpoint.v5.${safeUid}.aiSkills`,
    aiMemory: `breakpoint.v5.${safeUid}.aiMemory`,
  };
}

function readLanguage(): Language {
  try {
    const val = localStorage.getItem(DEVICE_PREF_KEYS.language);
    if (val === 'en' || val === 'ar' || val === 'de') return val;
  } catch {
    // ignore
  }
  return 'en';
}

function readTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(DEVICE_PREF_KEYS.theme);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // ignore
  }
  return 'light';
}

function readCurrency(): CurrencyCode {
  try {
    const val = localStorage.getItem(DEVICE_PREF_KEYS.currency) as CurrencyCode;
    if (['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].includes(val)) return val;
  } catch {
    // ignore
  }
  return 'EGP';
}

function readScopedHistory(uid: string): SavedAnalysis[] {
  try {
    const raw = localStorage.getItem(getScopedStorageKeys(uid).history);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedAnalysis[];
      if (Array.isArray(parsed)) {
        return parsed.map((item) => normalizeAnalysisRecord(item));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function writeScopedHistory(uid: string, items: SavedAnalysis[]) {
  try {
    localStorage.setItem(getScopedStorageKeys(uid).history, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function readScopedActiveId(uid: string): string | null {
  try {
    return localStorage.getItem(getScopedStorageKeys(uid).activeId);
  } catch {
    return null;
  }
}

function writeScopedActiveId(uid: string, activeId: string | null) {
  try {
    const key = getScopedStorageKeys(uid).activeId;
    if (activeId) {
      localStorage.setItem(key, activeId);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

function mergeAnalysesByUpdated(
  local: SavedAnalysis[],
  remote: SavedAnalysis[],
): SavedAnalysis[] {
  const byId = new Map<string, SavedAnalysis>();
  for (const item of local) {
    byId.set(item.id, item);
  }
  for (const item of remote) {
    const existing = byId.get(item.id);
    if (!existing || (item.updatedAt || '') > (existing.updatedAt || '')) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  );
}

function readScopedAiChats(uid: string): AiChatThread[] {
  try {
    const raw = localStorage.getItem(getScopedStorageKeys(uid).aiChats);
    if (raw) {
      const parsed = JSON.parse(raw) as AiChatThread[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function writeScopedAiChats(uid: string, threads: AiChatThread[]) {
  try {
    localStorage.setItem(
      getScopedStorageKeys(uid).aiChats,
      JSON.stringify(threads.slice(0, 30)),
    );
  } catch {
    // ignore
  }
}

function readScopedAiSkills(uid: string): AiEnabledSkillsMap {
  try {
    const raw = localStorage.getItem(getScopedStorageKeys(uid).aiSkills);
    if (raw) {
      return normalizeEnabledSkills(JSON.parse(raw));
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_ENABLED_SKILLS };
}

function writeScopedAiSkills(uid: string, skills: AiEnabledSkillsMap) {
  try {
    localStorage.setItem(
      getScopedStorageKeys(uid).aiSkills,
      JSON.stringify(skills),
    );
  } catch {
    // ignore
  }
}

function readScopedAiMemory(uid: string): AiUserMemory | null {
  try {
    const raw = localStorage.getItem(getScopedStorageKeys(uid).aiMemory);
    if (raw) {
      const parsed = JSON.parse(raw) as AiUserMemory;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function writeScopedAiMemory(uid: string, memory: AiUserMemory | null) {
  try {
    const key = getScopedStorageKeys(uid).aiMemory;
    if (!memory) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(memory));
    }
  } catch {
    // ignore
  }
}

function mergeAiChatsByUpdated(
  local: AiChatThread[],
  remote: AiChatThread[],
): AiChatThread[] {
  const byId = new Map<string, AiChatThread>();
  for (const item of local) {
    byId.set(item.id, item);
  }
  for (const item of remote) {
    const existing = byId.get(item.id);
    if (!existing || (item.updatedAt || '') > (existing.updatedAt || '')) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    )
    .slice(0, 30);
}

function readScopedScenarioSets(uid: string): SavedScenarioSet[] {
  try {
    const raw = localStorage.getItem(getScopedStorageKeys(uid).scenarioSets);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown[];
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => normalizeScenarioSetRecord(item))
          .filter((item): item is SavedScenarioSet => item !== null);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function writeScopedScenarioSets(uid: string, sets: SavedScenarioSet[]) {
  try {
    localStorage.setItem(
      getScopedStorageKeys(uid).scenarioSets,
      JSON.stringify(sets),
    );
  } catch {
    // ignore
  }
}

function mergeScenarioSetsByUpdated(
  local: SavedScenarioSet[],
  remote: SavedScenarioSet[],
): SavedScenarioSet[] {
  const byId = new Map<string, SavedScenarioSet>();
  for (const item of local) {
    byId.set(item.id, item);
  }
  for (const item of remote) {
    const existing = byId.get(item.id);
    if (!existing || (item.updatedAt || '') > (existing.updatedAt || '')) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  );
}

function readScopedMultiProductAnalyses(
  uid: string,
): SavedMultiProductAnalysis[] {
  try {
    const raw = localStorage.getItem(
      getScopedStorageKeys(uid).multiProductAnalyses,
    );
    if (raw) {
      const parsed = JSON.parse(raw) as unknown[];
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => normalizeMultiProductRecord(item))
          .filter((item): item is SavedMultiProductAnalysis => item !== null);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function writeScopedMultiProductAnalyses(
  uid: string,
  items: SavedMultiProductAnalysis[],
) {
  try {
    localStorage.setItem(
      getScopedStorageKeys(uid).multiProductAnalyses,
      JSON.stringify(items),
    );
  } catch {
    // ignore
  }
}

function mergeMultiProductByUpdated(
  local: SavedMultiProductAnalysis[],
  remote: SavedMultiProductAnalysis[],
): SavedMultiProductAnalysis[] {
  const byId = new Map<string, SavedMultiProductAnalysis>();
  for (const item of local) {
    byId.set(item.id, item);
  }
  for (const item of remote) {
    const existing = byId.get(item.id);
    if (!existing || (item.updatedAt || '') > (existing.updatedAt || '')) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
  );
}

function hasAnalysisInputsChanged(
  live: SavedAnalysis,
  calc: SavedAnalysis,
): boolean {
  if (
    live.analysisTab !== calc.analysisTab ||
    live.currency !== calc.currency ||
    (live.fixedCosts ?? null) !== (calc.fixedCosts ?? null) ||
    (live.variableCostPerUnit ?? null) !== (calc.variableCostPerUnit ?? null) ||
    (live.sellingPricePerUnit ?? null) !== (calc.sellingPricePerUnit ?? null) ||
    (live.expectedUnitsToSell ?? null) !== (calc.expectedUnitsToSell ?? null) ||
    (live.expectedMonthlyUnits ?? null) !== (calc.expectedMonthlyUnits ?? null) ||
    (live.targetProfit ?? null) !== (calc.targetProfit ?? null) ||
    (live.tableStart ?? null) !== (calc.tableStart ?? null) ||
    (live.tableStep ?? null) !== (calc.tableStep ?? null)
  ) {
    return true;
  }

  const liveFixed = live.fixedCostItems;
  const calcFixed = calc.fixedCostItems;
  if (liveFixed.length !== calcFixed.length) return true;
  for (let i = 0; i < liveFixed.length; i += 1) {
    if (
      (liveFixed[i].amount ?? null) !== (calcFixed[i].amount ?? null) ||
      liveFixed[i].label !== calcFixed[i].label
    ) {
      return true;
    }
  }

  const liveVar = live.variableCostItems;
  const calcVar = calc.variableCostItems;
  if (liveVar.length !== calcVar.length) return true;
  for (let i = 0; i < liveVar.length; i += 1) {
    if (
      (liveVar[i].amount ?? null) !== (calcVar[i].amount ?? null) ||
      liveVar[i].label !== calcVar[i].label
    ) {
      return true;
    }
  }

  return false;
}

function getAppScrollTop(): number {
  if (typeof document === 'undefined') return 0;
  const rootEl = document.getElementById('root');
  if (rootEl && rootEl.scrollTop > 0) return rootEl.scrollTop;
  return typeof window !== 'undefined' ? window.scrollY || 0 : 0;
}

function setAppScrollTop(top: number) {
  if (typeof document === 'undefined') return;
  const rootEl = document.getElementById('root');
  if (rootEl) {
    rootEl.scrollTo({ top, behavior: 'auto' });
  }
  if (typeof window !== 'undefined') {
    window.scrollTo({ top, behavior: 'auto' });
  }
}

function getHashForRoute(
  screen: ActiveScreen,
  step: AnalysisStep = 'inputs',
): string {
  if (screen === 'new_analysis') {
    return step === 'results' ? '#/analysis/results' : '#/analysis';
  }
  if (screen === 'results' || screen === 'table') {
    return '#/analysis/results';
  }
  return `#/${screen}`;
}

function buildHashUrl(hash: string): string {
  if (typeof window === 'undefined') return hash;
  return `${window.location.pathname}${window.location.search}${hash}`;
}

export default function App() {
  const [sharedPayload, setSharedPayload] = useState(() =>
    parseShareFromLocation(),
  );
  const [showSplash, setShowSplash] = useState(
    () => !parseShareFromLocation() && !isGoogleRedirectPending(),
  );
  const [language, setLanguage] = useState<Language>(readLanguage);
  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  const [currency, setCurrency] = useState<CurrencyCode>(readCurrency);

  // Auth & User-Isolated Session State
  const [authSession, setAuthSession] = useState<AuthSessionState | null>(null);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [redirectChecked, setRedirectChecked] = useState(false);
  const [redirectAuthError, setRedirectAuthError] = useState<
    'failed' | 'unsupported' | 'unverified' | null
  >(null);
  const [otpCookieReady, setOtpCookieReady] = useState(false);
  const [guestChecked, setGuestChecked] = useState(false);
  const pendingSignupNameRef = useRef<string | null>(null);

  const [initialSessionDraft] = useState<SharedFormDraftSnapshot | null>(() =>
    readSharedFormDraft(),
  );
  const hasInitialSessionDraftRef = useRef<boolean>(Boolean(initialSessionDraft));

  const [history, setHistory] = useState<SavedAnalysis[]>([]);
  const [scenarioSets, setScenarioSets] = useState<SavedScenarioSet[]>([]);
  const [multiProductAnalyses, setMultiProductAnalyses] = useState<
    SavedMultiProductAnalysis[]
  >([]);
  const [activeId, setActiveId] = useState<string | null>(
    () => initialSessionDraft?.activeId ?? null,
  );
  const [aiChats, setAiChats] = useState<AiChatThread[]>([]);
  const [activeAiChatId, setActiveAiChatId] = useState<string | null>(null);
  const [aiMemory, setAiMemory] = useState<AiUserMemory | null>(null);
  const [enabledSkills, setEnabledSkills] = useState<AiEnabledSkillsMap>(() => ({
    ...DEFAULT_ENABLED_SKILLS,
  }));

  const [isMultiProductTabOpen, setIsMultiProductTabOpen] = useState<boolean>(
    () => initialSessionDraft?.isMultiProductTabOpen ?? false,
  );
  const [draft, setDraft] = useState<SavedAnalysis>(
    () =>
      initialSessionDraft?.draft ??
      createEmptyDraft(readLanguage(), readCurrency(), 'required_units'),
  );
  const [calculatedDraft, setCalculatedDraft] = useState<SavedAnalysis | null>(
    () => initialSessionDraft?.calculatedDraft ?? null,
  );
  const [basketDraft, setBasketDraft] = useState<BasketFormDraftState>(
    () =>
      initialSessionDraft?.basketDraft ??
      createInitialBasketFormDraft(readCurrency()),
  );

  const [activeScreen, setActiveScreen] = useState<ActiveScreen>(() => {
    if (!initialSessionDraft) return 'home';
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    if (hash === '#/analysis' || hash === '#/analysis/results') {
      return 'new_analysis';
    }
    return initialSessionDraft.activeScreen;
  });
  const [analysisStep, setAnalysisStep] = useState<AnalysisStep>(() => {
    if (!initialSessionDraft) return 'inputs';
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const wantsResults =
      hash === '#/analysis/results' ||
      (hash !== '#/analysis' && initialSessionDraft.analysisStep === 'results');
    if (!wantsResults) return 'inputs';
    if (initialSessionDraft.isMultiProductTabOpen) {
      return initialSessionDraft.basketDraft.calculatedBasket
        ? 'results'
        : 'inputs';
    }
    return initialSessionDraft.calculatedDraft ? 'results' : 'inputs';
  });
  const [step2Tab, setStep2Tab] = useState<SingleStep2Tab>(
    () => initialSessionDraft?.step2Tab ?? 'analysis',
  );
  const [step2ScrollTrigger, setStep2ScrollTrigger] = useState(0);
  const [historyResetKey, setHistoryResetKey] = useState(0);
  const screen1ScrollTopRef = useRef<number>(0);
  const restoreScrollOnInputsRef = useRef<boolean>(false);
  const [pendingOpenScenarioSet, setPendingOpenScenarioSet] =
    useState<SavedScenarioSet | null>(null);
  const [multiProductAssistantCtx, setMultiProductAssistantCtx] =
    useState<MultiProductAssistantContext | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [syncStatus, setSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'error'
  >('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const otpSyncTimerRef = useRef<number | null>(null);
  const otpScenarioSyncTimerRef = useRef<number | null>(null);
  const otpMultiProductSyncTimerRef = useRef<number | null>(null);
  const otpAiSyncTimerRef = useRef<number | null>(null);
  const firestoreEditTimerRef = useRef<number | null>(null);
  const hydratingGoogleRef = useRef<{
    uid: string;
    promise: Promise<void>;
  } | null>(null);

  const loadAnalysisIntoDraft = useCallback(
    (item: SavedAnalysis, options?: { calculated?: boolean }) => {
      const normalized = normalizeAnalysisRecord(item);
      setDraft(normalized);
      setCalculatedDraft(options?.calculated ? normalized : null);
    },
    [],
  );

  const resetDraft = useCallback((lang: Language, curr: CurrencyCode) => {
    setDraft(createEmptyDraft(lang, curr, 'required_units'));
    setCalculatedDraft(null);
  }, []);

  // Persist complete shared form state into sessionStorage so reloads restore every input
  useEffect(() => {
    const canPersist =
      hasInitialSessionDraftRef.current ||
      (firebaseReady &&
        otpCookieReady &&
        Boolean(authSession) &&
        !authSession?.needsName);
    if (!canPersist) return;
    writeSharedFormDraft({
      uid: authSession?.uid ?? initialSessionDraft?.uid ?? null,
      isMultiProductTabOpen,
      draft,
      calculatedDraft,
      basketDraft,
      activeId,
      step2Tab,
      activeScreen,
      analysisStep,
    });
  }, [
    authSession,
    firebaseReady,
    otpCookieReady,
    isMultiProductTabOpen,
    draft,
    calculatedDraft,
    basketDraft,
    activeId,
    step2Tab,
    activeScreen,
    analysisStep,
    initialSessionDraft,
  ]);

  const prevScreenRef = useRef<ActiveScreen>(activeScreen);
  useEffect(() => {
    const prev = prevScreenRef.current;
    prevScreenRef.current = activeScreen;
    if (prev === 'analyses' && activeScreen !== 'analyses') {
      setSearchQuery('');
    }
  }, [activeScreen]);

  const pushAppRoute = useCallback(
    (
      screen: ActiveScreen,
      step: AnalysisStep = 'inputs',
      extra?: { hasInputsBehind?: boolean },
    ) => {
      if (typeof window === 'undefined') return;
      const targetHash = getHashForRoute(screen, step);
      const cur = window.history.state as {
        bpScreen?: ActiveScreen;
        bpStep?: AnalysisStep;
      } | null;
      if (
        cur?.bpScreen === screen &&
        (cur?.bpStep ?? 'inputs') === step &&
        window.location.hash === targetHash
      ) {
        return;
      }
      window.history.pushState(
        {
          bpScreen: screen,
          bpStep: step,
          ...(extra ?? {}),
        },
        '',
        buildHashUrl(targetHash),
      );
    },
    [],
  );

  const hasInitializedRouteRef = useRef(false);

  // Initialize base route state (after any Google redirect resolves so hash/state aren't clobbered)
  useEffect(() => {
    if (
      hasInitializedRouteRef.current ||
      !redirectChecked ||
      typeof window === 'undefined' ||
      parseShareFromLocation()
    ) {
      return;
    }
    hasInitializedRouteRef.current = true;
    const existing = window.history.state as {
      bpScreen?: ActiveScreen;
      bpStep?: AnalysisStep;
      hasInputsBehind?: boolean;
    } | null;
    if (!existing?.bpScreen) {
      if (activeScreen === 'new_analysis' && analysisStep === 'results') {
        window.history.replaceState(
          { bpScreen: 'new_analysis', bpStep: 'inputs' },
          '',
          buildHashUrl('#/analysis'),
        );
        window.history.pushState(
          { bpScreen: 'new_analysis', bpStep: 'results', hasInputsBehind: true },
          '',
          buildHashUrl('#/analysis/results'),
        );
      } else {
        window.history.replaceState(
          { bpScreen: activeScreen, bpStep: analysisStep },
          '',
          buildHashUrl(getHashForRoute(activeScreen, analysisStep)),
        );
      }
    } else if (
      activeScreen === 'new_analysis' &&
      analysisStep === 'results' &&
      !existing.hasInputsBehind
    ) {
      window.history.replaceState(
        { bpScreen: 'new_analysis', bpStep: 'inputs' },
        '',
        buildHashUrl('#/analysis'),
      );
      window.history.pushState(
        { bpScreen: 'new_analysis', bpStep: 'results', hasInputsBehind: true },
        '',
        buildHashUrl('#/analysis/results'),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redirectChecked]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as {
        bpScreen?: ActiveScreen;
        bpStep?: AnalysisStep;
      } | null;
      if (!state?.bpScreen) {
        if (analysisStep === 'results') {
          restoreScrollOnInputsRef.current = true;
          setActiveScreen('new_analysis');
          setAnalysisStep('inputs');
          window.history.pushState(
            { bpScreen: 'new_analysis', bpStep: 'inputs' },
            '',
            buildHashUrl('#/analysis'),
          );
        }
        return;
      }
      if (state.bpScreen === 'new_analysis') {
        const nextStep: AnalysisStep =
          state.bpStep === 'results' ? 'results' : 'inputs';
        if (nextStep === 'inputs') {
          restoreScrollOnInputsRef.current = true;
        }
        setActiveScreen('new_analysis');
        setAnalysisStep(nextStep);
        if (nextStep === 'results') {
          window.requestAnimationFrame(() => setAppScrollTop(0));
        }
        return;
      }
      if (state.bpScreen === 'analyses') {
        setSearchQuery('');
        setHistoryResetKey((n) => n + 1);
      }
      setPendingOpenScenarioSet(null);
      setMultiProductAssistantCtx(null);
      setAnalysisStep('inputs');
      setActiveScreen(state.bpScreen);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [analysisStep]);

  useEffect(() => {
    if (
      activeScreen === 'new_analysis' &&
      analysisStep === 'inputs' &&
      restoreScrollOnInputsRef.current
    ) {
      restoreScrollOnInputsRef.current = false;
      const savedTop = screen1ScrollTopRef.current;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setAppScrollTop(savedTop);
        });
      });
    }
  }, [activeScreen, analysisStep]);

  // Auto-dismiss splash screen smoothly after 1.1s
  useEffect(() => {
    if (!showSplash) return;
    const timer = window.setTimeout(() => setShowSplash(false), 1100);
    return () => window.clearTimeout(timer);
  }, [showSplash]);

  // Sync theme on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(DEVICE_PREF_KEYS.theme, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Sync language & RTL/LTR dir on <html>
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(DEVICE_PREF_KEYS.language, language);
    } catch {
      // ignore
    }
  }, [language]);

  useEffect(() => {
    try {
      localStorage.setItem(DEVICE_PREF_KEYS.currency, currency);
    } catch {
      // ignore
    }
  }, [currency]);

  // Load isolated per-user data for Firebase user (Google or Email/Password)
  const hydrateGoogleUser = useCallback(
    async (fbUser: User, explicitFirstName?: string) => {
      const hasPasswordProvider = fbUser.providerData.some(
        (p) => p.providerId === 'password',
      );
      const hasGoogleProvider = fbUser.providerData.some(
        (p) => p.providerId === 'google.com',
      );
      if (!fbUser.emailVerified && !hasPasswordProvider) {
        await signOut(auth);
        return;
      }

      const authMode: 'google' | 'password' =
        hasPasswordProvider && !hasGoogleProvider ? 'password' : 'google';

      if (hydratingGoogleRef.current?.uid === fbUser.uid) {
        return hydratingGoogleRef.current.promise;
      }

      const pendingName = pendingSignupNameRef.current;
      pendingSignupNameRef.current = null;
      const chosenDisplayName =
        explicitFirstName?.trim() || pendingName?.trim() || fbUser.displayName;

      const run = (async () => {
        deactivateGuestSession();
        const prevMarker = sessionStorage.getItem(SESSION_UID_MARKER);
        const shouldIncrementLogin = prevMarker !== fbUser.uid;
        sessionStorage.setItem(SESSION_UID_MARKER, fbUser.uid);

        const fallbackFirstName = extractFirstName(
          chosenDisplayName,
          fbUser.email,
        );
        setSyncStatus('syncing');
        try {
          const profile = await syncGoogleUserProfile(
            fbUser.uid,
            fallbackFirstName,
            shouldIncrementLogin,
            { language, currency, theme },
          );

          const remoteItems = await fetchUserAnalysesFromFirestore(fbUser.uid);
          const scopedLocal = readScopedHistory(fbUser.uid);
          const merged = mergeAnalysesByUpdated(scopedLocal, remoteItems);

          // Push any local-only items belonging exclusively to this uid up to Firestore
          const remoteIds = new Set(remoteItems.map((x) => x.id));
          for (const item of merged) {
            if (!remoteIds.has(item.id)) {
              await saveAnalysisToFirestore(fbUser.uid, item);
            }
          }

          writeScopedHistory(fbUser.uid, merged);
          const savedActiveId = readScopedActiveId(fbUser.uid);
          const resolvedActiveId =
            savedActiveId && merged.some((x) => x.id === savedActiveId)
              ? savedActiveId
              : merged[0]?.id ?? null;

          // Hydrate per-user AI chats
          const localChats = readScopedAiChats(fbUser.uid);
          let mergedChats = localChats;
          try {
            const remoteChats = await fetchUserAiChatsFromFirestore(fbUser.uid);
            mergedChats = mergeAiChatsByUpdated(localChats, remoteChats);
            const remoteChatIds = new Set(remoteChats.map((c) => c.id));
            for (const ch of mergedChats) {
              if (!remoteChatIds.has(ch.id)) {
                await saveAiChatToFirestore(fbUser.uid, ch);
              }
            }
            writeScopedAiChats(fbUser.uid, mergedChats);
          } catch {
            // Non-fatal fallback to scoped local cache
          }

          // Hydrate per-user standalone Scenario comparisons (never coupled to analyses)
          const localScenarioSets = readScopedScenarioSets(fbUser.uid);
          let mergedScenarioSets = localScenarioSets;
          try {
            const remoteScenarioSets = await fetchUserScenarioSetsFromFirestore(
              fbUser.uid,
            );
            mergedScenarioSets = mergeScenarioSetsByUpdated(
              localScenarioSets,
              remoteScenarioSets,
            );
            const remoteSetIds = new Set(remoteScenarioSets.map((s) => s.id));
            for (const setItem of mergedScenarioSets) {
              if (!remoteSetIds.has(setItem.id)) {
                await saveScenarioSetToFirestore(fbUser.uid, setItem);
              }
            }
            writeScopedScenarioSets(fbUser.uid, mergedScenarioSets);
          } catch {
            // Non-fatal fallback to scoped local cache
          }

          // Hydrate per-user standalone Multi-Product basket analyses (never coupled to single-product analyses)
          const localMultiProduct = readScopedMultiProductAnalyses(fbUser.uid);
          let mergedMultiProduct = localMultiProduct;
          try {
            const remoteMultiProduct =
              await fetchUserMultiProductAnalysesFromFirestore(fbUser.uid);
            mergedMultiProduct = mergeMultiProductByUpdated(
              localMultiProduct,
              remoteMultiProduct,
            );
            const remoteMpIds = new Set(remoteMultiProduct.map((m) => m.id));
            for (const mpItem of mergedMultiProduct) {
              if (!remoteMpIds.has(mpItem.id)) {
                await saveMultiProductAnalysisToFirestore(fbUser.uid, mpItem);
              }
            }
            writeScopedMultiProductAnalyses(fbUser.uid, mergedMultiProduct);
          } catch {
            // Non-fatal fallback to scoped local cache
          }

          // Hydrate per-user AI memory
          const localMem = readScopedAiMemory(fbUser.uid);
          let resolvedMemory = localMem;
          try {
            const remoteMem = await fetchUserAiMemoryFromFirestore(fbUser.uid);
            if (remoteMem) {
              resolvedMemory = remoteMem;
              writeScopedAiMemory(fbUser.uid, remoteMem);
            } else if (localMem) {
              await saveAiMemoryToFirestore(fbUser.uid, localMem);
            }
          } catch {
            // Non-fatal fallback to scoped local cache
          }

          const effectiveLang = profile.preferredLanguage ?? language;
          const effectiveCurrency = profile.preferredCurrency ?? currency;
          const effectiveTheme = profile.preferredTheme ?? theme;
          if (profile.preferredLanguage) setLanguage(profile.preferredLanguage);
          if (profile.preferredCurrency) setCurrency(profile.preferredCurrency);
          if (profile.preferredTheme) setTheme(profile.preferredTheme);

          setAuthSession({
            mode: authMode,
            uid: fbUser.uid,
            email: fbUser.email || '',
            firstName: profile.firstName,
            loginCount: profile.loginCount,
            needsName: false,
            token: null,
          });
          setHistory(merged);
          setScenarioSets(mergedScenarioSets);
          setMultiProductAnalyses(mergedMultiProduct);
          setAiChats(mergedChats);
          setActiveAiChatId(null);
          setAiMemory(resolvedMemory);

          const sessionSnapshot = readSharedFormDraft();
          const hasMatchingSessionDraft = Boolean(
            sessionSnapshot &&
              (!sessionSnapshot.uid || sessionSnapshot.uid === fbUser.uid),
          );
          if (hasMatchingSessionDraft) {
            if (!sessionSnapshot?.activeId) {
              setActiveId(resolvedActiveId);
            }
            if (sessionSnapshot && !sessionSnapshot.uid) {
              writeSharedFormDraft({ ...sessionSnapshot, uid: fbUser.uid });
            }
          } else {
            clearSharedFormDraft();
            hasInitialSessionDraftRef.current = false;
            setActiveId(resolvedActiveId);
            const resolvedItem = merged.find((x) => x.id === resolvedActiveId);
            if (resolvedItem) {
              loadAnalysisIntoDraft(resolvedItem, { calculated: true });
            } else {
              resetDraft(effectiveLang, effectiveCurrency);
            }
          }
          void effectiveTheme;
          setLastSyncedAt(new Date().toISOString());
          setSyncStatus('synced');
        } catch {
          const scopedLocal = readScopedHistory(fbUser.uid);
          const localScenarioSets = readScopedScenarioSets(fbUser.uid);
          const localMultiProduct = readScopedMultiProductAnalyses(fbUser.uid);
          const savedActiveId = readScopedActiveId(fbUser.uid);
          const resolvedActiveId =
            savedActiveId && scopedLocal.some((x) => x.id === savedActiveId)
              ? savedActiveId
              : scopedLocal[0]?.id ?? null;
          const localChats = readScopedAiChats(fbUser.uid);
          const localMem = readScopedAiMemory(fbUser.uid);

          setSyncStatus('error');
          setAuthSession({
            mode: authMode,
            uid: fbUser.uid,
            email: fbUser.email || '',
            firstName: fallbackFirstName,
            loginCount: 1,
            needsName: false,
            token: null,
          });
          setHistory(scopedLocal);
          setScenarioSets(localScenarioSets);
          setMultiProductAnalyses(localMultiProduct);
          setAiChats(localChats);
          setActiveAiChatId(null);
          setAiMemory(localMem);

          const sessionSnapshot = readSharedFormDraft();
          const hasMatchingSessionDraft = Boolean(
            sessionSnapshot &&
              (!sessionSnapshot.uid || sessionSnapshot.uid === fbUser.uid),
          );
          if (hasMatchingSessionDraft) {
            if (!sessionSnapshot?.activeId) {
              setActiveId(resolvedActiveId);
            }
            if (sessionSnapshot && !sessionSnapshot.uid) {
              writeSharedFormDraft({ ...sessionSnapshot, uid: fbUser.uid });
            }
          } else {
            clearSharedFormDraft();
            hasInitialSessionDraftRef.current = false;
            setActiveId(resolvedActiveId);
            const resolvedItem = scopedLocal.find(
              (x) => x.id === resolvedActiveId,
            );
            if (resolvedItem) {
              loadAnalysisIntoDraft(resolvedItem, { calculated: true });
            } else {
              resetDraft(language, currency);
            }
          }
        }
      })();

      hydratingGoogleRef.current = { uid: fbUser.uid, promise: run };
      try {
        await run;
      } finally {
        if (hydratingGoogleRef.current?.promise === run) {
          hydratingGoogleRef.current = null;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Load isolated per-user data for Email OTP session
  const hydrateOtpUser = useCallback(
    async (
      email: string,
      firstName: string,
      loginCount: number,
      needsName: boolean,
      token: string | null,
      prefs?: {
        preferredLanguage?: Language;
        preferredCurrency?: CurrencyCode;
        preferredTheme?: ThemeMode;
      },
    ) => {
      if (prefs?.preferredLanguage) setLanguage(prefs.preferredLanguage);
      if (prefs?.preferredCurrency) setCurrency(prefs.preferredCurrency);
      if (prefs?.preferredTheme) setTheme(prefs.preferredTheme);
      const effectiveLang = prefs?.preferredLanguage ?? language;
      const effectiveCurrency = prefs?.preferredCurrency ?? currency;
      deactivateGuestSession();
      const uid = `otp:${email.toLowerCase()}`;
      setAuthSession({
        mode: 'otp',
        uid,
        email,
        firstName,
        loginCount,
        needsName,
        token,
      });

      if (needsName) {
        setHistory([]);
        setScenarioSets([]);
        setMultiProductAnalyses([]);
        setActiveId(null);
        setAiChats([]);
        setActiveAiChatId(null);
        setAiMemory(null);
        return;
      }

      setSyncStatus('syncing');
      try {
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const [res, scenariosRes, multiProductRes, aiRes, memRes] =
          await Promise.all([
            fetch('/api/analyses', { headers, credentials: 'same-origin' }),
            fetch('/api/scenario-sets', { headers, credentials: 'same-origin' }),
            fetch('/api/multi-product-analyses', {
              headers,
              credentials: 'same-origin',
            }),
            fetch('/api/ai/chats', { headers, credentials: 'same-origin' }),
            fetch('/api/ai/memory', { headers, credentials: 'same-origin' }),
          ]);
        const scopedLocal = readScopedHistory(uid);
        const localScenarioSets = readScopedScenarioSets(uid);
        const localMultiProduct = readScopedMultiProductAnalyses(uid);
        const localChats = readScopedAiChats(uid);
        const localMem = readScopedAiMemory(uid);
        if (scenariosRes.ok) {
          const sData = (await scenariosRes.json()) as { scenarioSets?: unknown[] };
          const remoteSets = Array.isArray(sData.scenarioSets)
            ? sData.scenarioSets
                .map((item) => normalizeScenarioSetRecord(item))
                .filter((item): item is SavedScenarioSet => item !== null)
            : [];
          const mergedSets = mergeScenarioSetsByUpdated(localScenarioSets, remoteSets);
          writeScopedScenarioSets(uid, mergedSets);
          setScenarioSets(mergedSets);
        } else {
          setScenarioSets(localScenarioSets);
        }
        if (multiProductRes.ok) {
          const mpData = (await multiProductRes.json()) as {
            multiProductAnalyses?: unknown[];
          };
          const remoteMp = Array.isArray(mpData.multiProductAnalyses)
            ? mpData.multiProductAnalyses
                .map((item) => normalizeMultiProductRecord(item))
                .filter((item): item is SavedMultiProductAnalysis => item !== null)
            : [];
          const mergedMp = mergeMultiProductByUpdated(localMultiProduct, remoteMp);
          writeScopedMultiProductAnalyses(uid, mergedMp);
          setMultiProductAnalyses(mergedMp);
        } else {
          setMultiProductAnalyses(localMultiProduct);
        }
        if (memRes.ok) {
          const memData = (await memRes.json()) as {
            memory?: AiUserMemory | null;
          };
          const resolvedMem = memData.memory ?? localMem ?? null;
          writeScopedAiMemory(uid, resolvedMem);
          setAiMemory(resolvedMem);
        } else {
          setAiMemory(localMem);
        }
        if (aiRes.ok) {
          const aiData = (await aiRes.json()) as { chats?: AiChatThread[] };
          const remoteChats = Array.isArray(aiData.chats) ? aiData.chats : [];
          const mergedChats = mergeAiChatsByUpdated(localChats, remoteChats);
          writeScopedAiChats(uid, mergedChats);
          setAiChats(mergedChats);
          setActiveAiChatId(null);
        } else {
          setAiChats(localChats);
        }

        if (res.ok) {
          const data = (await res.json()) as {
            analyses?: SavedAnalysis[];
            updatedAt?: string;
          };
          const remote = Array.isArray(data.analyses)
            ? data.analyses.map((item) => normalizeAnalysisRecord(item))
            : [];
          const merged = mergeAnalysesByUpdated(scopedLocal, remote);
          writeScopedHistory(uid, merged);

          const savedActiveId = readScopedActiveId(uid);
          const resolvedActiveId =
            savedActiveId && merged.some((x) => x.id === savedActiveId)
              ? savedActiveId
              : merged[0]?.id ?? null;

          setHistory(merged);
          const sessionSnapshot = readSharedFormDraft();
          const hasMatchingSessionDraft = Boolean(
            sessionSnapshot &&
              (!sessionSnapshot.uid || sessionSnapshot.uid === uid),
          );
          if (hasMatchingSessionDraft) {
            if (!sessionSnapshot?.activeId) {
              setActiveId(resolvedActiveId);
            }
            if (sessionSnapshot && !sessionSnapshot.uid) {
              writeSharedFormDraft({ ...sessionSnapshot, uid });
            }
          } else {
            clearSharedFormDraft();
            hasInitialSessionDraftRef.current = false;
            setActiveId(resolvedActiveId);
            const resolvedItem = merged.find((x) => x.id === resolvedActiveId);
            if (resolvedItem) {
              loadAnalysisIntoDraft(resolvedItem, { calculated: true });
            } else {
              resetDraft(effectiveLang, effectiveCurrency);
            }
          }
          setLastSyncedAt(data.updatedAt ?? new Date().toISOString());
          setSyncStatus('synced');
        } else {
          setHistory(scopedLocal);
          setSyncStatus('error');
        }
      } catch {
        setScenarioSets(readScopedScenarioSets(uid));
        setMultiProductAnalyses(readScopedMultiProductAnalyses(uid));
        setSyncStatus('error');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Load isolated local-only workspace for Guest mode (no server or Firestore calls)
  const hydrateGuestUser = useCallback(
    (savedFirstName?: string) => {
      const cleanName = (savedFirstName ?? '').trim().slice(0, 64);
      writeGuestSession({ active: true, firstName: cleanName });
      const uid = GUEST_UID;
      const scopedLocal = readScopedHistory(uid);
      const localScenarioSets = readScopedScenarioSets(uid);
      const localMultiProduct = readScopedMultiProductAnalyses(uid);
      const localChats = readScopedAiChats(uid);
      const localMem = readScopedAiMemory(uid);
      const savedActiveId = readScopedActiveId(uid);
      const resolvedActiveId =
        savedActiveId && scopedLocal.some((x) => x.id === savedActiveId)
          ? savedActiveId
          : scopedLocal[0]?.id ?? null;

      setAuthSession({
        mode: 'guest',
        uid,
        email: '',
        firstName: cleanName,
        loginCount: 1,
        needsName: false,
        token: null,
      });
      setHistory(scopedLocal);
      setScenarioSets(localScenarioSets);
      setMultiProductAnalyses(localMultiProduct);
      setAiChats(localChats);
      setActiveAiChatId(null);
      setAiMemory(localMem);
      setSyncStatus('idle');
      setLastSyncedAt(null);

      const sessionSnapshot = readSharedFormDraft();
      const hasMatchingSessionDraft = Boolean(
        sessionSnapshot &&
          (!sessionSnapshot.uid || sessionSnapshot.uid === uid),
      );
      if (hasMatchingSessionDraft) {
        if (!sessionSnapshot?.activeId) {
          setActiveId(resolvedActiveId);
        }
        if (sessionSnapshot && !sessionSnapshot.uid) {
          writeSharedFormDraft({ ...sessionSnapshot, uid });
        }
      } else {
        clearSharedFormDraft();
        hasInitialSessionDraftRef.current = false;
        setActiveId(resolvedActiveId);
        const resolvedItem = scopedLocal.find((x) => x.id === resolvedActiveId);
        if (resolvedItem) {
          loadAnalysisIntoDraft(resolvedItem, { calculated: true });
        } else {
          resetDraft(language, currency);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Listen to Firebase Auth state & resolve any pending Google signInWithRedirect result
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        void hydrateGoogleUser(fbUser).finally(() => {
          if (active) setFirebaseReady(true);
        });
      } else if (active) {
        setFirebaseReady(true);
      }
    });

    const wasPending = isGoogleRedirectPending();
    const isOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    let redirectTimeoutId: number | null = null;

    if (isOffline && !wasPending) {
      setRedirectChecked(true);
    } else {
      // Prevent hanging on the loading gate if a strict WebView stalls Firebase's redirect iframe
      redirectTimeoutId = window.setTimeout(
        () => {
          if (active) setRedirectChecked(true);
        },
        wasPending ? 6000 : 2500,
      );

      consumeGoogleRedirectResult()
        .then(async (result) => {
          clearGoogleRedirectPending();
          if (!active || !result?.user) return;
          if (!result.user.emailVerified) {
            await signOut(auth);
            if (active) setRedirectAuthError('unverified');
            return;
          }
          await hydrateGoogleUser(result.user);
          if (active) {
            setRedirectAuthError(null);
            setActiveScreen('home');
          }
        })
        .catch((err) => {
          clearGoogleRedirectPending();
          if (!active) return;
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code ?? '')
              : '';
          if (
            code === 'auth/no-auth-event' ||
            code === 'auth/cancelled-popup-request' ||
            (code === 'auth/network-request-failed' && !wasPending)
          ) {
            return;
          }
          if (
            code === 'auth/operation-not-supported-in-this-environment' ||
            code === 'auth/unauthorized-domain' ||
            code === 'auth/web-storage-unsupported' ||
            code === 'auth/missing-initial-state' ||
            code === 'auth/popup-blocked'
          ) {
            setRedirectAuthError('unsupported');
          } else {
            setRedirectAuthError('failed');
          }
        })
        .finally(() => {
          if (redirectTimeoutId !== null) {
            window.clearTimeout(redirectTimeoutId);
          }
          if (active) setRedirectChecked(true);
        });
    }

    return () => {
      active = false;
      if (redirectTimeoutId !== null) {
        window.clearTimeout(redirectTimeoutId);
      }
      unsubscribe();
    };
  }, [hydrateGoogleUser]);

  // Restore persistent HttpOnly Email OTP cookie session on page reload
  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        async (
          data: {
            authenticated?: boolean;
            email?: string;
            firstName?: string;
            loginCount?: number;
            preferredLanguage?: Language;
            preferredCurrency?: CurrencyCode;
            preferredTheme?: ThemeMode;
            needsName?: boolean;
          } | null,
        ) => {
          if (!active) return;
          if (data?.authenticated && data.email && !auth.currentUser) {
            await hydrateOtpUser(
              data.email,
              data.firstName || '',
              data.loginCount ?? 1,
              Boolean(data.needsName),
              null,
              {
                preferredLanguage: data.preferredLanguage,
                preferredCurrency: data.preferredCurrency,
                preferredTheme: data.preferredTheme,
              },
            );
          }
        },
      )
      .catch(() => {
        // Not signed in via OTP cookie
      })
      .finally(() => {
        if (active) setOtpCookieReady(true);
      });

    return () => {
      active = false;
    };
  }, [hydrateOtpUser]);

  // Restore local Guest session if neither Firebase nor OTP restored an account
  useEffect(() => {
    if (!firebaseReady || !redirectChecked || !otpCookieReady || guestChecked) {
      return;
    }
    if (!authSession && !auth.currentUser) {
      const savedGuest = readGuestSession();
      if (savedGuest?.active) {
        hydrateGuestUser(savedGuest.firstName);
      }
    }
    setGuestChecked(true);
  }, [
    firebaseReady,
    redirectChecked,
    otpCookieReady,
    guestChecked,
    authSession,
    hydrateGuestUser,
  ]);

  // Persist history & activeId strictly scoped to the signed-in user
  useEffect(() => {
    if (!authSession || authSession.needsName) return;
    writeScopedHistory(authSession.uid, history);
  }, [history, authSession]);

  useEffect(() => {
    if (!authSession || authSession.needsName) return;
    writeScopedActiveId(authSession.uid, activeId);
  }, [activeId, authSession]);

  useEffect(() => {
    if (!authSession || authSession.needsName) return;
    writeScopedAiChats(authSession.uid, aiChats);
  }, [aiChats, authSession]);

  useEffect(() => {
    if (!authSession || authSession.needsName) return;
    writeScopedScenarioSets(authSession.uid, scenarioSets);
  }, [scenarioSets, authSession]);

  useEffect(() => {
    if (!authSession || authSession.needsName) return;
    writeScopedMultiProductAnalyses(authSession.uid, multiProductAnalyses);
  }, [multiProductAnalyses, authSession]);

  useEffect(() => {
    if (!authSession || authSession.needsName) return;
    writeScopedAiMemory(authSession.uid, aiMemory);
  }, [aiMemory, authSession]);

  useEffect(() => {
    if (!authSession || authSession.needsName) {
      setEnabledSkills({ ...DEFAULT_ENABLED_SKILLS });
      return;
    }
    setEnabledSkills(readScopedAiSkills(authSession.uid));
  }, [authSession]);

  const handleToggleAiSkill = useCallback(
    (skillId: AiSkillId) => {
      setEnabledSkills((prev) => {
        const next = { ...prev, [skillId]: !prev[skillId] };
        if (authSession && !authSession.needsName) {
          writeScopedAiSkills(authSession.uid, next);
        }
        return next;
      });
    },
    [authSession],
  );

  const pushOtpHistoryToServer = useCallback(
    async (items: SavedAnalysis[], session: AuthSessionState) => {
      if (session.mode !== 'otp' || session.needsName) return;
      setSyncStatus('syncing');
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (session.token) {
          headers.Authorization = `Bearer ${session.token}`;
        }
        const res = await fetch('/api/analyses', {
          method: 'PUT',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify({ analyses: items }),
        });
        if (!res.ok) {
          setSyncStatus('error');
          return;
        }
        const data = (await res.json()) as { updatedAt?: string };
        setLastSyncedAt(data.updatedAt ?? new Date().toISOString());
        setSyncStatus('synced');
      } catch {
        setSyncStatus('error');
      }
    },
    [],
  );

  // Debounced server sync for Email OTP sessions
  useEffect(() => {
    if (!authSession || authSession.mode !== 'otp' || authSession.needsName) {
      return;
    }
    if (otpSyncTimerRef.current) window.clearTimeout(otpSyncTimerRef.current);
    otpSyncTimerRef.current = window.setTimeout(() => {
      void pushOtpHistoryToServer(history, authSession);
    }, 800);
    return () => {
      if (otpSyncTimerRef.current) window.clearTimeout(otpSyncTimerRef.current);
    };
  }, [history, authSession, pushOtpHistoryToServer]);

  // Debounced Scenario sets sync for Email OTP sessions
  useEffect(() => {
    if (!authSession || authSession.mode !== 'otp' || authSession.needsName) {
      return;
    }
    if (otpScenarioSyncTimerRef.current) {
      window.clearTimeout(otpScenarioSyncTimerRef.current);
    }
    otpScenarioSyncTimerRef.current = window.setTimeout(() => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authSession.token) headers.Authorization = `Bearer ${authSession.token}`;
      void fetch('/api/scenario-sets', {
        method: 'PUT',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ scenarioSets }),
      }).catch(() => {});
    }, 600);
    return () => {
      if (otpScenarioSyncTimerRef.current) {
        window.clearTimeout(otpScenarioSyncTimerRef.current);
      }
    };
  }, [scenarioSets, authSession]);

  // Debounced Multi-Product basket analyses sync for Email OTP sessions
  useEffect(() => {
    if (!authSession || authSession.mode !== 'otp' || authSession.needsName) {
      return;
    }
    if (otpMultiProductSyncTimerRef.current) {
      window.clearTimeout(otpMultiProductSyncTimerRef.current);
    }
    otpMultiProductSyncTimerRef.current = window.setTimeout(() => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authSession.token) headers.Authorization = `Bearer ${authSession.token}`;
      void fetch('/api/multi-product-analyses', {
        method: 'PUT',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ multiProductAnalyses }),
      }).catch(() => {});
    }, 600);
    return () => {
      if (otpMultiProductSyncTimerRef.current) {
        window.clearTimeout(otpMultiProductSyncTimerRef.current);
      }
    };
  }, [multiProductAnalyses, authSession]);

  // Debounced AI chat sync for Email OTP sessions
  useEffect(() => {
    if (!authSession || authSession.mode !== 'otp' || authSession.needsName) {
      return;
    }
    if (otpAiSyncTimerRef.current) window.clearTimeout(otpAiSyncTimerRef.current);
    otpAiSyncTimerRef.current = window.setTimeout(() => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authSession.token) headers.Authorization = `Bearer ${authSession.token}`;
      void fetch('/api/ai/chats', {
        method: 'PUT',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ chats: aiChats }),
      }).catch(() => {});
    }, 800);
    return () => {
      if (otpAiSyncTimerRef.current) {
        window.clearTimeout(otpAiSyncTimerRef.current);
      }
    };
  }, [aiChats, authSession]);

  const persistSingleAnalysisToCloud = useCallback(
    async (item: SavedAnalysis) => {
      if (!authSession || !isFirebaseCloudMode(authSession.mode)) return;
      setSyncStatus('syncing');
      try {
        await saveAnalysisToFirestore(authSession.uid, item);
        setLastSyncedAt(new Date().toISOString());
        setSyncStatus('synced');
      } catch {
        setSyncStatus('error');
      }
    },
    [authSession],
  );

  const handleSaveScenarioSet = useCallback(
    (scenarioSet: SavedScenarioSet) => {
      setScenarioSets((prev) => {
        const exists = prev.some((s) => s.id === scenarioSet.id);
        const next = exists
          ? prev.map((s) => (s.id === scenarioSet.id ? scenarioSet : s))
          : [scenarioSet, ...prev];
        return next.sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        );
      });
      if (isFirebaseCloudMode(authSession?.mode) && authSession) {
        void saveScenarioSetToFirestore(authSession.uid, scenarioSet).catch(
          () => {},
        );
      }
    },
    [authSession],
  );

  const handleDeleteScenarioSet = useCallback(
    (scenarioSetId: string) => {
      setScenarioSets((prev) => prev.filter((s) => s.id !== scenarioSetId));
      if (isFirebaseCloudMode(authSession?.mode) && authSession) {
        void deleteScenarioSetFromFirestore(
          authSession.uid,
          scenarioSetId,
        ).catch(() => {});
      }
    },
    [authSession],
  );

  const handleSaveMultiProductAnalysis = useCallback(
    (item: SavedMultiProductAnalysis) => {
      setMultiProductAnalyses((prev) => {
        const exists = prev.some((m) => m.id === item.id);
        const next = exists
          ? prev.map((m) => (m.id === item.id ? item : m))
          : [item, ...prev];
        return next.sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        );
      });
      if (isFirebaseCloudMode(authSession?.mode) && authSession) {
        void saveMultiProductAnalysisToFirestore(authSession.uid, item).catch(
          () => {},
        );
      }
    },
    [authSession],
  );

  const handleDeleteMultiProductAnalysis = useCallback(
    (multiProductId: string) => {
      setMultiProductAnalyses((prev) =>
        prev.filter((m) => m.id !== multiProductId),
      );
      if (isFirebaseCloudMode(authSession?.mode) && authSession) {
        void deleteMultiProductAnalysisFromFirestore(
          authSession.uid,
          multiProductId,
        ).catch(() => {});
      }
    },
    [authSession],
  );

  const handleOtpVerified = (payload: OtpAuthCompletedPayload) => {
    void hydrateOtpUser(
      payload.email,
      payload.firstName,
      payload.loginCount,
      payload.needsName,
      payload.token,
      {
        preferredLanguage: payload.preferredLanguage,
        preferredCurrency: payload.preferredCurrency,
        preferredTheme: payload.preferredTheme,
      },
    );
  };

  const handleOtpNameSaved = (firstName: string) => {
    if (!authSession) return;
    const updated: AuthSessionState = {
      ...authSession,
      firstName,
      needsName: false,
    };
    setAuthSession(updated);
    void hydrateOtpUser(
      updated.email,
      firstName,
      updated.loginCount,
      false,
      updated.token,
    );
    setActiveScreen('home');
  };

  const handleGoogleAuthenticated = async (
    fbUser: User,
    preferredFirstName?: string,
  ) => {
    await hydrateGoogleUser(fbUser, preferredFirstName);
    setActiveScreen('home');
  };

  const handleContinueAsGuest = () => {
    setRedirectAuthError(null);
    const saved = readGuestSession();
    hydrateGuestUser(saved?.firstName ?? '');
    setGuestChecked(true);
    setActiveScreen('home');
  };

  const handleSignOut = async () => {
    const wasGuest = authSession?.mode === 'guest';
    deactivateGuestSession();
    try {
      sessionStorage.removeItem(SESSION_UID_MARKER);
    } catch {
      // ignore
    }
    clearSharedFormDraft();
    hasInitialSessionDraftRef.current = false;
    if (auth.currentUser) {
      await signOut(auth);
    }
    if (!wasGuest) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
      } catch {
        // ignore
      }
    }
    setAuthSession(null);
    setHistory([]);
    setScenarioSets([]);
    setMultiProductAnalyses([]);
    setIsMultiProductTabOpen(false);
    setPendingOpenScenarioSet(null);
    setMultiProductAssistantCtx(null);
    setActiveId(null);
    setAiChats([]);
    setActiveAiChatId(null);
    setAiMemory(null);
    resetDraft(language, currency);
    setBasketDraft(createInitialBasketFormDraft(currency));
    setSyncStatus('idle');
    setLastSyncedAt(null);
    setAnalysisStep('inputs');
    setActiveScreen('home');
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        { bpScreen: 'home', bpStep: 'inputs' },
        '',
        buildHashUrl('#/home'),
      );
    }
  };

  const persistUserPreferences = useCallback(
    async (prefs: {
      preferredLanguage?: Language;
      preferredCurrency?: CurrencyCode;
      preferredTheme?: ThemeMode;
    }) => {
      if (!authSession) return;
      if (isFirebaseCloudMode(authSession.mode)) {
        void updateFirestoreUserProfileFields(authSession.uid, prefs).catch(
          () => {},
        );
      } else if (authSession.mode === 'otp') {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (authSession.token) headers.Authorization = `Bearer ${authSession.token}`;
        void fetch('/api/auth/preferences', {
          method: 'POST',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify(prefs),
        }).catch(() => {});
      }
    },
    [authSession],
  );

  const handleChangeLanguage = (nextLang: Language) => {
    setLanguage(nextLang);
    void persistUserPreferences({ preferredLanguage: nextLang });
  };

  const handleChangeCurrency = (nextCurrency: CurrencyCode) => {
    setCurrency(nextCurrency);
    void persistUserPreferences({ preferredCurrency: nextCurrency });
  };

  const handleChangeTheme = (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    void persistUserPreferences({ preferredTheme: nextTheme });
  };

  const handleSaveUserName = async (nextName: string) => {
    if (!authSession) return;
    const clean = nextName.trim().slice(0, 64);
    if (!clean) return;
    if (isFirebaseCloudMode(authSession.mode)) {
      await updateFirestoreUserProfileFields(authSession.uid, {
        firstName: clean,
      });
    } else if (authSession.mode === 'guest') {
      writeGuestSession({ active: true, firstName: clean });
    } else if (authSession.mode === 'otp') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authSession.token) headers.Authorization = `Bearer ${authSession.token}`;
      await fetch('/api/auth/profile', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ firstName: clean }),
      });
    }
    setAuthSession((prev) => (prev ? { ...prev, firstName: clean } : prev));
  };

  const handleSyncNow = useCallback(async () => {
    if (!authSession || authSession.mode === 'guest') return;
    if (authSession.mode === 'otp') {
      await pushOtpHistoryToServer(history, authSession);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authSession.token) headers.Authorization = `Bearer ${authSession.token}`;
      void fetch('/api/scenario-sets', {
        method: 'PUT',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ scenarioSets }),
      }).catch(() => {});
      void fetch('/api/multi-product-analyses', {
        method: 'PUT',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ multiProductAnalyses }),
      }).catch(() => {});
      return;
    }
    setSyncStatus('syncing');
    try {
      for (const item of history) {
        await saveAnalysisToFirestore(authSession.uid, item);
      }
      for (const setItem of scenarioSets) {
        await saveScenarioSetToFirestore(authSession.uid, setItem);
      }
      for (const mpItem of multiProductAnalyses) {
        await saveMultiProductAnalysisToFirestore(authSession.uid, mpItem);
      }
      const [refreshed, refreshedSets, refreshedMp] = await Promise.all([
        fetchUserAnalysesFromFirestore(authSession.uid),
        fetchUserScenarioSetsFromFirestore(authSession.uid),
        fetchUserMultiProductAnalysesFromFirestore(authSession.uid),
      ]);
      setHistory(mergeAnalysesByUpdated(history, refreshed));
      setScenarioSets(mergeScenarioSetsByUpdated(scenarioSets, refreshedSets));
      setMultiProductAnalyses(
        mergeMultiProductByUpdated(multiProductAnalyses, refreshedMp),
      );
      setLastSyncedAt(new Date().toISOString());
      setSyncStatus('synced');
    } catch {
      setSyncStatus('error');
    }
  }, [
    authSession,
    history,
    scenarioSets,
    multiProductAnalyses,
    pushOtpHistoryToServer,
  ]);

  useEffect(() => {
    if (!isFirebaseCloudMode(authSession?.mode) || syncStatus !== 'error') return;
    const handleOnline = () => {
      void handleSyncNow();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authSession, syncStatus, handleSyncNow]);

  const activeAnalysis = useMemo(() => {
    return history.find((item) => item.id === activeId) ?? draft;
  }, [history, activeId, draft]);

  const evaluatedDraft = useMemo(() => evaluateAnalysis(draft), [draft]);
  const evaluatedCalculatedDraft = useMemo(
    () => (calculatedDraft ? evaluateAnalysis(calculatedDraft) : null),
    [calculatedDraft],
  );
  const hasCalculatedDraft = calculatedDraft !== null;
  const isChartStale = useMemo(
    () =>
      calculatedDraft !== null &&
      hasAnalysisInputsChanged(draft, calculatedDraft),
    [draft, calculatedDraft],
  );
  const evaluatedActive = useMemo(
    () => evaluateAnalysis(activeAnalysis),
    [activeAnalysis],
  );

  const aiActiveAnalysis = useMemo(() => {
    if (
      activeScreen === 'new_analysis' ||
      activeScreen === 'results' ||
      activeScreen === 'table'
    ) {
      if (
        calculatedDraft &&
        (calculatedDraft.analysisTab || 'required_units') ===
          (draft.analysisTab || 'required_units')
      ) {
        return calculatedDraft;
      }
      return createEmptyDraft(
        language,
        draft.currency || currency,
        draft.analysisTab || 'required_units',
      );
    }
    return activeAnalysis;
  }, [
    activeScreen,
    calculatedDraft,
    draft,
    activeAnalysis,
    language,
    currency,
  ]);
  const aiActiveEvaluated = useMemo(
    () => evaluateAnalysis(aiActiveAnalysis),
    [aiActiveAnalysis],
  );

  const isEditingExisting = useMemo(
    () => history.some((item) => item.id === draft.id),
    [history, draft.id],
  );

  const handleToggleMultiProductTab = useCallback((open: boolean) => {
    setIsMultiProductTabOpen(open);
  }, []);

  const openScreen1Inputs = useCallback(() => {
    screen1ScrollTopRef.current = 0;
    setAnalysisStep('inputs');
    setActiveScreen('new_analysis');
    pushAppRoute('new_analysis', 'inputs');
    window.requestAnimationFrame(() => setAppScrollTop(0));
  }, [pushAppRoute]);

  const openScreen2Results = useCallback(
    (options: { fromInputs: boolean; tab?: SingleStep2Tab }) => {
      if (options.fromInputs) {
        screen1ScrollTopRef.current = getAppScrollTop();
      } else {
        screen1ScrollTopRef.current = 0;
      }

      if (typeof window !== 'undefined') {
        const cur = window.history.state as {
          bpScreen?: ActiveScreen;
          bpStep?: AnalysisStep;
        } | null;
        if (
          !(cur?.bpScreen === 'new_analysis' && cur?.bpStep === 'inputs') &&
          !(cur?.bpScreen === 'new_analysis' && cur?.bpStep === 'results')
        ) {
          window.history.pushState(
            { bpScreen: 'new_analysis', bpStep: 'inputs' },
            '',
            buildHashUrl('#/analysis'),
          );
        }
        pushAppRoute('new_analysis', 'results', { hasInputsBehind: true });
      }

      if (options.tab) {
        setStep2Tab(options.tab);
      }
      setStep2ScrollTrigger((n) => n + 1);
      setAnalysisStep('results');
      setActiveScreen('new_analysis');
      window.requestAnimationFrame(() => setAppScrollTop(0));
    },
    [pushAppRoute],
  );

  const handleReturnToInputs = useCallback(() => {
    restoreScrollOnInputsRef.current = true;
    if (typeof window !== 'undefined') {
      const cur = window.history.state as {
        bpScreen?: ActiveScreen;
        bpStep?: AnalysisStep;
        hasInputsBehind?: boolean;
      } | null;
      if (cur?.hasInputsBehind) {
        window.history.back();
        return;
      }
      window.history.replaceState(
        { bpScreen: 'new_analysis', bpStep: 'inputs' },
        '',
        buildHashUrl('#/analysis'),
      );
    }
    setActiveScreen('new_analysis');
    setAnalysisStep('inputs');
  }, []);

  const handleOpenNewAnalysis = () => {
    setIsMultiProductTabOpen(false);
    setPendingOpenScenarioSet(null);
    setMultiProductAssistantCtx(null);
    setStep2Tab('analysis');
    resetDraft(language, currency);
    setBasketDraft(createInitialBasketFormDraft(currency));
    openScreen1Inputs();
  };

  // Optional sample loader (preserves active tab and identity)
  const handleLoadSampleInDraft = () => {
    const sample = getBreakEvenSampleDraft(
      language,
      currency,
      draft.analysisTab || 'required_units',
    );
    setDraft((prev) => ({
      ...sample,
      id: prev.id,
      analysisTab: prev.analysisTab || 'required_units',
      createdAt: prev.createdAt,
      updatedAt: new Date().toISOString(),
    }));
    setCalculatedDraft(null);
  };

  const handleLoadSampleToHistory = () => {
    const sample = getBreakEvenSampleDraft(language, currency, 'required_units');
    setHistory((prev) => [sample, ...prev]);
    setActiveId(sample.id);
    loadAnalysisIntoDraft(sample, { calculated: true });
    void persistSingleAnalysisToCloud(sample);
  };

  const handleClearDraft = () => {
    setDraft((curr) =>
      createEmptyDraft(
        language,
        curr.currency || currency,
        curr.analysisTab || 'required_units',
      ),
    );
    setCalculatedDraft(null);
  };

  const handleClearCalculatedActive = () => {
    setCalculatedDraft(null);
  };

  const handleUpdateDraft = (
    updater: (prev: SavedAnalysis) => SavedAnalysis,
  ) => {
    const now = new Date().toISOString();
    const next: SavedAnalysis = {
      ...updater(draft),
      modelType: 'breakeven',
      updatedAt: now,
    };
    setDraft(next);
    const existed = history.some((item) => item.id === next.id);
    if (existed) {
      const dateLabel =
        next.periodDate.trim().length >= 10
          ? next.periodDate.trim().slice(0, 10)
          : now.slice(0, 10);
      const historyItem: SavedAnalysis = {
        ...next,
        title:
          next.title.trim() ||
          `${COPY[language].common.untitledAnalysis} ${dateLabel}`.trim(),
      };
      setHistory((curr) =>
        curr.map((item) => (item.id === historyItem.id ? historyItem : item)),
      );
      if (isFirebaseCloudMode(authSession?.mode)) {
        if (firestoreEditTimerRef.current) {
          window.clearTimeout(firestoreEditTimerRef.current);
        }
        firestoreEditTimerRef.current = window.setTimeout(() => {
          void persistSingleAnalysisToCloud(historyItem);
        }, 700);
      }
    }
  };

  const handleUpdateDraftAndCalculated = (
    updater: (prev: SavedAnalysis) => SavedAnalysis,
  ) => {
    const now = new Date().toISOString();
    const next: SavedAnalysis = {
      ...updater(draft),
      modelType: 'breakeven',
      updatedAt: now,
    };
    setDraft(next);
    setCalculatedDraft((prevCalc) => {
      if (!prevCalc) return prevCalc;
      return {
        ...updater(prevCalc),
        modelType: 'breakeven',
        updatedAt: now,
      };
    });
    const existed = history.some((item) => item.id === next.id);
    if (existed) {
      const dateLabel =
        next.periodDate.trim().length >= 10
          ? next.periodDate.trim().slice(0, 10)
          : now.slice(0, 10);
      const historyItem: SavedAnalysis = {
        ...next,
        title:
          next.title.trim() ||
          `${COPY[language].common.untitledAnalysis} ${dateLabel}`.trim(),
      };
      setHistory((curr) =>
        curr.map((item) => (item.id === historyItem.id ? historyItem : item)),
      );
      if (isFirebaseCloudMode(authSession?.mode)) {
        if (firestoreEditTimerRef.current) {
          window.clearTimeout(firestoreEditTimerRef.current);
        }
        firestoreEditTimerRef.current = window.setTimeout(() => {
          void persistSingleAnalysisToCloud(historyItem);
        }, 700);
      }
    }
  };

  const handleCalculate = () => {
    const now = new Date().toISOString();
    const dateLabel =
      draft.periodDate.trim().length >= 10
        ? draft.periodDate.trim().slice(0, 10)
        : now.slice(0, 10);
    const untitledWithDate =
      `${COPY[language].common.untitledAnalysis} ${dateLabel}`.trim();

    const userDraft: SavedAnalysis = {
      ...draft,
      modelType: 'breakeven',
      updatedAt: now,
    };

    const savedRecord: SavedAnalysis = {
      ...userDraft,
      title: userDraft.title.trim() || untitledWithDate,
    };

    setDraft(userDraft);
    setCalculatedDraft(savedRecord);
    setHistory((prev) => [
      savedRecord,
      ...prev.filter((item) => item.id !== savedRecord.id),
    ]);
    setActiveId(savedRecord.id);
    openScreen2Results({ fromInputs: true, tab: 'analysis' });
    void persistSingleAnalysisToCloud(savedRecord);
  };

  const handleDuplicateAnalysis = (source: SavedAnalysis) => {
    const now = new Date().toISOString();
    const copySuffix = COPY[language].analyses.copySuffix;
    const normalizedSource = normalizeAnalysisRecord(source);
    const cloned: SavedAnalysis = {
      ...normalizedSource,
      modelType: 'breakeven',
      id: `bp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: normalizedSource.title
        ? `${normalizedSource.title} (${copySuffix})`
        : copySuffix,
      periodName: normalizedSource.periodName
        ? `${normalizedSource.periodName} (${copySuffix})`
        : '',
      fixedCostItems: normalizedSource.fixedCostItems.map((x, idx) => ({
        ...x,
        id: `fc-${Date.now()}-${idx}`,
      })),
      variableCostItems: normalizedSource.variableCostItems.map((x, idx) => ({
        ...x,
        id: `vc-${Date.now()}-${idx}`,
      })),
      createdAt: now,
      updatedAt: now,
    };
    setIsMultiProductTabOpen(false);
    loadAnalysisIntoDraft(cloned, { calculated: false });
    openScreen1Inputs();
  };

  const handleDuplicateFromId = (sourceId: string) => {
    const found = history.find((item) => item.id === sourceId);
    if (found) handleDuplicateAnalysis(found);
  };

  const handleOpenResults = (item: SavedAnalysis) => {
    setIsMultiProductTabOpen(false);
    setPendingOpenScenarioSet(null);
    loadAnalysisIntoDraft(item, { calculated: true });
    setActiveId(item.id);
    openScreen2Results({ fromInputs: false, tab: 'chart' });
  };

  const handleOpenTable = (item: SavedAnalysis) => {
    setIsMultiProductTabOpen(false);
    setPendingOpenScenarioSet(null);
    loadAnalysisIntoDraft(item, { calculated: true });
    setActiveId(item.id);
    openScreen2Results({ fromInputs: false, tab: 'table' });
  };

  const handleEditItem = (item: SavedAnalysis) => {
    setIsMultiProductTabOpen(false);
    setPendingOpenScenarioSet(null);
    loadAnalysisIntoDraft(item, { calculated: true });
    setActiveId(item.id);
    openScreen2Results({ fromInputs: false, tab: 'analysis' });
  };

  const handleRenameSingleItem = (item: SavedAnalysis, nextName: string) => {
    const updated: SavedAnalysis = {
      ...item,
      title: nextName,
      updatedAt: new Date().toISOString(),
    };
    setHistory((prev) =>
      prev.map((x) => (x.id === updated.id ? updated : x)),
    );
    if (draft.id === updated.id) {
      setDraft(updated);
    }
    if (calculatedDraft?.id === updated.id) {
      setCalculatedDraft(updated);
    }
    void persistSingleAnalysisToCloud(updated);
  };

  const handleOpenMultiProductFromHistory = (item: SavedMultiProductAnalysis) => {
    setPendingOpenScenarioSet(null);
    setBasketDraft(buildBasketDraftFromSaved(item));
    setIsMultiProductTabOpen(true);
    openScreen2Results({ fromInputs: false });
  };

  const handleCreateMultiProductFromHistory = () => {
    setPendingOpenScenarioSet(null);
    setBasketDraft(createInitialBasketFormDraft(currency));
    setIsMultiProductTabOpen(true);
    openScreen1Inputs();
  };

  const handleRenameMultiProductFromHistory = (
    item: SavedMultiProductAnalysis,
    nextName: string,
  ) => {
    handleSaveMultiProductAnalysis({
      ...item,
      name: nextName,
      updatedAt: new Date().toISOString(),
    });
    if (basketDraft.basketId === item.id) {
      setBasketDraft((prev) => ({ ...prev, basketName: nextName }));
    }
  };

  const handleDuplicateMultiProductFromHistory = (
    item: SavedMultiProductAnalysis,
  ) => {
    const now = new Date().toISOString();
    const copySuffix = COPY[language].analyses.copySuffix;
    const clonedProducts = cloneMultiProductRows(item.products);
    const reEval = evaluateMultiProductBasket(item.fixedCosts, clonedProducts);
    handleSaveMultiProductAnalysis({
      id: `mp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${item.name || COPY[language].multiProduct.defaultBasketName} (${copySuffix})`.slice(
        0,
        140,
      ),
      date: item.date,
      currency: item.currency,
      fixedCosts: item.fixedCosts,
      products: clonedProducts,
      results: reEval.status === 'valid' ? reEval.results : null,
      createdAt: now,
      updatedAt: now,
    });
  };

  const handleOpenScenarioSetFromHistory = (item: SavedScenarioSet) => {
    setIsMultiProductTabOpen(false);
    setPendingOpenScenarioSet(item);
    setAnalysisStep('inputs');
    setActiveScreen('scenarios');
    pushAppRoute('scenarios', 'inputs');
  };

  const handleCreateScenarioSetFromHistory = () => {
    setIsMultiProductTabOpen(false);
    setPendingOpenScenarioSet(null);
    setAnalysisStep('inputs');
    setActiveScreen('scenarios');
    pushAppRoute('scenarios', 'inputs');
  };

  const handleRenameScenarioSetFromHistory = (
    item: SavedScenarioSet,
    nextName: string,
  ) => {
    handleSaveScenarioSet({
      ...item,
      title: nextName,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDuplicateScenarioSetFromHistory = (item: SavedScenarioSet) => {
    const now = new Date().toISOString();
    const copySuffix = COPY[language].analyses.copySuffix;
    handleSaveScenarioSet({
      id: `scn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${item.title || COPY[language].scenarios.defaultSetTitle} (${copySuffix})`.slice(
        0,
        140,
      ),
      currency: item.currency,
      planA: clonePlan(item.planA),
      planB: clonePlan(item.planB),
      createdAt: now,
      updatedAt: now,
    });
  };

  const handleDeleteItem = (id: string) => {
    const nextHistory = history.filter((x) => x.id !== id);
    setHistory(nextHistory);
    if (activeId === id) {
      const nextActive = nextHistory[0] ?? null;
      setActiveId(nextActive?.id ?? null);
      if (nextActive) {
        loadAnalysisIntoDraft(nextActive, { calculated: true });
      } else {
        resetDraft(language, currency);
      }
    } else if (draft.id === id) {
      resetDraft(language, currency);
    }
    if (isFirebaseCloudMode(authSession?.mode) && authSession) {
      void deleteAnalysisFromFirestore(authSession.uid, id);
    }
  };

  const handleClearLocalHistory = () => {
    const toDelete = [...history];
    setHistory([]);
    setActiveId(null);
    resetDraft(language, currency);
    if (isFirebaseCloudMode(authSession?.mode) && authSession) {
      for (const item of toDelete) {
        void deleteAnalysisFromFirestore(authSession.uid, item.id);
      }
    }
  };

  const handleImportSingle = (imported: SavedAnalysis) => {
    setIsMultiProductTabOpen(false);
    loadAnalysisIntoDraft(imported, { calculated: false });
    openScreen1Inputs();
  };

  const handleImportBasket = (payload: ImportedBasketFormPayload) => {
    setBasketDraft(buildBasketDraftFromImport(payload));
    setIsMultiProductTabOpen(true);
    openScreen1Inputs();
  };

  const handleImportBatch = (items: SavedAnalysis[]) => {
    if (items.length === 0) return;
    const normalizedItems = items.map((item) => normalizeAnalysisRecord(item));
    setHistory((prev) => [...normalizedItems, ...prev]);
    setActiveId(normalizedItems[0].id);
    loadAnalysisIntoDraft(normalizedItems[0], { calculated: true });
    setSearchQuery('');
    setHistoryResetKey((n) => n + 1);
    setAnalysisStep('inputs');
    setActiveScreen('analyses');
    pushAppRoute('analyses', 'inputs');
    for (const item of normalizedItems) {
      void persistSingleAnalysisToCloud(item);
    }
  };

  const handleRestoreJsonBackup = (backup: BreakPointJsonBackup) => {
    const restoredAnalyses = backup.analyses.map((a) =>
      normalizeAnalysisRecord(a),
    );
    const restoredBaskets = backup.baskets
      .map((b) => normalizeMultiProductRecord(b))
      .filter((b): b is SavedMultiProductAnalysis => b !== null);
    const restoredScenarios = backup.scenarioSets
      .map((s) => normalizeScenarioSetRecord(s))
      .filter((s): s is SavedScenarioSet => s !== null);

    if (restoredAnalyses.length > 0) {
      setHistory((prev) => mergeAnalysesByUpdated(prev, restoredAnalyses));
      for (const item of restoredAnalyses) {
        void persistSingleAnalysisToCloud(item);
      }
    }
    if (restoredBaskets.length > 0) {
      setMultiProductAnalyses((prev) =>
        mergeMultiProductByUpdated(prev, restoredBaskets),
      );
      if (isFirebaseCloudMode(authSession?.mode) && authSession) {
        for (const basket of restoredBaskets) {
          void saveMultiProductAnalysisToFirestore(authSession.uid, basket).catch(
            () => {},
          );
        }
      }
    }
    if (restoredScenarios.length > 0) {
      setScenarioSets((prev) =>
        mergeScenarioSetsByUpdated(prev, restoredScenarios),
      );
      if (isFirebaseCloudMode(authSession?.mode) && authSession) {
        for (const scn of restoredScenarios) {
          void saveScenarioSetToFirestore(authSession.uid, scn).catch(() => {});
        }
      }
    }

    if (backup.kind === 'single' && restoredAnalyses.length === 1) {
      const target = restoredAnalyses[0];
      setIsMultiProductTabOpen(false);
      setPendingOpenScenarioSet(null);
      setActiveId(target.id);
      loadAnalysisIntoDraft(target, { calculated: true });
      openScreen2Results({ fromInputs: false, tab: 'analysis' });
      return;
    }

    if (backup.kind === 'basket' && restoredBaskets.length === 1) {
      setPendingOpenScenarioSet(null);
      setBasketDraft(buildBasketDraftFromSaved(restoredBaskets[0]));
      setIsMultiProductTabOpen(true);
      openScreen2Results({ fromInputs: false });
      return;
    }

    if (backup.kind === 'scenarios' && restoredScenarios.length === 1) {
      setIsMultiProductTabOpen(false);
      setPendingOpenScenarioSet(restoredScenarios[0]);
      setAnalysisStep('inputs');
      setActiveScreen('scenarios');
      pushAppRoute('scenarios', 'inputs');
      return;
    }

    setSearchQuery('');
    setHistoryResetKey((n) => n + 1);
    setAnalysisStep('inputs');
    setActiveScreen('analyses');
    pushAppRoute('analyses', 'inputs');
  };

  const handleExportAllJson = () => {
    const payload = buildFullJsonBackup({
      analyses: history,
      baskets: multiProductAnalyses,
      scenarioSets,
      currency,
    });
    downloadJsonBackupFile('breakpoint-backup-all', payload);
  };

  const handleSaveAiThread = (thread: AiChatThread) => {
    setAiChats((prev) => {
      const exists = prev.some((c) => c.id === thread.id);
      const next = exists
        ? prev.map((c) => (c.id === thread.id ? thread : c))
        : [thread, ...prev];
      return next
        .sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        )
        .slice(0, 30);
    });
    if (isFirebaseCloudMode(authSession?.mode) && authSession) {
      void saveAiChatToFirestore(authSession.uid, thread).catch(() => {});
    }
  };

  const handleDeleteAiThread = (threadId: string) => {
    setAiChats((prev) => prev.filter((c) => c.id !== threadId));
    if (activeAiChatId === threadId) setActiveAiChatId(null);
    if (isFirebaseCloudMode(authSession?.mode) && authSession) {
      void deleteAiChatFromFirestore(authSession.uid, threadId).catch(() => {});
    }
  };

  const handleSaveAiMemory = useCallback(
    (patch: Partial<AiUserMemory>) => {
      if (!authSession || authSession.needsName) return;
      const now = new Date().toISOString();
      setAiMemory((prev) => {
        const next: AiUserMemory = {
          ...(prev ?? {}),
          ...patch,
          updatedAt: now,
        };
        if (isFirebaseCloudMode(authSession.mode)) {
          void saveAiMemoryToFirestore(authSession.uid, next).catch(() => {});
        } else if (authSession.mode === 'otp') {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          };
          if (authSession.token) {
            headers.Authorization = `Bearer ${authSession.token}`;
          }
          void fetch('/api/ai/memory', {
            method: 'PUT',
            headers,
            credentials: 'same-origin',
            body: JSON.stringify({ memory: next }),
          }).catch(() => {});
        }
        return next;
      });
    },
    [authSession],
  );

  const handleClearAiMemory = useCallback(() => {
    setAiMemory(null);
    setAiChats((prev) => {
      const updated = prev.map((th) => ({
        ...th,
        summary: '',
        summaryMessageCount: 0,
      }));
      if (isFirebaseCloudMode(authSession?.mode) && authSession) {
        for (const th of updated) {
          if (prev.find((p) => p.id === th.id)?.summary) {
            void saveAiChatToFirestore(authSession.uid, th).catch(() => {});
          }
        }
      }
      return updated;
    });
    if (!authSession || authSession.needsName) return;
    writeScopedAiMemory(authSession.uid, null);
    if (isFirebaseCloudMode(authSession.mode)) {
      void clearAiMemoryFromFirestore(authSession.uid).catch(() => {});
    } else if (authSession.mode === 'otp') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (authSession.token) {
        headers.Authorization = `Bearer ${authSession.token}`;
      }
      void fetch('/api/ai/memory', {
        method: 'PUT',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ memory: null }),
      }).catch(() => {});
    }
  }, [authSession]);

  const handleApplyAiProposal = (proposal: AiProposedScenarioValues) => {
    const targetIsDraft =
      activeScreen === 'new_analysis' ||
      activeScreen === 'results' ||
      activeScreen === 'table' ||
      !activeId;
    const base = targetIsDraft ? draft : activeAnalysis;
    const baseEval = evaluateAnalysis(base);

    const nextFixedVal =
      proposal.fixedCosts !== undefined && proposal.fixedCosts !== null
        ? proposal.fixedCosts
        : base.fixedCosts;
    const nextVarVal =
      proposal.variableCostPerUnit !== undefined &&
      proposal.variableCostPerUnit !== null
        ? proposal.variableCostPerUnit
        : base.variableCostPerUnit;

    const fixedChanged =
      proposal.fixedCosts !== undefined &&
      proposal.fixedCosts !== null &&
      proposal.fixedCosts !== baseEval.effectiveFixedCosts;
    const varChanged =
      proposal.variableCostPerUnit !== undefined &&
      proposal.variableCostPerUnit !== null &&
      proposal.variableCostPerUnit !== baseEval.effectiveVariableCost;

    const nextUnits =
      proposal.expectedUnitsToSell ??
      proposal.expectedMonthlyUnits ??
      base.expectedUnitsToSell ??
      base.expectedMonthlyUnits;

    const updated: SavedAnalysis = {
      ...base,
      modelType: 'breakeven',
      fixedCosts: nextFixedVal,
      variableCostPerUnit: nextVarVal,
      fixedCostItems: fixedChanged ? [] : base.fixedCostItems,
      variableCostItems: varChanged ? [] : base.variableCostItems,
      useItemizedFixed: fixedChanged ? false : base.fixedCostItems.length > 0,
      useItemizedVariable: varChanged ? false : base.variableCostItems.length > 0,
      useItemizedHarvard: false,
      sellingPricePerUnit:
        proposal.sellingPricePerUnit !== undefined &&
        proposal.sellingPricePerUnit !== null
          ? proposal.sellingPricePerUnit
          : base.sellingPricePerUnit,
      expectedUnitsToSell: nextUnits,
      expectedMonthlyUnits: nextUnits,
      targetProfit:
        proposal.targetProfit !== undefined && proposal.targetProfit !== null
          ? proposal.targetProfit
          : base.targetProfit,
      updatedAt: new Date().toISOString(),
    };

    loadAnalysisIntoDraft(updated, { calculated: true });
    setHistory((prev) =>
      prev.some((item) => item.id === updated.id)
        ? prev.map((item) => (item.id === updated.id ? updated : item))
        : prev,
    );
    if (history.some((item) => item.id === updated.id)) {
      void persistSingleAnalysisToCloud(updated);
    }
  };

  const handleOpenNewAnalysisFromAi = (proposal: AiProposedScenarioValues) => {
    const now = new Date().toISOString();
    const unitsVal =
      proposal.expectedUnitsToSell ?? proposal.expectedMonthlyUnits ?? null;
    const initialTab =
      unitsVal !== null && unitsVal > 0 ? 'sales_evaluation' : 'required_units';
    const base = createEmptyDraft(language, currency, initialTab);

    const created: SavedAnalysis = {
      ...base,
      id: `bp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      modelType: 'breakeven',
      analysisTab: initialTab,
      title: proposal.label || COPY[language].ai.modeExternal,
      fixedCosts: proposal.fixedCosts ?? null,
      variableCostPerUnit: proposal.variableCostPerUnit ?? null,
      useItemizedFixed: false,
      useItemizedVariable: false,
      fixedCostItems: [],
      variableCostItems: [],
      sellingPricePerUnit: proposal.sellingPricePerUnit ?? null,
      expectedUnitsToSell: unitsVal,
      expectedMonthlyUnits: unitsVal,
      targetProfit: proposal.targetProfit ?? null,
      createdAt: now,
      updatedAt: now,
    };

    setHistory((prev) => [created, ...prev]);
    setActiveId(created.id);
    loadAnalysisIntoDraft(created, { calculated: true });
    setIsMultiProductTabOpen(false);
    openScreen2Results({ fromInputs: false, tab: 'analysis' });
    void persistSingleAnalysisToCloud(created);
  };

  // One-way optional export of Plan B into saved analyses (works ONLY when user taps button)
  const handleExportPlanBAsNewAnalysis = (
    planB: ScenarioPlanInputs,
    planCurrency: CurrencyCode,
  ) => {
    const now = new Date().toISOString();
    const unitsVal = planB.unitsSold;
    const initialTab =
      unitsVal !== null && unitsVal > 0 ? 'sales_evaluation' : 'required_units';
    const baseCurrency = planCurrency || currency;
    const base = createEmptyDraft(language, baseCurrency, initialTab);
    const newTitle =
      (planB.name ?? '').trim() || COPY[language].scenarios.planBLabel;

    const created: SavedAnalysis = {
      ...base,
      id: `bp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      modelType: 'breakeven',
      analysisTab: initialTab,
      currency: baseCurrency,
      title: newTitle,
      periodName: newTitle,
      fixedCosts: planB.fixedCosts,
      sellingPricePerUnit: planB.sellingPricePerUnit,
      variableCostPerUnit: planB.variableCostPerUnit,
      expectedUnitsToSell: unitsVal,
      expectedMonthlyUnits: unitsVal,
      targetProfit: null,
      useItemizedFixed: false,
      useItemizedVariable: false,
      useItemizedHarvard: false,
      fixedCostItems: [],
      variableCostItems: [],
      savedComparison: null,
      createdAt: now,
      updatedAt: now,
    };

    setHistory((prev) => [created, ...prev]);
    void persistSingleAnalysisToCloud(created);
  };

  const handleShareAnalysis = async (target: SavedAnalysis) => {
    const url = buildViewOnlyShareUrl(target);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard API may be restricted in non-HTTPS contexts
    }
    setShareCopied(true);
    window.setTimeout(() => setShareCopied(false), 2400);
  };

  const handleQuickSearchNavigate = () => {
    setPendingOpenScenarioSet(null);
    setMultiProductAssistantCtx(null);
    setHistoryResetKey((n) => n + 1);
    setAnalysisStep('inputs');
    setActiveScreen('analyses');
    pushAppRoute('analyses', 'inputs');
    window.requestAnimationFrame(() => setAppScrollTop(0));
  };

  const handleNavigate = (screen: ActiveScreen) => {
    if (screen === 'new_analysis') {
      handleOpenNewAnalysis();
      return;
    }
    if (screen === 'results' || screen === 'table') {
      setIsMultiProductTabOpen(false);
      setPendingOpenScenarioSet(null);
      setMultiProductAssistantCtx(null);
      const isInsideWorkspace = activeScreen === 'new_analysis';
      const targetTab: SingleStep2Tab = screen === 'table' ? 'table' : 'chart';
      let canShowResults =
        Boolean(calculatedDraft) &&
        Boolean(evaluatedCalculatedDraft?.hasCoreInputs) &&
        (calculatedDraft?.analysisTab || 'required_units') ===
          (draft.analysisTab || 'required_units');

      if (!isInsideWorkspace && activeId && history.some((item) => item.id === activeId)) {
        const evalActive = evaluateAnalysis(activeAnalysis);
        if (evalActive.hasCoreInputs) {
          loadAnalysisIntoDraft(activeAnalysis, { calculated: true });
          canShowResults = true;
        }
      }

      if (!canShowResults) {
        openScreen1Inputs();
        return;
      }

      openScreen2Results({
        fromInputs: isInsideWorkspace && analysisStep === 'inputs',
        tab: targetTab,
      });
      return;
    }
    if (screen === 'analyses') {
      setSearchQuery('');
      setHistoryResetKey((n) => n + 1);
    }
    setPendingOpenScenarioSet(null);
    setMultiProductAssistantCtx(null);
    setAnalysisStep('inputs');
    setActiveScreen(screen);
    pushAppRoute(screen, 'inputs');
    window.requestAnimationFrame(() => setAppScrollTop(0));
  };

  // Dedicated Read-Only Shared Report View (?share=...)
  if (sharedPayload) {
    const sharedEval = evaluateAnalysis(sharedPayload.analysis);
    return (
      <ViewOnlyShareView
        language={language}
        currency={currency}
        analysis={sharedPayload.analysis}
        evaluated={sharedEval}
        onSaveCopyToWorkspace={() => {
          const now = new Date().toISOString();
          const cloned: SavedAnalysis = normalizeAnalysisRecord({
            ...sharedPayload.analysis,
            id: `bp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            createdAt: now,
            updatedAt: now,
          });
          if (authSession && !authSession.needsName) {
            setHistory((prev) => [cloned, ...prev]);
            setActiveId(cloned.id);
            loadAnalysisIntoDraft(cloned, { calculated: true });
            void persistSingleAnalysisToCloud(cloned);
            setIsMultiProductTabOpen(false);
            openScreen2Results({ fromInputs: false, tab: 'analysis' });
          }
          clearShareFromLocation();
          setSharedPayload(null);
        }}
        onExitViewOnly={() => {
          clearShareFromLocation();
          setSharedPayload(null);
          setActiveScreen('home');
        }}
      />
    );
  }

  const authReady =
    firebaseReady && redirectChecked && otpCookieReady && guestChecked;
  const redirectErrorText =
    redirectAuthError === 'unverified'
      ? COPY[language].auth.errGoogleEmailUnverified
      : redirectAuthError === 'unsupported'
        ? COPY[language].auth.errGoogleUnsupported
        : redirectAuthError === 'failed'
          ? COPY[language].auth.errGoogleFailed
          : null;
  const userName =
    authSession?.mode === 'guest'
      ? authSession.firstName.trim() || COPY[language].auth.guestDefaultName
      : authSession?.firstName || '';
  const isFirstLogin = (authSession?.loginCount ?? 1) <= 1;
  const userInitial = authSession
    ? (userName.trim() || authSession.email || 'U').charAt(0).toUpperCase()
    : null;

  // Gate app behind Splash -> Auth (Sign in / OTP / First-name prompt)
  if (!authReady && !showSplash) {
    return (
      <div className="relative isolate flex min-h-dvh w-full max-w-full overflow-x-clip flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] px-[var(--bp-page-px)] text-[var(--text-primary)]">
        <AmbientBackdrop />
        <div className="relative z-10 flex flex-col items-center gap-3">
          <BreakPointLogo size={48} />
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{COPY[language].auth.checkingSession}</span>
          </div>
        </div>
      </div>
    );
  }

  if (authReady && (!authSession || authSession.needsName)) {
    return (
      <div className="relative isolate min-h-dvh w-full max-w-full overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <AmbientBackdrop />
        <div className="relative z-10 w-full max-w-full">
          <OfflineIndicator language={language} />
          <AnimatePresence>
            {showSplash && (
              <SplashScreen
                language={language}
                onDismiss={() => setShowSplash(false)}
              />
            )}
          </AnimatePresence>

        <AuthScreen
          language={language}
          initialStep={authSession?.needsName ? 'name' : 'email'}
          pendingOtpUser={
            authSession?.needsName
              ? {
                  email: authSession.email,
                  token: authSession.token,
                  loginCount: authSession.loginCount,
                }
              : null
          }
          onChangeLanguage={handleChangeLanguage}
          onOtpVerified={handleOtpVerified}
          onOtpNameSaved={handleOtpNameSaved}
          onGoogleAuthenticated={handleGoogleAuthenticated}
          onPrepareSignupName={(name) => {
            pendingSignupNameRef.current = name;
          }}
          onContinueAsGuest={handleContinueAsGuest}
          externalError={redirectErrorText}
          onClearExternalError={() => setRedirectAuthError(null)}
          onCancelPendingName={
            authSession?.needsName ? () => void handleSignOut() : undefined
          }
        />
        </div>
      </div>
    );
  }

  const totalSavedCount =
    history.length + multiProductAnalyses.length + scenarioSets.length;

  const renderPrimaryScreen = () => {
    switch (activeScreen) {
      case 'home':
        return (
          <HomeScreen
            language={language}
            currency={currency}
            userName={userName}
            isFirstLogin={isFirstLogin}
            authEmail={authSession?.email || null}
            activeAnalysis={activeAnalysis}
            evaluatedActive={evaluatedActive}
            history={history}
            totalSavedCount={totalSavedCount}
            onNavigate={handleNavigate}
            onOpenExistingChart={handleOpenResults}
            onOpenAi={() => setAiOpen(true)}
          />
        );
      case 'new_analysis':
      case 'results':
      case 'table':
        return (
          <NewAnalysisScreen
            language={language}
            draft={draft}
            calculatedAnalysis={calculatedDraft}
            calculatedEvaluated={evaluatedCalculatedDraft}
            isChartStale={isChartStale}
            history={history}
            isEditingExisting={isEditingExisting}
            analysisStep={analysisStep}
            initialStep2Tab={
              activeScreen === 'table'
                ? 'table'
                : activeScreen === 'results'
                  ? 'chart'
                  : step2Tab
            }
            step2ScrollTrigger={step2ScrollTrigger}
            onChangeDraft={handleUpdateDraft}
            onLoadSample={handleLoadSampleInDraft}
            onDuplicatePeriod={handleDuplicateFromId}
            onClearFields={handleClearDraft}
            onCalculationInvalid={handleClearCalculatedActive}
            onOpenImportModal={() => setImportModalOpen(true)}
            onCalculate={handleCalculate}
            onReturnToInputs={handleReturnToInputs}
            onInlineUnitsChange={(units) => {
              handleUpdateDraftAndCalculated((prev) => ({
                ...prev,
                expectedUnitsToSell: units,
                expectedMonthlyUnits: units,
              }));
            }}
            onShareViewOnly={() =>
              void handleShareAnalysis(calculatedDraft ?? draft)
            }
            shareCopied={shareCopied}
            onBack={() => {
              setMultiProductAssistantCtx(null);
              setAnalysisStep('inputs');
              setActiveScreen('home');
              pushAppRoute('home', 'inputs');
            }}
            isMultiProductTabOpen={isMultiProductTabOpen}
            onToggleMultiProductTab={handleToggleMultiProductTab}
            multiProductAnalyses={multiProductAnalyses}
            basketDraft={basketDraft}
            onChangeBasketDraft={setBasketDraft}
            onCalculateBasketScreen={() =>
              openScreen2Results({ fromInputs: true })
            }
            onOpenSavedBasketScreen={() =>
              openScreen2Results({
                fromInputs: analysisStep === 'inputs',
              })
            }
            onSaveMultiProductAnalysis={handleSaveMultiProductAnalysis}
            onDeleteMultiProductAnalysis={handleDeleteMultiProductAnalysis}
            onSyncMultiProductAssistantContext={setMultiProductAssistantCtx}
          />
        );
      case 'analyses':
        return (
          <AnalysesScreen
            language={language}
            currency={currency}
            history={history}
            multiProductAnalyses={multiProductAnalyses}
            scenarioSets={scenarioSets}
            activeId={activeId}
            searchQuery={searchQuery}
            resetTrigger={historyResetKey}
            onChangeSearchQuery={setSearchQuery}
            onOpenResults={handleOpenResults}
            onOpenTable={handleOpenTable}
            onEditItem={handleEditItem}
            onRenameSingleItem={handleRenameSingleItem}
            onDuplicateItem={handleDuplicateAnalysis}
            onShareItem={handleShareAnalysis}
            onDeleteItem={handleDeleteItem}
            onOpenMultiProductItem={handleOpenMultiProductFromHistory}
            onRenameMultiProductItem={handleRenameMultiProductFromHistory}
            onDuplicateMultiProductItem={handleDuplicateMultiProductFromHistory}
            onDeleteMultiProductItem={handleDeleteMultiProductAnalysis}
            onCreateMultiProduct={handleCreateMultiProductFromHistory}
            onOpenScenarioSet={handleOpenScenarioSetFromHistory}
            onRenameScenarioSet={handleRenameScenarioSetFromHistory}
            onDuplicateScenarioSet={handleDuplicateScenarioSetFromHistory}
            onDeleteScenarioSet={handleDeleteScenarioSet}
            onCreateScenarioSet={handleCreateScenarioSetFromHistory}
            onCreateNew={handleOpenNewAnalysis}
            onLoadSampleToHistory={handleLoadSampleToHistory}
            onBack={() => handleNavigate('home')}
          />
        );
      case 'scenarios':
        return (
          <ScenariosScreen
            language={language}
            defaultCurrency={currency}
            savedScenarioSets={scenarioSets}
            initialScenarioSet={pendingOpenScenarioSet}
            onSaveScenarioSet={handleSaveScenarioSet}
            onDeleteScenarioSet={handleDeleteScenarioSet}
            onExportPlanBAsNewAnalysis={handleExportPlanBAsNewAnalysis}
            onBack={() => {
              setPendingOpenScenarioSet(null);
              handleNavigate('home');
            }}
          />
        );
      case 'reports':
        return (
          <ReportsScreen
            language={language}
            currency={currency}
            userName={userName}
            analysis={activeAnalysis}
            history={history}
            multiProductAnalyses={multiProductAnalyses}
            scenarioSets={scenarioSets}
            onOpenImportModal={() => setImportModalOpen(true)}
            onShareViewOnly={handleShareAnalysis}
            onBack={() => handleNavigate('home')}
          />
        );
      case 'profile':
        return (
          <ProfileScreen
            language={language}
            theme={theme}
            currency={currency}
            userName={userName}
            authEmail={authSession?.email || null}
            authMethod={authSession?.mode ?? null}
            syncStatus={syncStatus}
            lastSyncedAt={lastSyncedAt}
            historyCount={history.length}
            onSaveUserName={handleSaveUserName}
            onChangeTheme={handleChangeTheme}
            onChangeLanguage={handleChangeLanguage}
            onChangeCurrency={handleChangeCurrency}
            onSignOut={handleSignOut}
            onSyncNow={handleSyncNow}
            onExportAllJson={handleExportAllJson}
            onClearLocalHistory={handleClearLocalHistory}
            onReplaySplash={() => setShowSplash(true)}
            onOpenAbout={() => handleNavigate('about')}
            onBack={() => handleNavigate('home')}
          />
        );
      case 'about':
        return (
          <AboutScreen
            language={language}
            onBack={() => handleNavigate('profile')}
          />
        );
    }
  };

  return (
    <div className="bp-app-shell relative isolate min-h-dvh w-full max-w-full overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AmbientBackdrop />
      <div className="relative z-10 w-full max-w-full">
      <OfflineIndicator language={language} />
      <AnimatePresence>
        {showSplash && (
          <SplashScreen
            language={language}
            onDismiss={() => setShowSplash(false)}
          />
        )}
      </AnimatePresence>

      <SpreadsheetImportModal
        open={importModalOpen}
        language={language}
        currency={currency}
        targetMode={
          activeScreen === 'new_analysis' && isMultiProductTabOpen
            ? 'basket'
            : 'single'
        }
        excludeSavedAnalyses={activeScreen === 'scenarios'}
        savedAnalyses={history}
        savedBaskets={multiProductAnalyses}
        onClose={() => setImportModalOpen(false)}
        onLoadSingle={handleImportSingle}
        onImportBatch={handleImportBatch}
        onLoadBasket={handleImportBasket}
        onRestoreJsonBackup={handleRestoreJsonBackup}
      />

      <AiAssistantDrawer
        open={aiOpen}
        language={language}
        currency={aiActiveAnalysis.currency || currency}
        userName={userName}
        activeScreen={activeScreen}
        analysis={aiActiveAnalysis}
        evaluated={aiActiveEvaluated}
        history={history}
        threads={aiChats}
        activeThreadId={activeAiChatId}
        userMemory={aiMemory}
        enabledSkills={enabledSkills}
        onToggleSkill={handleToggleAiSkill}
        onSelectThread={setActiveAiChatId}
        onSaveThread={handleSaveAiThread}
        onDeleteThread={handleDeleteAiThread}
        onUpdateMemory={handleSaveAiMemory}
        onClearMemory={handleClearAiMemory}
        onApplyAiProposal={handleApplyAiProposal}
        onOpenNewAnalysisFromAi={handleOpenNewAnalysisFromAi}
        multiProductBreakEven={
          activeScreen === 'new_analysis' && isMultiProductTabOpen
            ? multiProductAssistantCtx
            : null
        }
        onClose={() => setAiOpen(false)}
      />

      <div className="lg:flex lg:min-h-dvh">
        <DesktopSidebar
          language={language}
          activeScreen={activeScreen}
          userName={userName}
          authEmail={authSession?.email || null}
          onNavigate={handleNavigate}
        />

        <div className="min-w-0 flex-1">
          <DesktopTopBar
            language={language}
            theme={theme}
            activeScreen={activeScreen}
            userName={userName}
            userInitial={userInitial}
            authEmail={authSession?.email || null}
            searchQuery={searchQuery}
            onChangeSearch={setSearchQuery}
            onToggleTheme={() =>
              handleChangeTheme(theme === 'dark' ? 'light' : 'dark')
            }
            onNavigate={handleNavigate}
            onQuickSearchNavigate={handleQuickSearchNavigate}
            onOpenAi={() => setAiOpen(true)}
          />

          {/* Mobile & Tablet Shell (< lg) */}
          <main
            className={`bp-no-print bp-mobile-container lg:hidden ${
              activeScreen === 'new_analysis' ||
              activeScreen === 'results' ||
              activeScreen === 'table'
                ? analysisStep === 'results'
                  ? '!max-w-[1100px] !px-[max(16px,var(--bp-page-px))]'
                  : '!max-w-[720px] !px-[max(16px,var(--bp-page-px))]'
                : ''
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeScreen}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-full min-w-0"
              >
                {renderPrimaryScreen()}
              </motion.div>
            </AnimatePresence>
          </main>

          {/* Mobile Quick AI Trigger on secondary screens */}
          {activeScreen !== 'home' && (
            <button
              type="button"
              onClick={() => setAiOpen(true)}
              aria-label={COPY[language].ai.title}
              className="bp-no-print liquid-glass-btn fixed end-[calc(var(--bp-page-px)+env(safe-area-inset-right,0px))] bottom-[calc(var(--bp-bottom-nav-h)+var(--bp-bottom-nav-offset)+12px+env(safe-area-inset-bottom,0px))] z-30 flex h-11 w-11 items-center justify-center rounded-full text-[#B6E21E] lg:hidden"
            >
              <Sparkles className="h-4 w-4" />
            </button>
          )}

          {/* Desktop Adaptive Shell (>= lg) */}
          <main
            className={`bp-print-main mx-auto hidden w-full px-[var(--bp-page-px)] py-[clamp(1.125rem,2vw,1.75rem)] lg:block ${
              activeScreen === 'new_analysis' ||
              activeScreen === 'results' ||
              activeScreen === 'table'
                ? analysisStep === 'results'
                  ? 'max-w-[1100px]'
                  : 'max-w-[720px]'
                : 'max-w-[var(--bp-container-max)]'
            }`}
          >
            {renderPrimaryScreen()}
          </main>

          <FloatingBottomNav
            language={language}
            activeScreen={activeScreen}
            userInitial={userInitial}
            onNavigate={handleNavigate}
          />
        </div>
      </div>
      </div>
    </div>
  );
}
