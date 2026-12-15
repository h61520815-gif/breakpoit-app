import {
  DocumentData,
  Query,
  QueryDocumentSnapshot,
  QuerySnapshot,
  collection,
  deleteDoc,
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AiChatMessage,
  AiChatThread,
  AiMissingFieldKey,
  AiProposedScenarioValues,
  AiUserMemory,
} from '../engines/aiTypes';
import {
  CostLineItem,
  SavedAnalysis,
  SavedMultiProductAnalysis,
  SavedScenarioSet,
} from '../engines/analysisTypes';
import { normalizeAnalysisRecord, resolveAnalysisTab } from '../engines/evaluateAnalysis';
import {
  evaluateMultiProductBasket,
  normalizeMultiProductRecord,
} from '../engines/multiProductBreakeven';
import {
  normalizeSavedComparison,
  normalizeScenarioSetRecord,
} from '../engines/scenarioComparison';
import { auth, db } from '../firebase';
import { CurrencyCode, Language, ThemeMode } from '../utils/formatters';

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

export function isOfflineFirestoreError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  if (isOfflineFirestoreError(error)) {
    throw error instanceof Error ? error : new Error(String(error));
  }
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

async function runWithOfflineRetry<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    const isOnline =
      typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!isOnline || !isOfflineFirestoreError(error)) {
      throw error;
    }
    await enableNetwork(db).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return task();
  }
}

export interface FirestoreUserProfile {
  firstName: string;
  loginCount: number;
  preferredLanguage?: Language;
  preferredCurrency?: CurrencyCode;
  preferredTheme?: ThemeMode;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || `bp-${Date.now()}`;
}

function clampNullableNumber(val: number | null | undefined): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  return Math.max(0, Math.min(1_000_000_000_000, val));
}

function sanitizeLineItems(items: CostLineItem[]): CostLineItem[] {
  return items.slice(0, 200).map((item, idx) => ({
    id: String(item.id || `item-${idx}`).slice(0, 64),
    label: String(item.label || '').slice(0, 120),
    amount: clampNullableNumber(item.amount),
  }));
}

const pathWriteQueues = new Map<string, Promise<unknown>>();
const verifiedUserProfileUids = new Set<string>();

function enqueuePathWrite<T>(path: string, task: () => Promise<T>): Promise<T> {
  const previous = pathWriteQueues.get(path) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  const tail = next.then(
    () => undefined,
    () => undefined,
  );
  pathWriteQueues.set(path, tail);
  void tail.then(() => {
    if (pathWriteQueues.get(path) === tail) {
      pathWriteQueues.delete(path);
    }
  });
  return next;
}

async function ensureUserProfileDocExists(uid: string): Promise<void> {
  if (verifiedUserProfileUids.has(uid)) return;
  const userPath = `users/${uid}`;
  await enqueuePathWrite(userPath, async () => {
    if (verifiedUserProfileUids.has(uid)) return;
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      verifiedUserProfileUids.add(uid);
      return;
    }
    const fallbackName = extractFirstName(
      auth.currentUser?.displayName,
      auth.currentUser?.email,
    );
    await setDoc(userRef, {
      ownerId: uid,
      firstName: fallbackName,
      loginCount: 1,
      preferredLanguage: 'en',
      preferredCurrency: 'EGP',
      preferredTheme: 'light',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    verifiedUserProfileUids.add(uid);
  });
}

async function upsertDocSafely(
  ref: ReturnType<typeof doc>,
  createPayload: Record<string, unknown>,
  mutableFields: Record<string, unknown>,
): Promise<void> {
  const existingSnap = await getDoc(ref);
  if (existingSnap.exists()) {
    await updateDoc(ref, mutableFields);
    return;
  }

  try {
    await setDoc(ref, createPayload);
  } catch (err) {
    // Handle stale local cache or concurrent tab creation where doc already exists on server
    try {
      const serverSnap = await getDocFromServer(ref);
      if (serverSnap.exists()) {
        await updateDoc(ref, mutableFields);
        return;
      }
    } catch {
      // Re-throw original write error below
    }
    throw err;
  }
}

export function extractFirstName(
  displayName: string | null | undefined,
  email: string | null | undefined,
): string {
  const trimmed = (displayName || '').trim();
  if (trimmed) {
    return trimmed.split(/\s+/)[0].slice(0, 64);
  }
  const localPart = (email || 'User').split('@')[0] || 'User';
  return localPart.slice(0, 64);
}

/**
 * Syncs or creates /users/{uid} on Firebase Authentication sign-in.
 * Increments loginCount once per sign-in session so Home shows
 * "Welcome, [Name]" on first login ever and "Welcome back, [Name]" later.
 */
export async function syncGoogleUserProfile(
  uid: string,
  defaultFirstName: string,
  incrementLoginCount: boolean,
  prefs?: {
    language?: Language;
    currency?: CurrencyCode;
    theme?: ThemeMode;
  },
): Promise<FirestoreUserProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const safeName = defaultFirstName.trim().slice(0, 64) || 'User';

  try {
    return await runWithOfflineRetry(() =>
      enqueuePathWrite(path, async () => {
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, {
            ownerId: uid,
            firstName: safeName,
            loginCount: 1,
            preferredLanguage: prefs?.language ?? 'en',
            preferredCurrency: prefs?.currency ?? 'EGP',
            preferredTheme: prefs?.theme ?? 'light',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          verifiedUserProfileUids.add(uid);
          return {
            firstName: safeName,
            loginCount: 1,
            preferredLanguage: prefs?.language ?? 'en',
            preferredCurrency: prefs?.currency ?? 'EGP',
            preferredTheme: prefs?.theme ?? 'light',
          };
        }

        verifiedUserProfileUids.add(uid);
        const data = snap.data() as Partial<FirestoreUserProfile>;
        const currentCount =
          typeof data.loginCount === 'number' && data.loginCount >= 1
            ? data.loginCount
            : 1;
        const nextCount = incrementLoginCount ? currentCount + 1 : currentCount;
        const resolvedName =
          typeof data.firstName === 'string' && data.firstName.trim()
            ? data.firstName.trim().slice(0, 64)
            : safeName;

        if (incrementLoginCount) {
          await updateDoc(ref, {
            firstName: resolvedName,
            loginCount: nextCount,
            updatedAt: serverTimestamp(),
          });
        }

        return {
          firstName: resolvedName,
          loginCount: nextCount,
          preferredLanguage: data.preferredLanguage,
          preferredCurrency: data.preferredCurrency,
          preferredTheme: data.preferredTheme,
        };
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateFirestoreUserProfileFields(
  uid: string,
  fields: {
    firstName?: string;
    preferredLanguage?: Language;
    preferredCurrency?: CurrencyCode;
    preferredTheme?: ThemeMode;
  },
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (fields.firstName !== undefined) {
    const clean = fields.firstName.trim().slice(0, 64);
    if (clean) payload.firstName = clean;
  }
  if (fields.preferredLanguage) payload.preferredLanguage = fields.preferredLanguage;
  if (fields.preferredCurrency) payload.preferredCurrency = fields.preferredCurrency;
  if (fields.preferredTheme) payload.preferredTheme = fields.preferredTheme;

  try {
    await runWithOfflineRetry(async () => {
      await ensureUserProfileDocExists(uid);
      await enqueuePathWrite(path, async () => {
        await updateDoc(ref, payload);
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserAnalysesFromFirestore(
  uid: string,
): Promise<SavedAnalysis[]> {
  const path = `users/${uid}/analyses`;
  try {
    const colRef = collection(db, 'users', uid, 'analyses');
    const pageSize = 100;
    const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
    while (true) {
      const q: Query<DocumentData> = lastDoc
        ? query(colRef, where('ownerId', '==', uid), startAfter(lastDoc), limit(pageSize))
        : query(colRef, where('ownerId', '==', uid), limit(pageSize));
      const snap: QuerySnapshot<DocumentData> = await runWithOfflineRetry(() =>
        getDocs(q),
      );
      allDocs.push(...snap.docs);
      if (snap.docs.length < pageSize) break;
      lastDoc = snap.docs[snap.docs.length - 1];
    }
    const results: SavedAnalysis[] = [];
    allDocs.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const rawRecord: SavedAnalysis = {
        id: String(d.id || docSnap.id),
        title: String(d.title || ''),
        modelType:
          d.modelType === 't5'
            ? 't5'
            : d.modelType === 'harvard'
              ? 'harvard'
              : 'breakeven',
        analysisTab: resolveAnalysisTab({
          analysisTab: d.analysisTab,
          modelType: d.modelType,
          expectedUnitsToSell:
            typeof d.expectedUnitsToSell === 'number' ? d.expectedUnitsToSell : null,
        }),
        harvardSolveFor:
          d.harvardSolveFor === 'target_profit' ? 'target_profit' : 'breakeven',
        periodType: (d.periodType as SavedAnalysis['periodType']) || 'monthly',
        periodName: String(d.periodName || ''),
        periodDate: String(d.periodDate || ''),
        periodEndDate: typeof d.periodEndDate === 'string' ? d.periodEndDate : '',
        periodCustomLabel:
          typeof d.periodCustomLabel === 'string' ? d.periodCustomLabel : '',
        currency: (d.currency as CurrencyCode) || 'EGP',
        createdAt:
          typeof d.clientCreatedAt === 'string'
            ? d.clientCreatedAt
            : new Date().toISOString(),
        updatedAt:
          typeof d.clientUpdatedAt === 'string'
            ? d.clientUpdatedAt
            : new Date().toISOString(),
        fixedCosts: typeof d.fixedCosts === 'number' ? d.fixedCosts : null,
        variableCostPerUnit:
          typeof d.variableCostPerUnit === 'number' ? d.variableCostPerUnit : null,
        sellingPricePerUnit:
          typeof d.sellingPricePerUnit === 'number' ? d.sellingPricePerUnit : null,
        expectedUnitsToSell:
          typeof d.expectedUnitsToSell === 'number' ? d.expectedUnitsToSell : null,
        expectedMonthlyUnits:
          typeof d.expectedMonthlyUnits === 'number' ? d.expectedMonthlyUnits : null,
        monthlySalesRevenue:
          typeof d.monthlySalesRevenue === 'number' ? d.monthlySalesRevenue : null,
        targetProfit: typeof d.targetProfit === 'number' ? d.targetProfit : null,
        useItemizedFixed: Boolean(d.useItemizedFixed),
        useItemizedVariable: Boolean(d.useItemizedVariable),
        fixedCostItems: Array.isArray(d.fixedCostItems)
          ? (d.fixedCostItems as CostLineItem[])
          : [],
        variableCostItems: Array.isArray(d.variableCostItems)
          ? (d.variableCostItems as CostLineItem[])
          : [],
        tableStart: typeof d.tableStart === 'number' ? d.tableStart : null,
        tableStep: typeof d.tableStep === 'number' ? d.tableStep : null,
        pointsEachSide:
          typeof d.pointsEachSide === 'number' ? d.pointsEachSide : 10,
        notes: typeof d.notes === 'string' ? d.notes : '',
        savedComparison: normalizeSavedComparison(d.savedComparison),
      };
      results.push(normalizeAnalysisRecord(rawRecord));
    });
    results.sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    );
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAnalysisToFirestore(
  uid: string,
  analysis: SavedAnalysis,
): Promise<void> {
  const safeId = sanitizeId(analysis.id);
  const path = `users/${uid}/analyses/${safeId}`;
  const ref = doc(db, 'users', uid, 'analyses', safeId);

  const mutableFields = {
    title: String(analysis.title || '').slice(0, 140),
    modelType: 'breakeven' as const,
    analysisTab:
      analysis.analysisTab === 'sales_evaluation'
        ? 'sales_evaluation'
        : 'required_units',
    harvardSolveFor:
      analysis.harvardSolveFor === 'target_profit' ? 'target_profit' : 'breakeven',
    periodType: analysis.periodType || 'monthly',
    periodName: String(analysis.periodName || '').slice(0, 120),
    periodDate: String(analysis.periodDate || '').slice(0, 32),
    periodEndDate: String(analysis.periodEndDate || '').slice(0, 32),
    periodCustomLabel: String(analysis.periodCustomLabel || '').slice(0, 120),
    currency: analysis.currency || 'EGP',
    fixedCosts: clampNullableNumber(analysis.fixedCosts),
    variableCostPerUnit: clampNullableNumber(analysis.variableCostPerUnit),
    sellingPricePerUnit: clampNullableNumber(analysis.sellingPricePerUnit),
    expectedUnitsToSell: clampNullableNumber(analysis.expectedUnitsToSell),
    expectedMonthlyUnits: clampNullableNumber(analysis.expectedMonthlyUnits),
    monthlySalesRevenue: clampNullableNumber(analysis.monthlySalesRevenue),
    targetProfit: clampNullableNumber(analysis.targetProfit),
    useItemizedFixed: Boolean(analysis.useItemizedFixed),
    useItemizedVariable: Boolean(analysis.useItemizedVariable),
    fixedCostItems: sanitizeLineItems(analysis.fixedCostItems),
    variableCostItems: sanitizeLineItems(analysis.variableCostItems),
    tableStart: clampNullableNumber(analysis.tableStart),
    tableStep: clampNullableNumber(analysis.tableStep),
    pointsEachSide: Math.min(
      25,
      Math.max(1, Math.round(analysis.pointsEachSide || 10)),
    ),
    notes: String(analysis.notes || '').slice(0, 2000),
    savedComparison: normalizeSavedComparison(analysis.savedComparison),
    clientCreatedAt: String(analysis.createdAt || new Date().toISOString()).slice(
      0,
      64,
    ),
    clientUpdatedAt: String(analysis.updatedAt || new Date().toISOString()).slice(
      0,
      64,
    ),
    updatedAt: serverTimestamp(),
  };

  try {
    await runWithOfflineRetry(async () => {
      await ensureUserProfileDocExists(uid);
      await enqueuePathWrite(path, async () => {
        await upsertDocSafely(
          ref,
          {
            id: safeId,
            ownerId: uid,
            ...mutableFields,
            createdAt: serverTimestamp(),
          },
          mutableFields,
        );
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAnalysisFromFirestore(
  uid: string,
  analysisId: string,
): Promise<void> {
  const safeId = sanitizeId(analysisId);
  const path = `users/${uid}/analyses/${safeId}`;
  try {
    await enqueuePathWrite(path, async () => {
      await deleteDoc(doc(db, 'users', uid, 'analyses', safeId));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserScenarioSetsFromFirestore(
  uid: string,
): Promise<SavedScenarioSet[]> {
  const path = `users/${uid}/scenarioSets`;
  try {
    const colRef = collection(db, 'users', uid, 'scenarioSets');
    const pageSize = 100;
    const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
    while (true) {
      const q: Query<DocumentData> = lastDoc
        ? query(colRef, where('ownerId', '==', uid), startAfter(lastDoc), limit(pageSize))
        : query(colRef, where('ownerId', '==', uid), limit(pageSize));
      const snap: QuerySnapshot<DocumentData> = await runWithOfflineRetry(() =>
        getDocs(q),
      );
      allDocs.push(...snap.docs);
      if (snap.docs.length < pageSize) break;
      lastDoc = snap.docs[snap.docs.length - 1];
    }
    const results: SavedScenarioSet[] = [];
    allDocs.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const normalized = normalizeScenarioSetRecord({
        id: String(d.id || docSnap.id),
        title: typeof d.title === 'string' ? d.title : '',
        currency: d.currency,
        planA: d.planA,
        planB: d.planB,
        createdAt:
          typeof d.clientCreatedAt === 'string'
            ? d.clientCreatedAt
            : new Date().toISOString(),
        updatedAt:
          typeof d.clientUpdatedAt === 'string'
            ? d.clientUpdatedAt
            : new Date().toISOString(),
      });
      if (normalized) results.push(normalized);
    });
    results.sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    );
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveScenarioSetToFirestore(
  uid: string,
  scenarioSet: SavedScenarioSet,
): Promise<void> {
  const safeId = sanitizeId(scenarioSet.id);
  const path = `users/${uid}/scenarioSets/${safeId}`;
  const ref = doc(db, 'users', uid, 'scenarioSets', safeId);

  const sanitizePlan = (plan: SavedScenarioSet['planA']) => ({
    name: String(plan.name || '').slice(0, 120),
    fixedCosts: clampNullableNumber(plan.fixedCosts),
    sellingPricePerUnit: clampNullableNumber(plan.sellingPricePerUnit),
    variableCostPerUnit: clampNullableNumber(plan.variableCostPerUnit),
    unitsSold: clampNullableNumber(plan.unitsSold),
  });

  const mutableFields = {
    title: String(scenarioSet.title || '').slice(0, 140),
    currency: ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].includes(scenarioSet.currency)
      ? scenarioSet.currency
      : 'EGP',
    planA: sanitizePlan(scenarioSet.planA),
    planB: sanitizePlan(scenarioSet.planB),
    clientCreatedAt: String(scenarioSet.createdAt || new Date().toISOString()).slice(0, 64),
    clientUpdatedAt: String(scenarioSet.updatedAt || new Date().toISOString()).slice(0, 64),
    updatedAt: serverTimestamp(),
  };

  try {
    await runWithOfflineRetry(async () => {
      await ensureUserProfileDocExists(uid);
      await enqueuePathWrite(path, async () => {
        await upsertDocSafely(
          ref,
          {
            id: safeId,
            ownerId: uid,
            ...mutableFields,
            createdAt: serverTimestamp(),
          },
          mutableFields,
        );
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteScenarioSetFromFirestore(
  uid: string,
  scenarioSetId: string,
): Promise<void> {
  const safeId = sanitizeId(scenarioSetId);
  const path = `users/${uid}/scenarioSets/${safeId}`;
  try {
    await enqueuePathWrite(path, async () => {
      await deleteDoc(doc(db, 'users', uid, 'scenarioSets', safeId));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserMultiProductAnalysesFromFirestore(
  uid: string,
): Promise<SavedMultiProductAnalysis[]> {
  const path = `users/${uid}/multiProductAnalyses`;
  try {
    const colRef = collection(db, 'users', uid, 'multiProductAnalyses');
    const pageSize = 100;
    const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
    let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;
    while (true) {
      const q: Query<DocumentData> = lastDoc
        ? query(colRef, where('ownerId', '==', uid), startAfter(lastDoc), limit(pageSize))
        : query(colRef, where('ownerId', '==', uid), limit(pageSize));
      const snap: QuerySnapshot<DocumentData> = await runWithOfflineRetry(() =>
        getDocs(q),
      );
      allDocs.push(...snap.docs);
      if (snap.docs.length < pageSize) break;
      lastDoc = snap.docs[snap.docs.length - 1];
    }
    const results: SavedMultiProductAnalysis[] = [];
    allDocs.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const normalized = normalizeMultiProductRecord({
        id: String(d.id || docSnap.id),
        name: typeof d.name === 'string' ? d.name : '',
        date: typeof d.date === 'string' ? d.date : '',
        currency: d.currency,
        fixedCosts: d.fixedCosts,
        products: d.products,
        results: d.results,
        createdAt:
          typeof d.clientCreatedAt === 'string'
            ? d.clientCreatedAt
            : new Date().toISOString(),
        updatedAt:
          typeof d.clientUpdatedAt === 'string'
            ? d.clientUpdatedAt
            : new Date().toISOString(),
      });
      if (normalized) results.push(normalized);
    });
    results.sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    );
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveMultiProductAnalysisToFirestore(
  uid: string,
  item: SavedMultiProductAnalysis,
): Promise<void> {
  const safeId = sanitizeId(item.id);
  const path = `users/${uid}/multiProductAnalyses/${safeId}`;
  const ref = doc(db, 'users', uid, 'multiProductAnalyses', safeId);

  const sanitizedProducts = item.products.slice(0, 50).map((row, idx) => ({
    id: String(row.id || `mp-row-${idx + 1}`).slice(0, 64),
    name: String(row.name || '').slice(0, 120),
    sellingPrice: clampNullableNumber(row.sellingPrice),
    variableCost: clampNullableNumber(row.variableCost),
    mixPct: clampNullableNumber(row.mixPct),
  }));

  while (sanitizedProducts.length < 2) {
    sanitizedProducts.push({
      id: `mp-row-pad-${sanitizedProducts.length + 1}`,
      name: '',
      sellingPrice: null,
      variableCost: null,
      mixPct: null,
    });
  }

  const fixedCosts = clampNullableNumber(item.fixedCosts);
  const outcome = evaluateMultiProductBasket(fixedCosts, sanitizedProducts);
  const resultsPayload =
    outcome.status === 'valid'
      ? {
          wacm: outcome.results.wacm,
          bepTotalUnits: outcome.results.bepTotalUnits,
          bepTotalUnitsCeil: outcome.results.bepTotalUnitsCeil,
          totalBreakEvenSales: outcome.results.totalBreakEvenSales,
          totalMixPct: outcome.results.totalMixPct,
          products: outcome.results.products.slice(0, 50).map((p) => ({
            id: p.id,
            name: p.name.slice(0, 120),
            sellingPrice: p.sellingPrice,
            variableCost: p.variableCost,
            unitCm: p.unitCm,
            mixPct: p.mixPct,
            mixRatio: p.mixRatio,
            bepUnits: p.bepUnits,
            bepUnitsCeil: p.bepUnitsCeil,
            bepSales: p.bepSales,
          })),
          unitsSumCheckPassed: outcome.results.unitsSumCheckPassed,
          salesSumCheckPassed: outcome.results.salesSumCheckPassed,
        }
      : null;

  const mutableFields = {
    name: String(item.name || '').slice(0, 140),
    date: String(item.date || '').slice(0, 32),
    currency: ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].includes(item.currency)
      ? item.currency
      : 'EGP',
    fixedCosts,
    products: sanitizedProducts,
    results: resultsPayload,
    clientCreatedAt: String(item.createdAt || new Date().toISOString()).slice(0, 64),
    clientUpdatedAt: String(item.updatedAt || new Date().toISOString()).slice(0, 64),
    updatedAt: serverTimestamp(),
  };

  try {
    await runWithOfflineRetry(async () => {
      await ensureUserProfileDocExists(uid);
      await enqueuePathWrite(path, async () => {
        await upsertDocSafely(
          ref,
          {
            id: safeId,
            ownerId: uid,
            ...mutableFields,
            createdAt: serverTimestamp(),
          },
          mutableFields,
        );
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMultiProductAnalysisFromFirestore(
  uid: string,
  multiProductId: string,
): Promise<void> {
  const safeId = sanitizeId(multiProductId);
  const path = `users/${uid}/multiProductAnalyses/${safeId}`;
  try {
    await enqueuePathWrite(path, async () => {
      await deleteDoc(doc(db, 'users', uid, 'multiProductAnalyses', safeId));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeAiMessage(m: AiChatMessage, idx: number): AiChatMessage {
  const validMissing: AiMissingFieldKey[] = Array.isArray(m.missingFields)
    ? m.missingFields
        .filter(
          (k): k is AiMissingFieldKey =>
            k === 'sellingPricePerUnit' ||
            k === 'variableCostPerUnit' ||
            k === 'fixedCosts' ||
            k === 'expectedUnits',
        )
        .slice(0, 4)
    : [];

  let proposed: AiProposedScenarioValues | null = null;
  if (m.proposedChange && typeof m.proposedChange === 'object') {
    proposed = {
      actionType:
        m.proposedChange.actionType === 'open_new_analysis'
          ? 'open_new_analysis'
          : 'apply_to_analysis',
      label: String(m.proposedChange.label || '').slice(0, 100),
      fixedCosts: clampNullableNumber(m.proposedChange.fixedCosts),
      variableCostPerUnit: clampNullableNumber(m.proposedChange.variableCostPerUnit),
      sellingPricePerUnit: clampNullableNumber(m.proposedChange.sellingPricePerUnit),
      expectedUnitsToSell: clampNullableNumber(m.proposedChange.expectedUnitsToSell),
      expectedMonthlyUnits: clampNullableNumber(m.proposedChange.expectedMonthlyUnits),
      targetProfit: clampNullableNumber(m.proposedChange.targetProfit),
    };
  }

  return {
    id: String(m.id || `msg-${idx}`).slice(0, 64),
    role: m.role === 'user' ? 'user' : 'assistant',
    text: String(m.text || '').slice(0, 4000),
    mode:
      m.mode === 'my_data' || m.mode === 'external' ? m.mode : 'general',
    feedback: m.feedback === 'up' || m.feedback === 'down' ? m.feedback : null,
    proposedChange: proposed,
    missingFields: validMissing,
    error: m.error ? String(m.error).slice(0, 300) : null,
    createdAt: String(m.createdAt || new Date().toISOString()).slice(0, 64),
  };
}

export async function fetchUserAiChatsFromFirestore(
  uid: string,
): Promise<AiChatThread[]> {
  const path = `users/${uid}/aiChats`;
  try {
    const q = query(
      collection(db, 'users', uid, 'aiChats'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    const threads: AiChatThread[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      threads.push({
        id: String(d.id || docSnap.id),
        analysisId:
          typeof d.analysisId === 'string' && d.analysisId.trim()
            ? d.analysisId.slice(0, 128)
            : null,
        mode:
          d.mode === 'my_data' || d.mode === 'external' ? d.mode : 'general',
        title: String(d.title || '').slice(0, 140),
        summary:
          typeof d.summary === 'string' ? d.summary.slice(0, 3500) : '',
        summaryMessageCount:
          typeof d.summaryMessageCount === 'number'
            ? Math.max(0, Math.min(1000, Math.round(d.summaryMessageCount)))
            : 0,
        messages: Array.isArray(d.messages)
          ? (d.messages as AiChatMessage[]).map((m, idx) =>
              sanitizeAiMessage(m, idx),
            )
          : [],
        createdAt:
          typeof d.clientCreatedAt === 'string'
            ? d.clientCreatedAt
            : new Date().toISOString(),
        updatedAt:
          typeof d.clientUpdatedAt === 'string'
            ? d.clientUpdatedAt
            : new Date().toISOString(),
      });
    });
    threads.sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    );
    return threads;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAiChatToFirestore(
  uid: string,
  thread: AiChatThread,
): Promise<void> {
  const safeId = sanitizeId(thread.id);
  const path = `users/${uid}/aiChats/${safeId}`;
  const ref = doc(db, 'users', uid, 'aiChats', safeId);

  const sanitizedMessages = thread.messages
    .slice(-60)
    .map((m, idx) => sanitizeAiMessage(m, idx));

  const mutableFields = {
    analysisId:
      typeof thread.analysisId === 'string' && thread.analysisId.trim()
        ? thread.analysisId.trim().slice(0, 128)
        : null,
    mode:
      thread.mode === 'my_data' || thread.mode === 'external'
        ? thread.mode
        : 'general',
    title: String(thread.title || 'Chat').slice(0, 140),
    summary: String(thread.summary || '').slice(0, 3500),
    summaryMessageCount: Math.max(
      0,
      Math.min(1000, Math.round(thread.summaryMessageCount ?? 0)),
    ),
    messages: sanitizedMessages,
    clientCreatedAt: String(thread.createdAt || new Date().toISOString()).slice(
      0,
      64,
    ),
    clientUpdatedAt: String(thread.updatedAt || new Date().toISOString()).slice(
      0,
      64,
    ),
    updatedAt: serverTimestamp(),
  };

  try {
    await ensureUserProfileDocExists(uid);
    await enqueuePathWrite(path, async () => {
      await upsertDocSafely(
        ref,
        {
          id: safeId,
          ownerId: uid,
          ...mutableFields,
          createdAt: serverTimestamp(),
        },
        mutableFields,
      );
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAiChatFromFirestore(
  uid: string,
  chatId: string,
): Promise<void> {
  const safeId = sanitizeId(chatId);
  const path = `users/${uid}/aiChats/${safeId}`;
  try {
    await enqueuePathWrite(path, async () => {
      await deleteDoc(doc(db, 'users', uid, 'aiChats', safeId));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeAiUserMemoryFields(memory: AiUserMemory): {
  preferredLanguage: Language | null;
  preferredCurrency: CurrencyCode | null;
  typicalProduct: string | null;
  businessType: string | null;
  clientUpdatedAt: string;
} {
  const lang =
    memory.preferredLanguage === 'ar' ||
    memory.preferredLanguage === 'de' ||
    memory.preferredLanguage === 'en'
      ? memory.preferredLanguage
      : null;
  const curr =
    memory.preferredCurrency &&
    ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].includes(memory.preferredCurrency)
      ? memory.preferredCurrency
      : null;
  const product =
    typeof memory.typicalProduct === 'string' && memory.typicalProduct.trim()
      ? memory.typicalProduct.trim().slice(0, 120)
      : null;
  const business =
    typeof memory.businessType === 'string' && memory.businessType.trim()
      ? memory.businessType.trim().slice(0, 120)
      : null;
  return {
    preferredLanguage: lang,
    preferredCurrency: curr,
    typicalProduct: product,
    businessType: business,
    clientUpdatedAt: String(memory.updatedAt || new Date().toISOString()).slice(
      0,
      64,
    ),
  };
}

export async function fetchUserAiMemoryFromFirestore(
  uid: string,
): Promise<AiUserMemory | null> {
  const path = `users/${uid}/aiMemory/default`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'aiMemory', 'default'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      preferredLanguage:
        d.preferredLanguage === 'ar' ||
        d.preferredLanguage === 'de' ||
        d.preferredLanguage === 'en'
          ? d.preferredLanguage
          : undefined,
      preferredCurrency:
        typeof d.preferredCurrency === 'string' &&
        ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].includes(d.preferredCurrency)
          ? (d.preferredCurrency as CurrencyCode)
          : undefined,
      typicalProduct:
        typeof d.typicalProduct === 'string' && d.typicalProduct.trim()
          ? d.typicalProduct.slice(0, 120)
          : undefined,
      businessType:
        typeof d.businessType === 'string' && d.businessType.trim()
          ? d.businessType.slice(0, 120)
          : undefined,
      updatedAt:
        typeof d.clientUpdatedAt === 'string' ? d.clientUpdatedAt : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAiMemoryToFirestore(
  uid: string,
  memory: AiUserMemory,
): Promise<void> {
  const path = `users/${uid}/aiMemory/default`;
  const ref = doc(db, 'users', uid, 'aiMemory', 'default');
  const sanitized = sanitizeAiUserMemoryFields(memory);
  const mutableFields = {
    ...sanitized,
    updatedAt: serverTimestamp(),
  };

  try {
    await ensureUserProfileDocExists(uid);
    await enqueuePathWrite(path, async () => {
      await upsertDocSafely(
        ref,
        {
          id: 'default',
          ownerId: uid,
          ...mutableFields,
          createdAt: serverTimestamp(),
        },
        mutableFields,
      );
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearAiMemoryFromFirestore(uid: string): Promise<void> {
  const path = `users/${uid}/aiMemory/default`;
  try {
    await enqueuePathWrite(path, async () => {
      await deleteDoc(doc(db, 'users', uid, 'aiMemory', 'default'));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
