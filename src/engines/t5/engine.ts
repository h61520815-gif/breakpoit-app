import { T5Model, T5Result, T5TableColumn } from './types';

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Pure T5-1 Breakeven Analysis calculation engine.
 * Preserves:
 * - Core BEP = FC / (R - VC)
 * - Scenario Volume check: Total Revenue, Total Variable Cost, Total Cost, Profit
 * - Target Profit BEP = (FC + Target Profit) / (R - VC)
 * - Horizontal 4-row x 12-column table using Start + Step (12 points: i = 0..11)
 */
export function calculateT5(model: T5Model): T5Result {
  const fixedCost = nonNeg(model.fixedCost);
  const revenuePerUnit = nonNeg(model.revenuePerUnit);
  const variableCostPerUnit = nonNeg(model.variableCostPerUnit);
  const scenarioVolume = nonNeg(model.scenarioVolume);
  const targetProfit = Number.isFinite(model.targetProfit)
    ? Math.max(0, model.targetProfit)
    : 0;
  const chartStart = nonNeg(model.chartStart);
  const chartStep = Math.max(1, nonNeg(model.chartStep) || 200);

  const contributionMargin = revenuePerUnit - variableCostPerUnit;
  const isViable = contributionMargin > 0;

  const breakevenPoint = isViable ? fixedCost / contributionMargin : null;
  const breakevenWithProfit = isViable
    ? (fixedCost + targetProfit) / contributionMargin
    : null;

  const scenarioTotalRevenue = scenarioVolume * revenuePerUnit;
  const scenarioTotalVariableCost = scenarioVolume * variableCostPerUnit;
  const scenarioTotalCost = fixedCost + scenarioTotalVariableCost;
  const scenarioProfit = scenarioTotalRevenue - scenarioTotalCost;

  const columns: T5TableColumn[] = [];
  for (let i = 0; i < 12; i++) {
    const volume = chartStart + chartStep * i;
    const revenue = volume * revenuePerUnit;
    const cost = fixedCost + volume * variableCostPerUnit;
    const profit = revenue - cost;
    columns.push({
      colIndex: i,
      volume,
      revenue,
      cost,
      profit,
    });
  }

  return {
    fixedCost,
    revenuePerUnit,
    variableCostPerUnit,
    contributionMargin,
    isViable,
    breakevenPoint,
    scenario: {
      volume: scenarioVolume,
      totalRevenue: scenarioTotalRevenue,
      totalVariableCost: scenarioTotalVariableCost,
      totalCost: scenarioTotalCost,
      profit: scenarioProfit,
    },
    targetProfit,
    breakevenWithProfit,
    columns,
  };
}
