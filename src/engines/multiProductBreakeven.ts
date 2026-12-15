import {
  MultiProductResultProduct,
  MultiProductResultsSnapshot,
  MultiProductRowInput,
  SavedMultiProductAnalysis,
} from './analysisTypes';
import { CURRENCY_CONFIG, CurrencyCode, Language } from '../utils/formatters';

export type MultiProductValidationCode =
  | 'ok'
  | 'missing_fc'
  | 'negative_value'
  | 'too_few_products'
  | 'incomplete_product'
  | 'non_positive_cm'
  | 'invalid_mix_total'
  | 'non_positive_wacm';

export interface MultiProductRowValidation {
  id: string;
  unitCm: number | null;
  hasNegative: boolean;
  isIncomplete: boolean;
  hasInvalidMargin: boolean;
}

export interface MultiProductValidationSummary {
  isValid: boolean;
  blockingCode: MultiProductValidationCode;
  hasAnyInput: boolean;
  hasFc: boolean;
  hasNegativeFc: boolean;
  mixTotalPct: number;
  mixTotalValid: boolean;
  rows: MultiProductRowValidation[];
}

export type MultiProductEvaluationOutcome =
  | {
      status: 'blocked';
      validation: MultiProductValidationSummary;
      results: null;
      integrityError: false;
    }
  | {
      status: 'integrity_failed';
      validation: MultiProductValidationSummary;
      results: MultiProductResultsSnapshot;
      integrityError: true;
    }
  | {
      status: 'valid';
      validation: MultiProductValidationSummary;
      results: MultiProductResultsSnapshot;
      integrityError: false;
    };

const ALLOWED_CURRENCIES: CurrencyCode[] = ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'];
const MIX_TOLERANCE = 0.01 + 1e-9;

let rowCounter = 0;

export function createEmptyMultiProductRow(): MultiProductRowInput {
  rowCounter += 1;
  return {
    id: `mp-row-${Date.now()}-${rowCounter}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    sellingPrice: null,
    variableCost: null,
    mixPct: null,
  };
}

export function createEmptyMultiProductBasket(
  currency: CurrencyCode = 'EGP',
): {
  id: string | null;
  name: string;
  date: string;
  currency: CurrencyCode;
  fixedCosts: number | null;
  products: MultiProductRowInput[];
} {
  return {
    id: null,
    name: '',
    date: '',
    currency: ALLOWED_CURRENCIES.includes(currency) ? currency : 'EGP',
    fixedCosts: null,
    products: [createEmptyMultiProductRow(), createEmptyMultiProductRow()],
  };
}

export function cloneMultiProductRows(
  rows: MultiProductRowInput[],
): MultiProductRowInput[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    sellingPrice: row.sellingPrice,
    variableCost: row.variableCost,
    mixPct: row.mixPct,
  }));
}

export function formatMultiProductDecimal(
  value: number,
  decimals = 2,
): string {
  if (!Number.isFinite(value)) return '—';
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(normalized);
}

export function formatMultiProductCurrency(
  value: number,
  currency: CurrencyCode,
): string {
  if (!Number.isFinite(value)) return '—';
  const sym = CURRENCY_CONFIG[currency]?.symbol.trim() || currency;
  return `${formatMultiProductDecimal(value, 2)} ${sym}`;
}

export function formatMultiProductPercent(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(2));
  return `${rounded}%`;
}

export function ceilBreakEvenUnits(exactUnits: number): number {
  if (!Number.isFinite(exactUnits) || exactUnits <= 0) return 0;
  return Math.ceil(exactUnits - 1e-9);
}

export function formatWholeUnitsCount(ceilUnits: number): string {
  if (!Number.isFinite(ceilUnits)) return '0';
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(ceilUnits);
}

export function computeMixTotalPct(products: MultiProductRowInput[]): number {
  let sum = 0;
  for (const p of products) {
    if (typeof p.mixPct === 'number' && Number.isFinite(p.mixPct)) {
      sum += p.mixPct;
    }
  }
  return sum;
}

export function distributeMixRemainder(
  products: MultiProductRowInput[],
  targetProductId: string,
): MultiProductRowInput[] {
  if (!products.some((p) => p.id === targetProductId)) return products;
  let othersSum = 0;
  for (const p of products) {
    if (p.id === targetProductId) continue;
    if (typeof p.mixPct === 'number' && Number.isFinite(p.mixPct)) {
      othersSum += p.mixPct;
    }
  }
  const remainder = Math.max(0, Number((100 - othersSum).toFixed(4)));
  return products.map((p) =>
    p.id === targetProductId ? { ...p, mixPct: remainder } : p,
  );
}

export function validateMultiProductInputs(
  fixedCosts: number | null,
  products: MultiProductRowInput[],
): MultiProductValidationSummary {
  const hasFc =
    typeof fixedCosts === 'number' && Number.isFinite(fixedCosts) && fixedCosts >= 0;
  const hasNegativeFc =
    typeof fixedCosts === 'number' && Number.isFinite(fixedCosts) && fixedCosts < 0;

  let anyRowTouched = false;
  let hasNegativeRow = false;
  let hasIncompleteRow = false;
  let hasInvalidMarginRow = false;

  const rowValidations: MultiProductRowValidation[] = products.map((row) => {
    const r = row.sellingPrice;
    const vc = row.variableCost;
    const mix = row.mixPct;
    const hasName = row.name.trim().length > 0;
    const hasR = typeof r === 'number' && Number.isFinite(r);
    const hasVc = typeof vc === 'number' && Number.isFinite(vc);
    const hasMix = typeof mix === 'number' && Number.isFinite(mix);

    if (hasName || hasR || hasVc || hasMix) {
      anyRowTouched = true;
    }

    const rowNeg =
      (hasR && r < 0) || (hasVc && vc < 0) || (hasMix && mix < 0);
    if (rowNeg) hasNegativeRow = true;

    const unitCm = hasR && hasVc ? r - vc : null;
    const invalidMargin = unitCm !== null && unitCm <= 0;
    if (invalidMargin) hasInvalidMarginRow = true;

    const incomplete = !hasName || !hasR || !hasVc || !hasMix;
    if (incomplete) hasIncompleteRow = true;

    return {
      id: row.id,
      unitCm,
      hasNegative: rowNeg,
      isIncomplete: incomplete,
      hasInvalidMargin: invalidMargin,
    };
  });

  const mixTotalPct = computeMixTotalPct(products);
  const mixTotalValid = Math.abs(mixTotalPct - 100) <= MIX_TOLERANCE;
  const hasAnyInput = fixedCosts !== null || anyRowTouched;

  let blockingCode: MultiProductValidationCode = 'ok';
  if (hasNegativeFc || hasNegativeRow) {
    blockingCode = 'negative_value';
  } else if (hasInvalidMarginRow) {
    blockingCode = 'non_positive_cm';
  } else if (!hasFc) {
    blockingCode = 'missing_fc';
  } else if (products.length < 2) {
    blockingCode = 'too_few_products';
  } else if (hasIncompleteRow) {
    blockingCode = 'incomplete_product';
  } else if (!mixTotalValid) {
    blockingCode = 'invalid_mix_total';
  } else {
    let wacm = 0;
    for (const row of products) {
      const cm = row.sellingPrice! - row.variableCost!;
      wacm += cm * (row.mixPct! / 100);
    }
    if (!Number.isFinite(wacm) || wacm <= 0) {
      blockingCode = 'non_positive_wacm';
    }
  }

  return {
    isValid: blockingCode === 'ok',
    blockingCode,
    hasAnyInput,
    hasFc,
    hasNegativeFc,
    mixTotalPct,
    mixTotalValid,
    rows: rowValidations,
  };
}

export function evaluateMultiProductBasket(
  fixedCosts: number | null,
  products: MultiProductRowInput[],
): MultiProductEvaluationOutcome {
  const validation = validateMultiProductInputs(fixedCosts, products);
  if (!validation.isValid || fixedCosts === null) {
    return {
      status: 'blocked',
      validation,
      results: null,
      integrityError: false,
    };
  }

  // Exact internal precision throughout — zero intermediate rounding
  let wacm = 0;
  for (const row of products) {
    const cm = row.sellingPrice! - row.variableCost!;
    const mixRatio = row.mixPct! / 100;
    wacm += cm * mixRatio;
  }

  if (!Number.isFinite(wacm) || wacm <= 0) {
    return {
      status: 'blocked',
      validation: {
        ...validation,
        isValid: false,
        blockingCode: 'non_positive_wacm',
      },
      results: null,
      integrityError: false,
    };
  }

  const bepTotalUnits = fixedCosts / wacm;
  const bepTotalUnitsCeil = ceilBreakEvenUnits(bepTotalUnits);

  const resultProducts: MultiProductResultProduct[] = products.map((row) => {
    const sellingPrice = row.sellingPrice!;
    const variableCost = row.variableCost!;
    const mixPct = row.mixPct!;
    const mixRatio = mixPct / 100;
    const unitCm = sellingPrice - variableCost;
    const bepUnits = bepTotalUnits * mixRatio;
    const bepUnitsCeil = ceilBreakEvenUnits(bepUnits);
    const bepSales = bepUnits * sellingPrice;
    return {
      id: row.id,
      name: row.name.trim(),
      sellingPrice,
      variableCost,
      unitCm,
      mixPct,
      mixRatio,
      bepUnits,
      bepUnitsCeil,
      bepSales,
    };
  });

  const sumBepUnits = resultProducts.reduce((acc, p) => acc + p.bepUnits, 0);
  const totalBreakEvenSales = resultProducts.reduce(
    (acc, p) => acc + p.bepSales,
    0,
  );
  const totalMixPct = resultProducts.reduce((acc, p) => acc + p.mixPct, 0);

  const unitsTolerance = Math.max(1e-6, Math.abs(bepTotalUnits) * 0.0002);
  const salesTolerance = Math.max(1e-6, Math.abs(totalBreakEvenSales) * 1e-9);

  const unitsSumCheckPassed =
    Number.isFinite(sumBepUnits) &&
    Number.isFinite(bepTotalUnits) &&
    Math.abs(sumBepUnits - bepTotalUnits) <= unitsTolerance;

  const salesSumCheckPassed =
    Number.isFinite(totalBreakEvenSales) &&
    Math.abs(
      resultProducts.reduce((acc, p) => acc + p.bepSales, 0) -
        totalBreakEvenSales,
    ) <= salesTolerance;

  const results: MultiProductResultsSnapshot = {
    wacm,
    bepTotalUnits,
    bepTotalUnitsCeil,
    totalBreakEvenSales,
    totalMixPct,
    products: resultProducts,
    unitsSumCheckPassed,
    salesSumCheckPassed,
  };

  if (!unitsSumCheckPassed || !salesSumCheckPassed) {
    return {
      status: 'integrity_failed',
      validation,
      results,
      integrityError: true,
    };
  }

  return {
    status: 'valid',
    validation,
    results,
    integrityError: false,
  };
}

export function buildMultiProductInterpretation(
  results: MultiProductResultsSnapshot,
  fixedCosts: number,
  currency: CurrencyCode,
  language: Language,
): string {
  const fcStr = formatMultiProductCurrency(fixedCosts, currency);
  const wacmStr = formatMultiProductCurrency(results.wacm, currency);
  const totalUnitsExact = formatMultiProductDecimal(results.bepTotalUnits, 2);
  const totalUnitsCeil = formatWholeUnitsCount(results.bepTotalUnitsCeil);
  const totalSalesStr = formatMultiProductCurrency(
    results.totalBreakEvenSales,
    currency,
  );

  if (language === 'ar') {
    const breakdown = results.products
      .map(
        (p) =>
          `${p.name}: ${formatMultiProductDecimal(p.bepUnits, 2)} (وحدة ${formatWholeUnitsCount(p.bepUnitsCeil)}) بقيمة ${formatMultiProductCurrency(p.bepSales, currency)} (${formatMultiProductPercent(p.mixPct)})`,
      )
      .join('، و');
    return `لتغطية التكاليف الثابتة البالغة ${fcStr} بمتوسط هامش مساهمة مرجح ${wacmStr} لكل وحدة، تحتاج السلة إلى بيع إجمالي ${totalUnitsExact} (وحدة ${totalUnitsCeil}) بمبيعات تعادل إجمالية قدرها ${totalSalesStr}. التوزيع حسب مزيج الوحدات: ${breakdown}.`;
  }

  if (language === 'de') {
    const breakdown = results.products
      .map(
        (p) =>
          `${p.name}: ${formatMultiProductDecimal(p.bepUnits, 2)} (${formatWholeUnitsCount(p.bepUnitsCeil)} Einheiten) mit ${formatMultiProductCurrency(p.bepSales, currency)} Umsatz (${formatMultiProductPercent(p.mixPct)})`,
      )
      .join(', ');
    return `Um Fixkosten von ${fcStr} bei einem gewichteten Stückdeckungsbeitrag (WACM) von ${wacmStr} zu decken, benötigt der Produktmix insgesamt ${totalUnitsExact} (${totalUnitsCeil} Einheiten) bzw. ${totalSalesStr} Break-Even-Umsatz. Aufschlüsselung nach Absatzmix: ${breakdown}.`;
  }

  const breakdown = results.products
    .map(
      (p) =>
        `${p.name}: ${formatMultiProductDecimal(p.bepUnits, 2)} (${formatWholeUnitsCount(p.bepUnitsCeil)} units) generating ${formatMultiProductCurrency(p.bepSales, currency)} (${formatMultiProductPercent(p.mixPct)})`,
    )
    .join('; ');
  return `To cover fixed costs of ${fcStr} at a weighted average contribution margin (WACM) of ${wacmStr} per unit, the basket must reach ${totalUnitsExact} (${totalUnitsCeil} units) in total volume and ${totalSalesStr} in total break-even sales. Product breakdown: ${breakdown}.`;
}

function clampNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return null;
  return n;
}

export function normalizeMultiProductRecord(
  raw: unknown,
): SavedMultiProductAnalysis | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 128)
      : '';
  if (!id) return null;

  const currency: CurrencyCode =
    typeof obj.currency === 'string' &&
    ALLOWED_CURRENCIES.includes(obj.currency as CurrencyCode)
      ? (obj.currency as CurrencyCode)
      : 'EGP';

  const fixedCosts = clampNullableNumber(obj.fixedCosts);
  const rawProducts = Array.isArray(obj.products) ? obj.products : [];
  const products: MultiProductRowInput[] = rawProducts
    .slice(0, 50)
    .map((item, idx) => {
      const p = (item && typeof item === 'object' ? item : {}) as Record<
        string,
        unknown
      >;
      return {
        id:
          typeof p.id === 'string' && p.id.trim()
            ? p.id.trim().slice(0, 64)
            : `mp-row-${idx + 1}`,
        name: typeof p.name === 'string' ? p.name.slice(0, 120) : '',
        sellingPrice: clampNullableNumber(p.sellingPrice),
        variableCost: clampNullableNumber(p.variableCost),
        mixPct: clampNullableNumber(p.mixPct),
      };
    });

  while (products.length < 2) {
    products.push(createEmptyMultiProductRow());
  }

  const now = new Date().toISOString();
  const outcome = evaluateMultiProductBasket(fixedCosts, products);

  return {
    id,
    name: typeof obj.name === 'string' ? obj.name.slice(0, 140) : '',
    date: typeof obj.date === 'string' ? obj.date.slice(0, 32) : '',
    currency,
    fixedCosts,
    products,
    results: outcome.status === 'valid' ? outcome.results : null,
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
