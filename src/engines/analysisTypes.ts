import { CurrencyCode } from '../utils/formatters';
import { HarvardCostItem } from './harvard/types';

export type AnalysisTabMode = 'required_units' | 'sales_evaluation';
export type ModelEngineType = 'breakeven' | 'harvard' | 't5';
export type PeriodType =
  | 'daily'
  | 'monthly'
  | 'quarterly'
  | 'yearly'
  | 'custom'
  // Legacy values retained for backward compatibility with previously saved local records
  | 'month'
  | 'quarter'
  | 'year';

export type HarvardSolveFor = 'breakeven' | 'target_profit';

export type ActiveScreen =
  | 'home'
  | 'analyses'
  | 'new_analysis'
  | 'results'
  | 'table'
  | 'scenarios'
  | 'reports'
  | 'profile'
  | 'about';

export interface CostLineItem {
  id: string;
  label: string;
  amount: number | null;
}

export interface ScenarioPlanInputs {
  name?: string;
  fixedCosts: number | null;
  sellingPricePerUnit: number | null;
  variableCostPerUnit: number | null;
  unitsSold: number | null;
}

export interface SavedScenarioPlan extends ScenarioPlanInputs {
  name: string;
}

export interface SavedScenarioComparison {
  planA: ScenarioPlanInputs;
  planB: ScenarioPlanInputs;
  updatedAt: string;
}

export interface SavedScenarioSet {
  id: string;
  title: string;
  currency: CurrencyCode;
  planA: SavedScenarioPlan;
  planB: SavedScenarioPlan;
  createdAt: string;
  updatedAt: string;
}

export interface SavedAnalysis {
  id: string;
  title: string;
  modelType: ModelEngineType;
  analysisTab: AnalysisTabMode;
  harvardSolveFor: HarvardSolveFor;
  // Period metadata (Daily, Monthly, Quarterly, Yearly, Custom + legacy)
  periodType: PeriodType;
  periodName: string; // e.g. "March 2026"
  periodDate: string; // YYYY-MM or YYYY-MM-DD
  periodEndDate?: string; // optional end date for Custom period
  periodCustomLabel?: string; // custom period label
  currency: CurrencyCode;
  createdAt: string;
  updatedAt: string;
  // Core inputs (null when empty in a new draft)
  fixedCosts: number | null;
  variableCostPerUnit: number | null;
  sellingPricePerUnit: number | null;
  expectedUnitsToSell: number | null;
  expectedMonthlyUnits: number | null;
  monthlySalesRevenue: number | null;
  targetProfit: number | null;
  // Unlimited named cost sub-items for Fixed Cost (FC) & Variable Cost (VC)
  useItemizedFixed: boolean;
  useItemizedVariable: boolean;
  fixedCostItems: CostLineItem[];
  variableCostItems: CostLineItem[];
  useItemizedHarvard?: boolean;
  harvardFixedItems?: HarvardCostItem[];
  harvardVariableItems?: HarvardCostItem[];
  // Chart / Table Settings (Start =, Step =)
  tableStart: number | null;
  tableStep: number | null;
  pointsEachSide: number;
  notes: string;
  savedComparison?: SavedScenarioComparison | null;
}

export interface BreakEvenTableRow {
  index: number;
  units: number;
  fixedCosts: number;
  variableCosts: number;
  totalCosts: number;
  totalRevenue: number;
  profit: number;
  isBreakEvenRow: boolean;
}

export interface EvaluatedAnalysis {
  modelType: ModelEngineType;
  analysisTab: AnalysisTabMode;
  hasFixedInput: boolean;
  hasVariableInput: boolean;
  hasSellingPrice: boolean;
  hasCoreInputs: boolean;
  hasChartInputs: boolean;
  hasScenarioVolume: boolean;
  effectiveFixedCosts: number;
  effectiveVariableCost: number;
  sellingPrice: number;
  contributionMargin: number;
  isViable: boolean;
  expectedUnits: number;
  effectiveMonthlyUnits: number;
  totalRevenue: number;
  totalVariableCost: number;
  totalCosts: number;
  netProfit: number;
  breakEvenUnits: number | null;
  breakEvenExactUnits: number | null;
  breakEvenRevenue: number | null;
  targetProfitUnits: number | null;
  targetProfitSales: number | null;
  marginOfSafetyUnits: number | null;
  marginOfSafetyRatio: number | null;
  salesStatus: 'above' | 'at' | 'below' | null;
  monthsToBreakEven: number | null;
  effectiveTableStart: number;
  effectiveTableStep: number;
  tableRows: BreakEvenTableRow[];
  t5HorizontalColumns: {
    colIndex: number;
    volume: number;
    revenue: number;
    cost: number;
    profit: number;
  }[];
  harvardSummary6: {
    unitsRequired: number;
    dollarSalesRequired: number;
    variableCostsPerUnit: number;
    totalVariableCosts: number;
    totalFixedCosts: number;
    monthsToBreakEven: number | null;
  } | null;
}

export interface CombinedPeriodsSummary {
  periodCount: number;
  totalFixedCosts: number;
  totalVariableCosts: number;
  totalCosts: number;
  totalRevenue: number;
  netProfit: number;
  totalUnits: number;
  weightedUnitPrice: number | null;
  weightedVariableCost: number | null;
  weightedContributionMargin: number | null;
  combinedBreakEvenUnits: number | null;
  combinedBreakEvenRevenue: number | null;
  combinedMarginOfSafetyRatio: number | null;
}

export interface MultiProductRowInput {
  id: string;
  name: string;
  sellingPrice: number | null;
  variableCost: number | null;
  mixPct: number | null;
}

export interface MultiProductResultProduct {
  id: string;
  name: string;
  sellingPrice: number;
  variableCost: number;
  unitCm: number;
  mixPct: number;
  mixRatio: number;
  bepUnits: number;
  bepUnitsCeil: number;
  bepSales: number;
}

export interface MultiProductResultsSnapshot {
  wacm: number;
  bepTotalUnits: number;
  bepTotalUnitsCeil: number;
  totalBreakEvenSales: number;
  totalMixPct: number;
  products: MultiProductResultProduct[];
  unitsSumCheckPassed: boolean;
  salesSumCheckPassed: boolean;
}

export interface SavedMultiProductAnalysis {
  id: string;
  name: string;
  date: string;
  currency: CurrencyCode;
  fixedCosts: number | null;
  products: MultiProductRowInput[];
  results: MultiProductResultsSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface MultiProductAssistantContext {
  id: string | null;
  name: string;
  date: string;
  currency: CurrencyCode;
  fixedCosts: number | null;
  products: {
    name: string;
    sellingPrice: number | null;
    variableCost: number | null;
    mixPct: number | null;
    unitCm: number | null;
  }[];
  mixTotalPct: number;
  isValid: boolean;
  validationReason: string | null;
  results: MultiProductResultsSnapshot | null;
}

