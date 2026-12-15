export interface T5Model {
  fixedCost: number;
  revenuePerUnit: number;
  variableCostPerUnit: number;
  scenarioVolume: number;
  targetProfit: number;
  chartStart: number;
  chartStep: number;
}

export interface T5ScenarioResult {
  volume: number;
  totalRevenue: number;
  totalVariableCost: number;
  totalCost: number;
  profit: number;
}

export interface T5TableColumn {
  colIndex: number; // 0..15 (16 rows/columns)
  volume: number;
  revenue: number;
  cost: number;
  profit: number;
}

export interface T5Result {
  fixedCost: number;
  revenuePerUnit: number;
  variableCostPerUnit: number;
  contributionMargin: number;
  isViable: boolean;
  breakevenPoint: number | null;
  scenario: T5ScenarioResult;
  targetProfit: number;
  breakevenWithProfit: number | null;
  columns: T5TableColumn[];
}
