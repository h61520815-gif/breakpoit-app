import { EvaluatedAnalysis, SavedAnalysis } from './analysisTypes';

export type MosZone = 'danger' | 'caution' | 'safe';

export interface MosGaugeResult {
  visible: boolean;
  hasQ: boolean;
  isQZero: boolean;
  qValue: number | null;
  mosPct: number | null;
  barPct: number;
  zone: MosZone | null;
  expectedSales: number | null;
  breakEvenSales: number | null;
  shortfallAmount: number | null;
}

export type AdvisorStatus =
  | 'non_viable'
  | 'no_q'
  | 'loss_zero_q'
  | 'loss'
  | 'breakeven_exact'
  | 'profit';

export interface SmartAdvisorResult {
  status: AdvisorStatus;
  cm: number;
  cmRatioPct: number | null;
  sellingPrice: number;
  variableCost: number;
  fixedCosts: number;
  qValue: number | null;
  breakEvenUnits: number | null;
  suggestedPrice: number | null;
  priceIncreaseAmount: number | null;
  priceIncreasePct: number | null;
  fixedCostReduction: number | null;
  fixedCostReductionPct: number | null;
  newFixedCosts: number | null;
  additionalUnitsNeeded: number | null;
  profitPerExtra100Units: number | null;
}

export interface WhatIfSimulationInputs {
  sellingPrice: number | null;
  variableCost: number | null;
  fixedCosts: number | null;
}

export interface SimulationSideMetrics {
  sellingPrice: number;
  variableCost: number;
  fixedCosts: number;
  cm: number;
  isViable: boolean;
  breakEvenUnits: number | null;
  breakEvenSales: number | null;
  revenue: number | null;
  totalVariableCost: number | null;
  totalCosts: number | null;
  profitLoss: number | null;
  mosPct: number | null;
}

export interface WhatIfSimulationResult {
  isActive: boolean;
  hasQ: boolean;
  isQZero: boolean;
  qValue: number | null;
  original: SimulationSideMetrics;
  simulated: SimulationSideMetrics;
  simulatedGauge: MosGaugeResult;
  simulatedAdvisor: SmartAdvisorResult;
}

function cleanFloat(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Number(val.toFixed(6));
}

export function resolveSharedUnitsQ(analysis: SavedAnalysis): number | null {
  const raw = analysis.expectedUnitsToSell ?? analysis.expectedMonthlyUnits ?? null;
  if (raw === null || raw === undefined || !Number.isFinite(raw) || raw < 0) {
    return null;
  }
  return raw;
}

export function computeMosGauge(params: {
  fixedCosts: number;
  sellingPrice: number;
  variableCost: number;
  qValue: number | null;
}): MosGaugeResult {
  const { fixedCosts, sellingPrice, variableCost, qValue } = params;
  const cm = cleanFloat(sellingPrice - variableCost);

  if (!(sellingPrice > 0 && cm > 0)) {
    return {
      visible: false,
      hasQ: qValue !== null,
      isQZero: qValue === 0,
      qValue,
      mosPct: null,
      barPct: 0,
      zone: null,
      expectedSales: null,
      breakEvenSales: null,
      shortfallAmount: null,
    };
  }

  const bepUnits = fixedCosts / cm;
  const bepSales = bepUnits * sellingPrice;

  if (qValue === null) {
    return {
      visible: true,
      hasQ: false,
      isQZero: false,
      qValue: null,
      mosPct: null,
      barPct: 0,
      zone: null,
      expectedSales: null,
      breakEvenSales: bepSales,
      shortfallAmount: null,
    };
  }

  if (qValue === 0) {
    return {
      visible: true,
      hasQ: true,
      isQZero: true,
      qValue: 0,
      mosPct: null,
      barPct: 0,
      zone: 'danger',
      expectedSales: 0,
      breakEvenSales: bepSales,
      shortfallAmount: bepSales > 0 ? bepSales : null,
    };
  }

  const expectedSales = qValue * sellingPrice;
  const rawMosPct =
    expectedSales > 0 ? ((expectedSales - bepSales) / expectedSales) * 100 : null;
  const mosPct =
    rawMosPct !== null && Math.abs(rawMosPct) < 0.005 ? 0 : rawMosPct;

  let zone: MosZone = 'danger';
  if (mosPct !== null) {
    if (mosPct > 30) {
      zone = 'safe';
    } else if (mosPct >= 15) {
      zone = 'caution';
    } else {
      zone = 'danger';
    }
  }

  const barPct = mosPct !== null ? Math.max(0, Math.min(100, mosPct)) : 0;
  const shortfallAmount =
    expectedSales < bepSales - 0.004 ? bepSales - expectedSales : null;

  return {
    visible: true,
    hasQ: true,
    isQZero: false,
    qValue,
    mosPct,
    barPct,
    zone,
    expectedSales,
    breakEvenSales: bepSales,
    shortfallAmount,
  };
}

export function computeSmartAdvisor(params: {
  fixedCosts: number;
  sellingPrice: number;
  variableCost: number;
  qValue: number | null;
}): SmartAdvisorResult {
  const { fixedCosts, sellingPrice, variableCost, qValue } = params;
  const cm = cleanFloat(sellingPrice - variableCost);
  const cmRatioPct = sellingPrice > 0 ? (cm / sellingPrice) * 100 : null;

  if (!(sellingPrice > 0 && cm > 0)) {
    return {
      status: 'non_viable',
      cm,
      cmRatioPct,
      sellingPrice,
      variableCost,
      fixedCosts,
      qValue,
      breakEvenUnits: null,
      suggestedPrice: null,
      priceIncreaseAmount: null,
      priceIncreasePct: null,
      fixedCostReduction: null,
      fixedCostReductionPct: null,
      newFixedCosts: null,
      additionalUnitsNeeded: null,
      profitPerExtra100Units: null,
    };
  }

  const bepUnits = fixedCosts / cm;

  if (qValue === null) {
    return {
      status: 'no_q',
      cm,
      cmRatioPct,
      sellingPrice,
      variableCost,
      fixedCosts,
      qValue: null,
      breakEvenUnits: bepUnits,
      suggestedPrice: null,
      priceIncreaseAmount: null,
      priceIncreasePct: null,
      fixedCostReduction: null,
      fixedCostReductionPct: null,
      newFixedCosts: null,
      additionalUnitsNeeded: null,
      profitPerExtra100Units: null,
    };
  }

  // Exactly at break-even (within tiny float tolerance)
  if (Math.abs(qValue - bepUnits) <= 0.004) {
    return {
      status: 'breakeven_exact',
      cm,
      cmRatioPct,
      sellingPrice,
      variableCost,
      fixedCosts,
      qValue,
      breakEvenUnits: bepUnits,
      suggestedPrice: null,
      priceIncreaseAmount: null,
      priceIncreasePct: null,
      fixedCostReduction: null,
      fixedCostReductionPct: null,
      newFixedCosts: null,
      additionalUnitsNeeded: 0,
      profitPerExtra100Units: 100 * cm,
    };
  }

  // Profit (Q > BEP)
  if (qValue > bepUnits) {
    return {
      status: 'profit',
      cm,
      cmRatioPct,
      sellingPrice,
      variableCost,
      fixedCosts,
      qValue,
      breakEvenUnits: bepUnits,
      suggestedPrice: null,
      priceIncreaseAmount: null,
      priceIncreasePct: null,
      fixedCostReduction: null,
      fixedCostReductionPct: null,
      newFixedCosts: null,
      additionalUnitsNeeded: 0,
      profitPerExtra100Units: 100 * cm,
    };
  }

  // Loss with Q = 0 (never divide FC / Q)
  if (qValue === 0) {
    const fixedCostReduction = fixedCosts;
    const fixedCostReductionPct = fixedCosts > 0 ? 100 : 0;
    return {
      status: 'loss_zero_q',
      cm,
      cmRatioPct,
      sellingPrice,
      variableCost,
      fixedCosts,
      qValue: 0,
      breakEvenUnits: bepUnits,
      suggestedPrice: null,
      priceIncreaseAmount: null,
      priceIncreasePct: null,
      fixedCostReduction,
      fixedCostReductionPct,
      newFixedCosts: 0,
      additionalUnitsNeeded: bepUnits,
      profitPerExtra100Units: null,
    };
  }

  // Loss with Q > 0
  const suggestedPrice = variableCost + fixedCosts / qValue;
  const priceIncreaseAmount = suggestedPrice - sellingPrice;
  const priceIncreasePct =
    sellingPrice > 0 ? (priceIncreaseAmount / sellingPrice) * 100 : null;

  const fixedCostReduction = Math.max(0, fixedCosts - qValue * cm);
  const fixedCostReductionPct =
    fixedCosts > 0 ? (fixedCostReduction / fixedCosts) * 100 : null;
  const newFixedCosts = Math.max(0, fixedCosts - fixedCostReduction);
  const additionalUnitsNeeded = Math.max(0, bepUnits - qValue);

  return {
    status: 'loss',
    cm,
    cmRatioPct,
    sellingPrice,
    variableCost,
    fixedCosts,
    qValue,
    breakEvenUnits: bepUnits,
    suggestedPrice,
    priceIncreaseAmount,
    priceIncreasePct,
    fixedCostReduction,
    fixedCostReductionPct,
    newFixedCosts,
    additionalUnitsNeeded,
    profitPerExtra100Units: null,
  };
}

function buildSideMetrics(params: {
  fixedCosts: number;
  sellingPrice: number;
  variableCost: number;
  qValue: number | null;
}): SimulationSideMetrics {
  const { fixedCosts, sellingPrice, variableCost, qValue } = params;
  const cm = cleanFloat(sellingPrice - variableCost);
  const isViable = sellingPrice > 0 && cm > 0;
  const breakEvenUnits = isViable ? fixedCosts / cm : null;
  const breakEvenSales =
    breakEvenUnits !== null ? breakEvenUnits * sellingPrice : null;

  const revenue = qValue !== null ? qValue * sellingPrice : null;
  const totalVariableCost = qValue !== null ? qValue * variableCost : null;
  const totalCosts =
    totalVariableCost !== null ? fixedCosts + totalVariableCost : null;
  const profitLoss =
    revenue !== null && totalCosts !== null ? revenue - totalCosts : null;

  let mosPct: number | null = null;
  if (
    isViable &&
    qValue !== null &&
    qValue > 0 &&
    revenue !== null &&
    revenue > 0 &&
    breakEvenSales !== null
  ) {
    const raw = ((revenue - breakEvenSales) / revenue) * 100;
    mosPct = Math.abs(raw) < 0.005 ? 0 : raw;
  }

  return {
    sellingPrice,
    variableCost,
    fixedCosts,
    cm,
    isViable,
    breakEvenUnits,
    breakEvenSales,
    revenue,
    totalVariableCost,
    totalCosts,
    profitLoss,
    mosPct,
  };
}

export function getDecimalCeiling(value: number, minCeiling = 100): number {
  if (!Number.isFinite(value) || value <= 0) return minCeiling;
  let ceiling = minCeiling;
  while (ceiling < value) {
    ceiling *= 10;
  }
  return ceiling;
}

export function computeWhatIfSimulation(params: {
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  deltas: WhatIfSimulationInputs;
}): WhatIfSimulationResult {
  const { analysis, evaluated, deltas } = params;
  const qValue = resolveSharedUnitsQ(analysis);

  const origR = evaluated.sellingPrice;
  const origVC = evaluated.effectiveVariableCost;
  const origFC = evaluated.effectiveFixedCosts;

  const simR =
    deltas.sellingPrice === null
      ? origR
      : Math.max(0, cleanFloat(deltas.sellingPrice));
  const simVC =
    deltas.variableCost === null
      ? origVC
      : Math.max(0, cleanFloat(deltas.variableCost));
  const simFC =
    deltas.fixedCosts === null
      ? origFC
      : Math.max(0, cleanFloat(deltas.fixedCosts));

  const isActive =
    (deltas.sellingPrice !== null && Math.abs(simR - origR) > 0.0001) ||
    (deltas.variableCost !== null && Math.abs(simVC - origVC) > 0.0001) ||
    (deltas.fixedCosts !== null && Math.abs(simFC - origFC) > 0.0001);

  const original = buildSideMetrics({
    fixedCosts: origFC,
    sellingPrice: origR,
    variableCost: origVC,
    qValue,
  });

  const simulated = buildSideMetrics({
    fixedCosts: simFC,
    sellingPrice: simR,
    variableCost: simVC,
    qValue,
  });

  const simulatedGauge = computeMosGauge({
    fixedCosts: simFC,
    sellingPrice: simR,
    variableCost: simVC,
    qValue,
  });

  const simulatedAdvisor = computeSmartAdvisor({
    fixedCosts: simFC,
    sellingPrice: simR,
    variableCost: simVC,
    qValue,
  });

  return {
    isActive,
    hasQ: qValue !== null,
    isQZero: qValue === 0,
    qValue,
    original,
    simulated,
    simulatedGauge,
    simulatedAdvisor,
  };
}
