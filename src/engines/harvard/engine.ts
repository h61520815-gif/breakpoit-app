import {
  HarvardModel,
  HarvardResult,
  HarvardTableRow,
} from './types';

function nonNeg(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Pure Harvard Business School (HBS Toolkit) Break-Even calculation engine.
 * Preserves:
 * - Itemized Fixed Costs (up to 8 lines) and Variable Costs per Unit (up to 8 lines)
 * - Unit Contribution Margin = Unit Price - Variable Costs/Unit
 * - Exact 6 summary metrics in original order:
 *   1. Units Required for Break-Even (rounded whole units, e.g., 10,833)
 *   2. Dollar Sales Required for Break-Even (exactUnits * unitPrice = $162,500.00)
 *   3. Variable Costs Per Unit ($3.00)
 *   4. Total Variable Costs (unitsRequired * variableCostsPerUnit = $32,499.00)
 *   5. Total Fixed Costs ($130,000.00)
 *   6. Months to Break-Even (exactUnits / expectedSalesPerMonth = 9.0)
 * - 21-row vertical sensitivity table centered at row 11 (index 10) with 10 steps on each side
 */
export function calculateHarvard(model: HarvardModel): HarvardResult {
  const totalFixedCosts = model.fixedCosts.reduce(
    (sum, item) => sum + nonNeg(item.amount),
    0,
  );
  const variableCostsPerUnit = model.variableCosts.reduce(
    (sum, item) => sum + nonNeg(item.amount),
    0,
  );
  const unitPrice = nonNeg(model.unitPrice);
  const expectedSalesPerMonth = nonNeg(model.expectedSalesPerMonth);
  const targetProfit =
    model.solveFor === 'target_profit' ? nonNeg(model.targetProfit) : 0;

  const unitContributionMargin = unitPrice - variableCostsPerUnit;
  const isViable = unitContributionMargin > 0;

  if (!isViable) {
    return {
      totalFixedCosts,
      variableCostsPerUnit,
      unitContributionMargin,
      isViable: false,
      exactUnitsRequired: null,
      summary: null,
      tableRows: [],
    };
  }

  const numerator = totalFixedCosts + targetProfit;
  const exactUnitsRequired = numerator / unitContributionMargin;
  const unitsRequired = Math.round(exactUnitsRequired);
  const dollarSalesRequired = exactUnitsRequired * unitPrice;
  const totalVariableCosts = unitsRequired * variableCostsPerUnit;
  const monthsToBreakEven =
    expectedSalesPerMonth > 0
      ? exactUnitsRequired / expectedSalesPerMonth
      : null;

  // 21-row sensitivity table: 10 steps below and 10 steps above the midpoint (row index 10)
  const tableRows: HarvardTableRow[] = [];
  const step = exactUnitsRequired / 10;

  for (let i = 0; i <= 20; i++) {
    const rawUnits = i === 10 ? unitsRequired : step * i;
    const displayUnits = i === 10 ? unitsRequired : Math.round(rawUnits);
    // Use exact row units for i != 10 when matching HBS display ($3,250 / $16,250 at row 1),
    // and integer unitsRequired at midpoint i === 10 ($32,499 / $162,495 or exact)
    const calcUnits = i === 10 ? unitsRequired : rawUnits;
    tableRows.push({
      rowIndex: i,
      units: displayUnits,
      totalFixedCosts,
      totalVariableCosts: Math.round(calcUnits * variableCostsPerUnit),
      totalSalesRevenues: Math.round(calcUnits * unitPrice),
      isMidpoint: i === 10,
    });
  }

  return {
    totalFixedCosts,
    variableCostsPerUnit,
    unitContributionMargin,
    isViable: true,
    exactUnitsRequired,
    summary: {
      unitsRequired,
      dollarSalesRequired,
      variableCostsPerUnit,
      totalVariableCosts,
      totalFixedCosts,
      monthsToBreakEven,
    },
    tableRows,
  };
}
