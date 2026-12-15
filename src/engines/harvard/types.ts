export type HarvardSolveFor = 'breakeven' | 'target_profit';

export interface HarvardCostItem {
  id: string;
  label: string;
  amount: number;
}

export interface HarvardModel {
  productName: string;
  solveFor: HarvardSolveFor;
  fixedCosts: HarvardCostItem[];
  variableCosts: HarvardCostItem[];
  unitPrice: number;
  expectedSalesPerMonth: number;
  targetProfit: number;
  notes: string;
}

export interface HarvardTableRow {
  rowIndex: number; // 0..20 (10 is the break-even / target midpoint)
  units: number;
  totalFixedCosts: number;
  totalVariableCosts: number;
  totalSalesRevenues: number;
  isMidpoint: boolean;
}

export interface HarvardSummaryMetrics {
  unitsRequired: number;
  dollarSalesRequired: number;
  variableCostsPerUnit: number;
  totalVariableCosts: number;
  totalFixedCosts: number;
  monthsToBreakEven: number | null;
}

export interface HarvardResult {
  totalFixedCosts: number;
  variableCostsPerUnit: number;
  unitContributionMargin: number;
  isViable: boolean;
  exactUnitsRequired: number | null;
  summary: HarvardSummaryMetrics | null;
  tableRows: HarvardTableRow[];
}
