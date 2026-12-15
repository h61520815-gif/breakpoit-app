import {
  CURRENCY_CONFIG,
  CurrencyCode,
  Language,
  formatNumber,
} from '../utils/formatters';
import {
  SavedScenarioComparison,
  SavedScenarioPlan,
  SavedScenarioSet,
  ScenarioPlanInputs,
} from './analysisTypes';

export interface ScenarioPlanMetrics {
  hasFC: boolean;
  hasR: boolean;
  hasVC: boolean;
  hasCoreInputs: boolean;
  hasQ: boolean;
  hasPositiveQ: boolean;
  fc: number;
  r: number;
  vc: number;
  q: number | null;
  contributionMargin: number | null;
  cmRatioPct: number | null;
  isNonViableWarning: boolean;
  isViable: boolean;
  breakEvenExact: number | null;
  breakEvenCeil: number | null;
  breakEvenValue: number | null;
  totalRevenue: number | null;
  totalVariableCost: number | null;
  totalCost: number | null;
  netProfit: number | null;
  mosUnits: number | null;
  mosPct: number | null;
}

export type ComparisonRowWinner = 'A' | 'B' | 'tie' | null;

export type ComparisonRowKey =
  | 'contribution_margin'
  | 'cm_ratio'
  | 'bep_units'
  | 'bep_value'
  | 'total_revenue'
  | 'total_variable_cost'
  | 'total_cost'
  | 'net_profit'
  | 'margin_of_safety';

export interface ScenarioComparisonRow {
  key: ComparisonRowKey;
  planAText: string;
  planBText: string;
  diffText: string;
  winner: ComparisonRowWinner;
  planANetProfit?: number | null;
  planBNetProfit?: number | null;
}

export interface ScenarioComparisonResult {
  evalA: ScenarioPlanMetrics;
  evalB: ScenarioPlanMetrics;
  hasWarning: boolean;
  rows: ScenarioComparisonRow[];
  winner: 'A' | 'B' | 'tie' | null;
  verdictText: string | null;
}

export function ceilWholeUnits(exact: number): number {
  if (!Number.isFinite(exact)) return 0;
  return Math.max(0, Math.ceil(exact - 1e-9));
}

export function isWholeNumber(value: number): boolean {
  return Math.abs(value - Math.round(value)) < 1e-6;
}

export function getUnitWord(language: Language): string {
  return language === 'ar' ? 'وحدة' : language === 'de' ? 'Einh.' : 'units';
}

export function formatExactUnits(exact: number, language: Language): string {
  const unitWord = getUnitWord(language);
  if (!Number.isFinite(exact)) return '—';
  if (isWholeNumber(exact)) {
    return `${formatNumber(Math.round(exact), 0)} ${unitWord}`;
  }
  return `${formatNumber(exact, 2)} ${unitWord}`;
}

export function formatUnitsWithCeil(exact: number, language: Language): string {
  const unitWord = getUnitWord(language);
  if (!Number.isFinite(exact)) return '—';
  if (isWholeNumber(exact)) {
    return `${formatNumber(Math.round(exact), 0)} ${unitWord}`;
  }
  const roundedUp = ceilWholeUnits(exact);
  return `${formatNumber(roundedUp, 0)} ${unitWord} (${formatNumber(exact, 2)})`;
}

export function formatSignedUnitsExact(diffExact: number, language: Language): string {
  const unitWord = getUnitWord(language);
  if (!Number.isFinite(diffExact)) return '—';
  if (Math.abs(diffExact) < 0.004) {
    return `0 ${unitWord}`;
  }
  const sign = diffExact > 0 ? '+' : '-';
  const abs = Math.abs(diffExact);
  if (isWholeNumber(abs)) {
    return `${sign}${formatNumber(Math.round(abs), 0)} ${unitWord}`;
  }
  return `${sign}${formatNumber(abs, 2)} ${unitWord}`;
}

export function formatExactCurrency(
  value: number,
  currency: CurrencyCode,
  options?: { accountingNegative?: boolean; signed?: boolean },
): string {
  if (!Number.isFinite(value)) return '—';
  const cfg = CURRENCY_CONFIG[currency];
  const accountingNegative = options?.accountingNegative ?? false;
  const signed = options?.signed ?? false;
  const abs = Math.abs(value);
  const hasFraction = Math.abs(abs - Math.round(abs)) >= 0.005;
  const decimals = hasFraction ? 2 : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(decimals === 0 ? Math.round(abs) : Number(abs.toFixed(2)));

  if (value < -0.004) {
    return accountingNegative
      ? `(${cfg.symbol}${formatted})`
      : `-${cfg.symbol}${formatted}`;
  }
  if (signed && value > 0.004) {
    return `+${cfg.symbol}${formatted}`;
  }
  return `${cfg.symbol}${formatted}`;
}

export function formatSignedDeltaCurrency(
  diff: number,
  currency: CurrencyCode,
): string {
  if (!Number.isFinite(diff)) return '—';
  if (Math.abs(diff) < 0.004) {
    return formatExactCurrency(0, currency);
  }
  return formatExactCurrency(diff, currency, {
    accountingNegative: false,
    signed: true,
  });
}

export function createEmptyScenarioPlan(defaultName = ''): SavedScenarioPlan {
  return {
    name: defaultName,
    fixedCosts: null,
    sellingPricePerUnit: null,
    variableCostPerUnit: null,
    unitsSold: null,
  };
}

export function createEmptyScenarioPlans(): {
  planA: SavedScenarioPlan;
  planB: SavedScenarioPlan;
} {
  return {
    planA: createEmptyScenarioPlan(''),
    planB: createEmptyScenarioPlan(''),
  };
}

export function clonePlan(plan: ScenarioPlanInputs): SavedScenarioPlan {
  return {
    name: plan.name || '',
    fixedCosts: plan.fixedCosts,
    sellingPricePerUnit: plan.sellingPricePerUnit,
    variableCostPerUnit: plan.variableCostPerUnit,
    unitsSold: plan.unitsSold,
  };
}

function cleanNumericVal(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  return Math.min(1_000_000_000_000, v);
}

export function normalizeScenarioPlan(raw: unknown): SavedScenarioPlan {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<ScenarioPlanInputs>;
  return {
    name: typeof p.name === 'string' ? p.name.slice(0, 120) : '',
    fixedCosts: cleanNumericVal(p.fixedCosts),
    sellingPricePerUnit: cleanNumericVal(p.sellingPricePerUnit),
    variableCostPerUnit: cleanNumericVal(p.variableCostPerUnit),
    unitsSold: cleanNumericVal(p.unitsSold),
  };
}

export function normalizeSavedComparison(
  raw: unknown,
): SavedScenarioComparison | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SavedScenarioComparison>;
  if (!obj.planA || !obj.planB || typeof obj.planA !== 'object' || typeof obj.planB !== 'object') {
    return null;
  }
  return {
    planA: normalizeScenarioPlan(obj.planA),
    planB: normalizeScenarioPlan(obj.planB),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.slice(0, 64)
        : new Date().toISOString(),
  };
}

export function normalizeScenarioSetRecord(raw: unknown): SavedScenarioSet | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SavedScenarioSet>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  const validCurrencies: CurrencyCode[] = ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'];
  const currency: CurrencyCode =
    obj.currency && validCurrencies.includes(obj.currency)
      ? obj.currency
      : 'EGP';
  const now = new Date().toISOString();
  return {
    id: obj.id.trim().slice(0, 128),
    title: typeof obj.title === 'string' ? obj.title.slice(0, 140) : '',
    currency,
    planA: normalizeScenarioPlan(obj.planA),
    planB: normalizeScenarioPlan(obj.planB),
    createdAt:
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.slice(0, 64)
        : now,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.slice(0, 64)
        : now,
  };
}

export function evaluateScenarioPlan(plan: ScenarioPlanInputs): ScenarioPlanMetrics {
  const hasFC =
    plan.fixedCosts !== null &&
    Number.isFinite(plan.fixedCosts) &&
    plan.fixedCosts >= 0;
  const hasR =
    plan.sellingPricePerUnit !== null &&
    Number.isFinite(plan.sellingPricePerUnit) &&
    plan.sellingPricePerUnit >= 0;
  const hasVC =
    plan.variableCostPerUnit !== null &&
    Number.isFinite(plan.variableCostPerUnit) &&
    plan.variableCostPerUnit >= 0;

  const fc = hasFC ? plan.fixedCosts! : 0;
  const r = hasR ? plan.sellingPricePerUnit! : 0;
  const vc = hasVC ? plan.variableCostPerUnit! : 0;

  const hasCoreInputs = hasFC && hasR && hasVC;
  const contributionMargin = hasR && hasVC ? r - vc : null;
  const cmRatioPct =
    contributionMargin !== null && r > 0 ? (contributionMargin / r) * 100 : null;

  const isNonViableWarning = hasR && hasVC && r <= vc;
  const isViable =
    hasCoreInputs && contributionMargin !== null && contributionMargin > 0 && r > vc;

  const hasQ =
    plan.unitsSold !== null &&
    Number.isFinite(plan.unitsSold) &&
    plan.unitsSold >= 0;
  const q = hasQ ? plan.unitsSold! : null;
  const hasPositiveQ = q !== null && q > 0;

  // Exact CVP formulas (Break-Even Point model)
  const breakEvenExact =
    isViable && contributionMargin !== null && contributionMargin > 0
      ? fc / contributionMargin
      : null;
  const breakEvenCeil =
    breakEvenExact !== null ? ceilWholeUnits(breakEvenExact) : null;
  const breakEvenValue =
    breakEvenExact !== null ? breakEvenExact * r : null;

  const totalRevenue = hasQ && hasR ? q! * r : null;
  const totalVariableCost = hasQ && hasVC ? q! * vc : null;
  const totalCost = hasFC && hasQ && hasVC ? fc + q! * vc : null;
  const netProfit =
    totalRevenue !== null && totalCost !== null
      ? totalRevenue - totalCost
      : null;

  // Strict rule: if Q is empty or 0 (or R <= VC), show '-' for Margin of Safety
  const mosUnits =
    isViable && breakEvenExact !== null && hasPositiveQ
      ? q! - breakEvenExact
      : null;
  const mosPct =
    isViable && breakEvenExact !== null && hasPositiveQ
      ? ((q! - breakEvenExact) / q!) * 100
      : null;

  return {
    hasFC,
    hasR,
    hasVC,
    hasCoreInputs,
    hasQ,
    hasPositiveQ,
    fc,
    r,
    vc,
    q,
    contributionMargin,
    cmRatioPct,
    isNonViableWarning,
    isViable,
    breakEvenExact,
    breakEvenCeil,
    breakEvenValue,
    totalRevenue,
    totalVariableCost,
    totalCost,
    netProfit,
    mosUnits,
    mosPct,
  };
}

function compareValues(
  a: number | null,
  b: number | null,
  higherIsBetter: boolean,
  eps = 0.004,
): ComparisonRowWinner {
  if (a === null || b === null) return null;
  const diff = b - a;
  if (Math.abs(diff) <= eps) return 'tie';
  if (higherIsBetter) {
    return diff > 0 ? 'B' : 'A';
  }
  return diff < 0 ? 'B' : 'A';
}

export function compareScenarioPlans(
  planA: ScenarioPlanInputs,
  planB: ScenarioPlanInputs,
  currency: CurrencyCode,
  language: Language,
): ScenarioComparisonResult {
  const evalA = evaluateScenarioPlan(planA);
  const evalB = evaluateScenarioPlan(planB);
  const unitWord = getUnitWord(language);

  const hasWarning = evalA.isNonViableWarning || evalB.isNonViableWarning;
  const bothViable = evalA.isViable && evalB.isViable;

  // 1. Contribution Margin per Unit
  const cmA = evalA.contributionMargin;
  const cmB = evalB.contributionMargin;
  const cmRow: ScenarioComparisonRow = {
    key: 'contribution_margin',
    planAText: cmA !== null ? formatExactCurrency(cmA, currency, { accountingNegative: true }) : '—',
    planBText: cmB !== null ? formatExactCurrency(cmB, currency, { accountingNegative: true }) : '—',
    diffText:
      cmA !== null && cmB !== null
        ? formatSignedDeltaCurrency(cmB - cmA, currency)
        : '—',
    winner: bothViable ? compareValues(cmA, cmB, true) : null,
  };

  // 2. Contribution Margin Ratio
  const cmrA = evalA.cmRatioPct;
  const cmrB = evalB.cmRatioPct;
  const cmRatioRow: ScenarioComparisonRow = {
    key: 'cm_ratio',
    planAText: cmrA !== null ? `${formatNumber(cmrA, 1)}%` : '—',
    planBText: cmrB !== null ? `${formatNumber(cmrB, 1)}%` : '—',
    diffText:
      cmrA !== null && cmrB !== null
        ? Math.abs(cmrB - cmrA) < 0.05
          ? '0%'
          : `${cmrB - cmrA > 0 ? '+' : ''}${formatNumber(cmrB - cmrA, 1)}%`
        : '—',
    winner: bothViable ? compareValues(cmrA, cmrB, true, 0.05) : null,
  };

  // 3. Break-Even Units (exact or up to 2 decimals)
  const bepA = evalA.breakEvenExact;
  const bepB = evalB.breakEvenExact;
  const bepUnitsRow: ScenarioComparisonRow = {
    key: 'bep_units',
    planAText: bepA !== null ? formatExactUnits(bepA, language) : '—',
    planBText: bepB !== null ? formatExactUnits(bepB, language) : '—',
    diffText:
      bothViable && bepA !== null && bepB !== null
        ? formatSignedUnitsExact(bepB - bepA, language)
        : '—',
    winner: bothViable ? compareValues(bepA, bepB, false) : null,
  };

  // 4. Break-Even Sales
  const beValA = evalA.breakEvenValue;
  const beValB = evalB.breakEvenValue;
  const bepValueRow: ScenarioComparisonRow = {
    key: 'bep_value',
    planAText: beValA !== null ? formatExactCurrency(beValA, currency) : '—',
    planBText: beValB !== null ? formatExactCurrency(beValB, currency) : '—',
    diffText:
      bothViable && beValA !== null && beValB !== null
        ? formatSignedDeltaCurrency(beValB - beValA, currency)
        : '—',
    winner: bothViable ? compareValues(beValA, beValB, false) : null,
  };

  // 5. Total Revenue
  const revA = evalA.totalRevenue;
  const revB = evalB.totalRevenue;
  const revRow: ScenarioComparisonRow = {
    key: 'total_revenue',
    planAText: revA !== null ? formatExactCurrency(revA, currency) : '—',
    planBText: revB !== null ? formatExactCurrency(revB, currency) : '—',
    diffText:
      revA !== null && revB !== null
        ? formatSignedDeltaCurrency(revB - revA, currency)
        : '—',
    winner: !hasWarning ? compareValues(revA, revB, true) : null,
  };

  // 6. Total Variable Costs (lower is better)
  const tvcA = evalA.totalVariableCost;
  const tvcB = evalB.totalVariableCost;
  const tvcRow: ScenarioComparisonRow = {
    key: 'total_variable_cost',
    planAText: tvcA !== null ? formatExactCurrency(tvcA, currency) : '—',
    planBText: tvcB !== null ? formatExactCurrency(tvcB, currency) : '—',
    diffText:
      tvcA !== null && tvcB !== null
        ? formatSignedDeltaCurrency(tvcB - tvcA, currency)
        : '—',
    winner: !hasWarning ? compareValues(tvcA, tvcB, false) : null,
  };

  // 7. Total Costs (lower is better)
  const tcA = evalA.totalCost;
  const tcB = evalB.totalCost;
  const tcRow: ScenarioComparisonRow = {
    key: 'total_cost',
    planAText: tcA !== null ? formatExactCurrency(tcA, currency) : '—',
    planBText: tcB !== null ? formatExactCurrency(tcB, currency) : '—',
    diffText:
      tcA !== null && tcB !== null
        ? formatSignedDeltaCurrency(tcB - tcA, currency)
        : '—',
    winner: !hasWarning ? compareValues(tcA, tcB, false) : null,
  };

  // 8. Profit / Loss (higher is better, red accounting brackets when negative)
  const profA = evalA.netProfit;
  const profB = evalB.netProfit;
  const profitRow: ScenarioComparisonRow = {
    key: 'net_profit',
    planAText:
      profA !== null
        ? formatExactCurrency(profA, currency, { accountingNegative: true })
        : '—',
    planBText:
      profB !== null
        ? formatExactCurrency(profB, currency, { accountingNegative: true })
        : '—',
    diffText:
      profA !== null && profB !== null
        ? formatSignedDeltaCurrency(profB - profA, currency)
        : '—',
    winner: !hasWarning ? compareValues(profA, profB, true) : null,
    planANetProfit: profA,
    planBNetProfit: profB,
  };

  // 9. Margin of Safety (units and %)
  const formatMos = (units: number | null, pct: number | null): string => {
    if (units === null || pct === null) return '—';
    const uStr = `${formatNumber(units, 2)} ${unitWord}`;
    const pStr = `${formatNumber(pct, 1)}%`;
    return `${uStr} (${pStr})`;
  };
  const mosUnitsDiff =
    bothViable && evalA.mosUnits !== null && evalB.mosUnits !== null
      ? evalB.mosUnits - evalA.mosUnits
      : null;
  const mosPctDiff =
    bothViable && evalA.mosPct !== null && evalB.mosPct !== null
      ? evalB.mosPct - evalA.mosPct
      : null;
  const mosRow: ScenarioComparisonRow = {
    key: 'margin_of_safety',
    planAText: formatMos(evalA.mosUnits, evalA.mosPct),
    planBText: formatMos(evalB.mosUnits, evalB.mosPct),
    diffText:
      mosUnitsDiff !== null && mosPctDiff !== null
        ? Math.abs(mosUnitsDiff) < 0.004 && Math.abs(mosPctDiff) < 0.05
          ? `0 ${unitWord} (0%)`
          : `${mosUnitsDiff > 0 ? '+' : ''}${formatNumber(mosUnitsDiff, 2)} ${unitWord} (${mosPctDiff > 0 ? '+' : ''}${formatNumber(mosPctDiff, 1)}%)`
        : '—',
    winner: bothViable ? compareValues(evalA.mosPct, evalB.mosPct, true, 0.05) : null,
  };

  const rows: ScenarioComparisonRow[] = [
    cmRow,
    cmRatioRow,
    bepUnitsRow,
    bepValueRow,
    revRow,
    tvcRow,
    tcRow,
    profitRow,
    mosRow,
  ];

  // Verdict under the table ranked strictly by:
  // (1) highest profit, (2) higher margin of safety, (3) lower break-even units
  // Suppressed completely if either plan has R <= VC (hasWarning) or incomplete core inputs
  let winner: 'A' | 'B' | 'tie' | null = null;
  let verdictText: string | null = null;

  if (!hasWarning && bothViable) {
    const profitCmp =
      profA !== null && profB !== null
        ? compareValues(profA, profB, true, 0.004)
        : null;
    const mosCmp =
      evalA.mosPct !== null && evalB.mosPct !== null
        ? compareValues(evalA.mosPct, evalB.mosPct, true, 0.05)
        : null;
    const bepCmp = compareValues(bepA, bepB, false, 0.004);

    if (profitCmp && profitCmp !== 'tie') {
      winner = profitCmp;
    } else if (mosCmp && mosCmp !== 'tie') {
      winner = mosCmp;
    } else if (bepCmp && bepCmp !== 'tie') {
      winner = bepCmp;
    } else {
      winner = 'tie';
    }

    const nameA = (planA.name ?? '').trim();
    const nameB = (planB.name ?? '').trim();

    if (winner === 'tie') {
      verdictText =
        language === 'ar'
          ? 'الخطتان متساويتان في الربح وهامش الأمان ونقطة التعادل.'
          : language === 'de'
            ? 'Plan A und Plan B sind bei Gewinn, Sicherheitsmarge und Break-Even gleichwertig.'
            : 'Plan A and Plan B are equal across net profit, margin of safety, and break-even.';
    } else {
      const baseLabel =
        winner === 'A'
          ? language === 'ar'
            ? 'الخطة أ'
            : 'Plan A'
          : language === 'ar'
            ? 'الخطة ب'
            : 'Plan B';
      const customName = winner === 'A' ? nameA : nameB;
      const winnerLabel = customName ? `${baseLabel} (${customName})` : baseLabel;

      const signMult = winner === 'B' ? 1 : -1;
      const parts: string[] = [];

      if (profA !== null && profB !== null) {
        const profitDiff = (profB - profA) * signMult;
        if (Math.abs(profitDiff) >= 0.005) {
          const val = formatSignedDeltaCurrency(profitDiff, currency);
          parts.push(
            language === 'ar'
              ? `الربح ${val}`
              : language === 'de'
                ? `Gewinn ${val}`
                : `profit ${val}`,
          );
        }
      }

      if (bepA !== null && bepB !== null) {
        const bepDiff = (bepB - bepA) * signMult;
        if (Math.abs(bepDiff) >= 0.005) {
          const val = formatSignedUnitsExact(bepDiff, language);
          parts.push(
            language === 'ar'
              ? `نقطة التعادل ${val}`
              : language === 'de'
                ? `Break-Even ${val}`
                : `break-even ${val}`,
          );
        }
      }

      if (evalA.mosPct !== null && evalB.mosPct !== null) {
        const mosDiff = (evalB.mosPct - evalA.mosPct) * signMult;
        if (Math.abs(mosDiff) >= 0.05) {
          const val = `${mosDiff > 0 ? '+' : ''}${formatNumber(mosDiff, 1)}%`;
          parts.push(
            language === 'ar'
              ? `هامش الأمان ${val}`
              : language === 'de'
                ? `Sicherheitsmarge ${val}`
                : `margin of safety ${val}`,
          );
        }
      }

      const sep = language === 'ar' ? '، ' : ', ';
      const reasons = parts.join(sep);

      if (language === 'ar') {
        verdictText = reasons
          ? `${winnerLabel} أفضل: ${reasons}`
          : `${winnerLabel} أفضل`;
      } else if (language === 'de') {
        verdictText = reasons
          ? `${winnerLabel} ist besser: ${reasons}`
          : `${winnerLabel} ist besser`;
      } else {
        verdictText = reasons
          ? `${winnerLabel} is better: ${reasons}`
          : `${winnerLabel} is better`;
      }
    }
  }

  return {
    evalA,
    evalB,
    hasWarning,
    rows,
    winner,
    verdictText,
  };
}
