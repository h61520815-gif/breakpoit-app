import {
  AnalysisTabMode,
  BreakEvenTableRow,
  CombinedPeriodsSummary,
  CostLineItem,
  EvaluatedAnalysis,
  PeriodType,
  SavedAnalysis,
} from './analysisTypes';
import { normalizeSavedComparison } from './scenarioComparison';
import { calculateT5 } from './t5/engine';

export function normalizePeriodType(
  p: PeriodType,
): 'daily' | 'monthly' | 'quarterly' | 'yearly' | 'custom' {
  if (p === 'month' || p === 'monthly') return 'monthly';
  if (p === 'quarter' || p === 'quarterly') return 'quarterly';
  if (p === 'year' || p === 'yearly') return 'yearly';
  if (p === 'daily') return 'daily';
  return 'custom';
}

function sumCostItems(items: CostLineItem[] | undefined): number {
  if (!items || items.length === 0) return 0;
  return items.reduce((sum, item) => {
    const val = item.amount ?? 0;
    return sum + (Number.isFinite(val) && val >= 0 ? val : 0);
  }, 0);
}

function cleanNum(val: number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  return Number.isFinite(val) && val >= 0 ? val : 0;
}

function cleanNullableNum(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    return null;
  }
  return val;
}

function sanitizeLineItemList(raw: unknown): CostLineItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CostLineItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i] as Partial<CostLineItem> | null;
    if (!entry || typeof entry !== 'object') continue;
    const label = typeof entry.label === 'string' ? entry.label.slice(0, 120) : '';
    const amount = cleanNullableNum(entry.amount);
    out.push({
      id:
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.slice(0, 64)
          : `item-${i}-${Date.now()}`,
      label,
      amount,
    });
  }
  return out;
}

export function resolveAnalysisTab(item: {
  analysisTab?: unknown;
  modelType?: unknown;
  expectedUnitsToSell?: number | null;
}): AnalysisTabMode {
  if (
    item.analysisTab === 'required_units' ||
    item.analysisTab === 'sales_evaluation'
  ) {
    return item.analysisTab;
  }
  if (
    item.modelType === 't5' &&
    typeof item.expectedUnitsToSell === 'number' &&
    item.expectedUnitsToSell > 0
  ) {
    return 'sales_evaluation';
  }
  return 'required_units';
}

/**
 * Normalizes any saved or imported analysis record (including legacy records)
 * into the unified Break-Even Point structure while preserving all numbers & sub-items.
 */
export function normalizeAnalysisRecord(raw: SavedAnalysis): SavedAnalysis {
  const rawFixedItems = sanitizeLineItemList(raw.fixedCostItems);
  const rawVarItems = sanitizeLineItemList(raw.variableCostItems);

  const isLegacyT5 = raw.modelType === 't5';
  const isLegacyHarvard = raw.modelType === 'harvard';

  // For legacy records:
  // - If useItemizedFixed was false (or all rows empty in padded Harvard sheet), drop dummy rows so FC is manual.
  // - Keep sub-items when useItemizedFixed is true (or already unified 'breakeven' with sub-items).
  const keepFixedSubItems =
    raw.modelType === 'breakeven'
      ? rawFixedItems.length > 0
      : Boolean(raw.useItemizedFixed) &&
        (!isLegacyT5 || rawFixedItems.length > 0) &&
        (!isLegacyHarvard ||
          rawFixedItems.some((x) => x.label.trim() !== '' || x.amount !== null));

  const fixedCostItems = keepFixedSubItems
    ? isLegacyHarvard
      ? rawFixedItems.filter((x) => x.label.trim() !== '' || x.amount !== null)
      : rawFixedItems
    : [];

  const keepVarSubItems =
    raw.modelType === 'breakeven'
      ? rawVarItems.length > 0
      : Boolean(raw.useItemizedVariable) &&
        (!isLegacyT5 || rawVarItems.length > 0) &&
        (!isLegacyHarvard ||
          rawVarItems.some((x) => x.label.trim() !== '' || x.amount !== null));

  const variableCostItems = keepVarSubItems
    ? isLegacyHarvard
      ? rawVarItems.filter((x) => x.label.trim() !== '' || x.amount !== null)
      : rawVarItems
    : [];

  const fixedCosts =
    fixedCostItems.length > 0
      ? fixedCostItems.some((x) => x.amount !== null)
        ? sumCostItems(fixedCostItems)
        : null
      : cleanNullableNum(raw.fixedCosts);

  const variableCostPerUnit =
    variableCostItems.length > 0
      ? variableCostItems.some((x) => x.amount !== null)
        ? sumCostItems(variableCostItems)
        : null
      : cleanNullableNum(raw.variableCostPerUnit);

  const unifiedUnits =
    cleanNullableNum(raw.expectedUnitsToSell) ??
    cleanNullableNum(raw.expectedMonthlyUnits);

  const analysisTab = resolveAnalysisTab({
    analysisTab: raw.analysisTab,
    modelType: raw.modelType,
    expectedUnitsToSell: unifiedUnits,
  });

  return {
    ...raw,
    modelType: 'breakeven',
    analysisTab,
    harvardSolveFor:
      raw.targetProfit !== null && raw.targetProfit > 0
        ? 'target_profit'
        : raw.harvardSolveFor === 'target_profit'
          ? 'target_profit'
          : 'breakeven',
    fixedCosts,
    variableCostPerUnit,
    sellingPricePerUnit: cleanNullableNum(raw.sellingPricePerUnit),
    expectedUnitsToSell: unifiedUnits,
    expectedMonthlyUnits: unifiedUnits,
    targetProfit: cleanNullableNum(raw.targetProfit),
    useItemizedFixed: fixedCostItems.length > 0,
    useItemizedVariable: variableCostItems.length > 0,
    fixedCostItems,
    variableCostItems,
    tableStart: cleanNullableNum(raw.tableStart),
    tableStep: cleanNullableNum(raw.tableStep),
    pointsEachSide:
      typeof raw.pointsEachSide === 'number' && raw.pointsEachSide > 0
        ? Math.min(25, Math.max(1, Math.round(raw.pointsEachSide)))
        : 10,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    savedComparison: normalizeSavedComparison(raw.savedComparison),
  };
}

/**
 * Evaluates a SavedAnalysis using the unified Break-Even Point model
 * supporting both Required Units and Sales Evaluation modes.
 */
export function evaluateAnalysis(analysis: SavedAnalysis): EvaluatedAnalysis {
  const analysisTab = resolveAnalysisTab(analysis);

  const activeFixedItems =
    analysis.fixedCostItems.length > 0 &&
    (analysis.modelType === 'breakeven' || analysis.useItemizedFixed)
      ? analysis.fixedCostItems
      : [];
  const activeVarItems =
    analysis.variableCostItems.length > 0 &&
    (analysis.modelType === 'breakeven' || analysis.useItemizedVariable)
      ? analysis.variableCostItems
      : [];

  const hasFixedInput =
    activeFixedItems.length > 0
      ? activeFixedItems.some((item) => item.amount !== null)
      : analysis.fixedCosts !== null;
  const effectiveFixed =
    activeFixedItems.length > 0
      ? sumCostItems(activeFixedItems)
      : cleanNum(analysis.fixedCosts);

  const hasVariableInput =
    activeVarItems.length > 0
      ? activeVarItems.some((item) => item.amount !== null)
      : analysis.variableCostPerUnit !== null;
  const effectiveVariable =
    activeVarItems.length > 0
      ? sumCostItems(activeVarItems)
      : cleanNum(analysis.variableCostPerUnit);

  const hasSellingPrice =
    analysis.sellingPricePerUnit !== null && analysis.sellingPricePerUnit > 0;
  const sellingPrice = cleanNum(analysis.sellingPricePerUnit);

  // Single shared units field (synced across both tabs)
  const rawUnits = analysis.expectedUnitsToSell ?? analysis.expectedMonthlyUnits;
  const hasScenarioVolume = rawUnits !== null && rawUnits !== undefined;
  const expectedUnits = cleanNum(rawUnits);
  const directMonthlyUnits = expectedUnits;
  const monthlySalesRev = cleanNum(analysis.monthlySalesRevenue);
  const effectiveMonthlyUnits =
    directMonthlyUnits > 0
      ? directMonthlyUnits
      : sellingPrice > 0 && monthlySalesRev > 0
        ? monthlySalesRev / sellingPrice
        : 0;

  const hasCoreInputs = hasFixedInput && hasVariableInput && hasSellingPrice;
  const hasChartInputs = hasCoreInputs;

  const contributionMargin = sellingPrice - effectiveVariable;
  const isViable =
    analysis.sellingPricePerUnit !== null &&
    analysis.sellingPricePerUnit > 0 &&
    hasVariableInput &&
    contributionMargin > 0;

  const targetProfitRaw = cleanNullableNum(analysis.targetProfit);
  const targetProfit =
    targetProfitRaw !== null && targetProfitRaw > 0 ? targetProfitRaw : 0;

  const effectiveTableStart = cleanNum(analysis.tableStart);
  const preliminaryBep =
    isViable && contributionMargin > 0
      ? effectiveFixed / contributionMargin
      : null;
  const autoStep =
    preliminaryBep && preliminaryBep > 0
      ? Math.max(1, Math.round(preliminaryBep / 2.5))
      : Math.max(10, Math.round((expectedUnits || 1000) / 5));

  const effectiveTableStep =
    analysis.tableStep !== null && analysis.tableStep > 0
      ? cleanNum(analysis.tableStep)
      : autoStep;

  const cvpRes = calculateT5({
    fixedCost: effectiveFixed,
    revenuePerUnit: sellingPrice,
    variableCostPerUnit: effectiveVariable,
    scenarioVolume: expectedUnits,
    targetProfit,
    chartStart: effectiveTableStart,
    chartStep: effectiveTableStep,
  });

  const beExact =
    hasCoreInputs && isViable ? cvpRes.breakevenPoint : null;
  const beRevenue =
    beExact !== null ? beExact * sellingPrice : null;

  const targetProfitUnits =
    hasCoreInputs && isViable && targetProfit > 0
      ? cvpRes.breakevenWithProfit
      : null;
  const targetProfitSales =
    targetProfitUnits !== null ? targetProfitUnits * sellingPrice : null;

  const monthsToBreakEven =
    beExact !== null && expectedUnits > 0
      ? beExact / expectedUnits
      : null;

  const marginOfSafetyUnits =
    beExact !== null && hasScenarioVolume
      ? expectedUnits - beExact
      : null;
  const marginOfSafetyRatio =
    beExact !== null && hasScenarioVolume && expectedUnits > 0
      ? (expectedUnits - beExact) / expectedUnits
      : null;

  let salesStatus: 'above' | 'at' | 'below' | null = null;
  if (beExact !== null && hasScenarioVolume) {
    if (Math.abs(expectedUnits - beExact) <= 0.005) {
      salesStatus = 'at';
    } else if (expectedUnits > beExact) {
      salesStatus = 'above';
    } else {
      salesStatus = 'below';
    }
  }

  const rowCount = 12;
  let closestIdx = -1;
  if (isViable && beExact !== null) {
    let minDiff = Infinity;
    for (let i = 0; i < rowCount; i++) {
      const u = effectiveTableStart + effectiveTableStep * i;
      if (Math.abs(u - beExact) < minDiff) {
        minDiff = Math.abs(u - beExact);
        closestIdx = i;
      }
    }
  }

  // Do NOT draw chart or table rows if R <= VC (non-viable) or core inputs are incomplete
  const canPlotChart = hasChartInputs && isViable;
  const tableRows: BreakEvenTableRow[] = [];
  if (canPlotChart) {
    for (let i = 0; i < rowCount; i++) {
      const u = effectiveTableStart + effectiveTableStep * i;
      const rev = u * cvpRes.revenuePerUnit;
      const vc = u * cvpRes.variableCostPerUnit;
      const tc = cvpRes.fixedCost + vc;
      const prof = rev - tc;
      tableRows.push({
        index: i,
        units: u,
        fixedCosts: cvpRes.fixedCost,
        variableCosts: vc,
        totalCosts: tc,
        totalRevenue: rev,
        profit: prof,
        isBreakEvenRow: beExact !== null && i === closestIdx,
      });
    }
  }

  return {
    modelType: 'breakeven',
    analysisTab,
    hasFixedInput,
    hasVariableInput,
    hasSellingPrice,
    hasCoreInputs,
    hasChartInputs,
    hasScenarioVolume,
    effectiveFixedCosts: cvpRes.fixedCost,
    effectiveVariableCost: cvpRes.variableCostPerUnit,
    sellingPrice: cvpRes.revenuePerUnit,
    contributionMargin: cvpRes.contributionMargin,
    isViable,
    expectedUnits: cvpRes.scenario.volume,
    effectiveMonthlyUnits,
    totalRevenue: cvpRes.scenario.totalRevenue,
    totalVariableCost: cvpRes.scenario.totalVariableCost,
    totalCosts: cvpRes.scenario.totalCost,
    netProfit: cvpRes.scenario.profit,
    breakEvenUnits: beExact,
    breakEvenExactUnits: beExact,
    breakEvenRevenue: beRevenue,
    targetProfitUnits,
    targetProfitSales,
    marginOfSafetyUnits,
    marginOfSafetyRatio,
    salesStatus,
    monthsToBreakEven,
    effectiveTableStart,
    effectiveTableStep,
    tableRows,
    t5HorizontalColumns: canPlotChart ? cvpRes.columns : [],
    harvardSummary6: null,
  };
}

/**
 * Combined multi-period aggregate calculation for BreakPoint Scenarios / Period Comparison.
 */
export function evaluateCombinedPeriods(
  items: SavedAnalysis[],
): CombinedPeriodsSummary {
  let totalFixedCosts = 0;
  let totalVariableCosts = 0;
  let totalCosts = 0;
  let totalRevenue = 0;
  let netProfit = 0;
  let totalUnits = 0;

  for (const item of items) {
    const ev = evaluateAnalysis(item);
    totalFixedCosts += ev.effectiveFixedCosts;
    totalVariableCosts += ev.totalVariableCost;
    totalCosts += ev.totalCosts;
    totalRevenue += ev.totalRevenue;
    netProfit += ev.netProfit;
    totalUnits += ev.expectedUnits;
  }

  const weightedUnitPrice = totalUnits > 0 ? totalRevenue / totalUnits : null;
  const weightedVariableCost =
    totalUnits > 0 ? totalVariableCosts / totalUnits : null;
  const weightedContributionMargin =
    weightedUnitPrice !== null && weightedVariableCost !== null
      ? weightedUnitPrice - weightedVariableCost
      : null;

  const combinedBreakEvenUnits =
    weightedContributionMargin !== null && weightedContributionMargin > 0
      ? totalFixedCosts / weightedContributionMargin
      : null;

  const combinedBreakEvenRevenue =
    combinedBreakEvenUnits !== null && weightedUnitPrice !== null
      ? combinedBreakEvenUnits * weightedUnitPrice
      : totalRevenue > 0 && totalRevenue - totalVariableCosts > 0
        ? totalFixedCosts / ((totalRevenue - totalVariableCosts) / totalRevenue)
        : null;

  const combinedMarginOfSafetyRatio =
    combinedBreakEvenRevenue !== null && totalRevenue > 0
      ? (totalRevenue - combinedBreakEvenRevenue) / totalRevenue
      : null;

  return {
    periodCount: items.length,
    totalFixedCosts,
    totalVariableCosts,
    totalCosts,
    totalRevenue,
    netProfit,
    totalUnits,
    weightedUnitPrice,
    weightedVariableCost,
    weightedContributionMargin,
    combinedBreakEvenUnits,
    combinedBreakEvenRevenue,
    combinedMarginOfSafetyRatio,
  };
}
