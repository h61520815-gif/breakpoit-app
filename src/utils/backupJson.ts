import {
  SavedAnalysis,
  SavedMultiProductAnalysis,
  SavedScenarioSet,
} from '../engines/analysisTypes';
import { normalizeAnalysisRecord } from '../engines/evaluateAnalysis';
import { normalizeMultiProductRecord } from '../engines/multiProductBreakeven';
import { normalizeScenarioSetRecord } from '../engines/scenarioComparison';
import { CurrencyCode } from './formatters';

export const BREAKPOINT_BACKUP_FORMAT = 'breakpoint-backup' as const;
export const BREAKPOINT_BACKUP_VERSION = 1 as const;

export type BackupKind =
  | 'single'
  | 'basket'
  | 'scenarios'
  | 'comparison'
  | 'full';

export interface BreakPointJsonBackup {
  app: 'BreakPoint';
  format: typeof BREAKPOINT_BACKUP_FORMAT;
  version: typeof BREAKPOINT_BACKUP_VERSION;
  kind: BackupKind;
  exportedAt: string;
  currency?: CurrencyCode;
  analyses: SavedAnalysis[];
  baskets: SavedMultiProductAnalysis[];
  scenarioSets: SavedScenarioSet[];
}

function slugifyName(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

export function buildSingleJsonBackup(
  item: SavedAnalysis,
): BreakPointJsonBackup {
  return {
    app: 'BreakPoint',
    format: BREAKPOINT_BACKUP_FORMAT,
    version: BREAKPOINT_BACKUP_VERSION,
    kind: 'single',
    exportedAt: new Date().toISOString(),
    currency: item.currency,
    analyses: [normalizeAnalysisRecord(item)],
    baskets: [],
    scenarioSets: [],
  };
}

export function buildBasketJsonBackup(
  item: SavedMultiProductAnalysis,
): BreakPointJsonBackup {
  const normalized = normalizeMultiProductRecord(item);
  return {
    app: 'BreakPoint',
    format: BREAKPOINT_BACKUP_FORMAT,
    version: BREAKPOINT_BACKUP_VERSION,
    kind: 'basket',
    exportedAt: new Date().toISOString(),
    currency: item.currency,
    analyses: [],
    baskets: normalized ? [normalized] : [],
    scenarioSets: [],
  };
}

export function buildScenarioSetJsonBackup(
  item: SavedScenarioSet,
): BreakPointJsonBackup {
  const normalized = normalizeScenarioSetRecord(item);
  return {
    app: 'BreakPoint',
    format: BREAKPOINT_BACKUP_FORMAT,
    version: BREAKPOINT_BACKUP_VERSION,
    kind: 'scenarios',
    exportedAt: new Date().toISOString(),
    currency: item.currency,
    analyses: [],
    baskets: [],
    scenarioSets: normalized ? [normalized] : [],
  };
}

export function buildComparisonJsonBackup(
  items: SavedAnalysis[],
  currency: CurrencyCode,
): BreakPointJsonBackup {
  return {
    app: 'BreakPoint',
    format: BREAKPOINT_BACKUP_FORMAT,
    version: BREAKPOINT_BACKUP_VERSION,
    kind: 'comparison',
    exportedAt: new Date().toISOString(),
    currency,
    analyses: items.map((x) => normalizeAnalysisRecord(x)),
    baskets: [],
    scenarioSets: [],
  };
}

export function buildFullJsonBackup(params: {
  analyses: SavedAnalysis[];
  baskets: SavedMultiProductAnalysis[];
  scenarioSets: SavedScenarioSet[];
  currency: CurrencyCode;
}): BreakPointJsonBackup {
  return {
    app: 'BreakPoint',
    format: BREAKPOINT_BACKUP_FORMAT,
    version: BREAKPOINT_BACKUP_VERSION,
    kind: 'full',
    exportedAt: new Date().toISOString(),
    currency: params.currency,
    analyses: params.analyses.map((x) => normalizeAnalysisRecord(x)),
    baskets: params.baskets
      .map((x) => normalizeMultiProductRecord(x))
      .filter((x): x is SavedMultiProductAnalysis => x !== null),
    scenarioSets: params.scenarioSets
      .map((x) => normalizeScenarioSetRecord(x))
      .filter((x): x is SavedScenarioSet => x !== null),
  };
}

export function downloadJsonBackupFile(
  baseName: string,
  backup: BreakPointJsonBackup,
): void {
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugifyName(baseName, 'breakpoint-backup')}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export type ParsedJsonBackupResult =
  | {
      ok: true;
      backup: BreakPointJsonBackup;
    }
  | {
      ok: false;
      reason: 'invalid_json' | 'invalid_schema' | 'empty';
    };

function looksLikeSingleAnalysis(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === 'string' ||
    typeof obj.fixedCosts === 'number' ||
    typeof obj.sellingPricePerUnit === 'number' ||
    typeof obj.variableCostPerUnit === 'number' ||
    typeof obj.analysisTab === 'string'
  );
}

export function parseAndValidateJsonBackup(
  rawText: string,
): ParsedJsonBackupResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, reason: 'invalid_json' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'invalid_schema' };
  }

  // Handle legacy raw array of analyses exported directly
  if (Array.isArray(parsed)) {
    const analyses = parsed
      .filter(looksLikeSingleAnalysis)
      .map((item) => normalizeAnalysisRecord(item as SavedAnalysis));
    if (analyses.length === 0) {
      return { ok: false, reason: 'empty' };
    }
    return {
      ok: true,
      backup: {
        app: 'BreakPoint',
        format: BREAKPOINT_BACKUP_FORMAT,
        version: BREAKPOINT_BACKUP_VERSION,
        kind: analyses.length === 1 ? 'single' : 'full',
        exportedAt: new Date().toISOString(),
        analyses,
        baskets: [],
        scenarioSets: [],
      },
    };
  }

  const obj = parsed as Record<string, unknown>;

  // Standard BreakPoint JSON backup envelope
  if (
    obj.format === BREAKPOINT_BACKUP_FORMAT ||
    obj.app === 'BreakPoint' ||
    'analyses' in obj ||
    'baskets' in obj ||
    'scenarioSets' in obj
  ) {
    const rawAnalyses = Array.isArray(obj.analyses) ? obj.analyses : [];
    const rawBaskets = Array.isArray(obj.baskets) ? obj.baskets : [];
    const rawScenarios = Array.isArray(obj.scenarioSets)
      ? obj.scenarioSets
      : [];

    const analyses = rawAnalyses
      .filter(looksLikeSingleAnalysis)
      .map((item) => normalizeAnalysisRecord(item as SavedAnalysis));
    const baskets = rawBaskets
      .map((item) => normalizeMultiProductRecord(item))
      .filter((item): item is SavedMultiProductAnalysis => item !== null);
    const scenarioSets = rawScenarios
      .map((item) => normalizeScenarioSetRecord(item))
      .filter((item): item is SavedScenarioSet => item !== null);

    if (analyses.length + baskets.length + scenarioSets.length === 0) {
      return { ok: false, reason: 'empty' };
    }

    const kindRaw = obj.kind;
    const kind: BackupKind =
      kindRaw === 'single' ||
      kindRaw === 'basket' ||
      kindRaw === 'scenarios' ||
      kindRaw === 'comparison' ||
      kindRaw === 'full'
        ? kindRaw
        : 'full';

    return {
      ok: true,
      backup: {
        app: 'BreakPoint',
        format: BREAKPOINT_BACKUP_FORMAT,
        version: BREAKPOINT_BACKUP_VERSION,
        kind,
        exportedAt:
          typeof obj.exportedAt === 'string' && obj.exportedAt
            ? obj.exportedAt
            : new Date().toISOString(),
        currency:
          typeof obj.currency === 'string'
            ? (obj.currency as CurrencyCode)
            : undefined,
        analyses,
        baskets,
        scenarioSets,
      },
    };
  }

  // Single-object backup fallback (single basket, scenario set, or single analysis)
  const maybeBasket = normalizeMultiProductRecord(obj);
  if (maybeBasket) {
    return {
      ok: true,
      backup: {
        app: 'BreakPoint',
        format: BREAKPOINT_BACKUP_FORMAT,
        version: BREAKPOINT_BACKUP_VERSION,
        kind: 'basket',
        exportedAt: new Date().toISOString(),
        currency: maybeBasket.currency,
        analyses: [],
        baskets: [maybeBasket],
        scenarioSets: [],
      },
    };
  }

  const maybeScenario = normalizeScenarioSetRecord(obj);
  if (maybeScenario) {
    return {
      ok: true,
      backup: {
        app: 'BreakPoint',
        format: BREAKPOINT_BACKUP_FORMAT,
        version: BREAKPOINT_BACKUP_VERSION,
        kind: 'scenarios',
        exportedAt: new Date().toISOString(),
        currency: maybeScenario.currency,
        analyses: [],
        baskets: [],
        scenarioSets: [maybeScenario],
      },
    };
  }

  if (looksLikeSingleAnalysis(obj)) {
    const one = normalizeAnalysisRecord(obj as unknown as SavedAnalysis);
    return {
      ok: true,
      backup: {
        app: 'BreakPoint',
        format: BREAKPOINT_BACKUP_FORMAT,
        version: BREAKPOINT_BACKUP_VERSION,
        kind: 'single',
        exportedAt: new Date().toISOString(),
        currency: one.currency,
        analyses: [one],
        baskets: [],
        scenarioSets: [],
      },
    };
  }

  return { ok: false, reason: 'invalid_schema' };
}
