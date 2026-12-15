import { CurrencyCode, Language, formatNumber } from '../utils/formatters';
import { EvaluatedAnalysis, SavedAnalysis } from './analysisTypes';
import {
  ceilWholeUnits,
  evaluateScenarioPlan,
  formatExactCurrency,
  formatUnitsWithCeil,
  getUnitWord,
} from './scenarioComparison';

export type AiQuickActionId =
  | 'explain_formulas'
  | 'financial_recommendations';

export function getAiQuickActionPrompt(
  action: AiQuickActionId,
  language: Language,
): string {
  if (action === 'explain_formulas') {
    return language === 'ar'
      ? 'اشرح خطوات الحل والقوانين'
      : language === 'de'
        ? 'Formeln & Rechenweg erklären'
        : 'Explain Formulas & Calculations';
  }
  return language === 'ar'
    ? 'توصيات وقرارات مالية'
    : language === 'de'
      ? 'Finanzempfehlungen & Maßnahmen'
      : 'Financial Recommendations';
}

export function detectAiQuickActionFromPrompt(
  promptText: string,
): AiQuickActionId | null {
  const norm = promptText.trim();
  if (!norm) return null;
  if (
    norm === 'اشرح خطوات الحل والقوانين' ||
    norm === 'Explain Formulas & Calculations' ||
    norm === 'Formeln & Rechenweg erklären'
  ) {
    return 'explain_formulas';
  }
  if (
    norm === 'توصيات وقرارات مالية' ||
    norm === 'Financial Recommendations' ||
    norm === 'Finanzempfehlungen & Maßnahmen'
  ) {
    return 'financial_recommendations';
  }
  return null;
}

export interface LinkedAnalysisSnapshot {
  fc: number | null;
  r: number | null;
  vc: number | null;
  q: number | null;
  monthlySales: number | null;
  targetProfit: number | null;
  analysisTab: 'required_units' | 'sales_evaluation';
  currency: CurrencyCode;
  hasCore: boolean;
}

export function extractLinkedAnalysisSnapshot(
  analysis: SavedAnalysis,
  evaluated: EvaluatedAnalysis,
  fallbackCurrency: CurrencyCode,
): LinkedAnalysisSnapshot {
  const fc = evaluated.hasFixedInput ? evaluated.effectiveFixedCosts : null;
  const r =
    analysis.sellingPricePerUnit !== null &&
    Number.isFinite(analysis.sellingPricePerUnit) &&
    analysis.sellingPricePerUnit >= 0
      ? analysis.sellingPricePerUnit
      : null;
  const vc = evaluated.hasVariableInput ? evaluated.effectiveVariableCost : null;
  const targetProfit =
    analysis.targetProfit !== null &&
    Number.isFinite(analysis.targetProfit) &&
    analysis.targetProfit > 0
      ? analysis.targetProfit
      : null;

  const analysisTab = evaluated.analysisTab;
  const rawUnits = analysis.expectedUnitsToSell;
  const rawMonthly = analysis.expectedMonthlyUnits;

  let q: number | null = null;
  let monthlySales: number | null = null;

  if (
    rawUnits !== null &&
    rawMonthly !== null &&
    Math.abs(rawUnits - rawMonthly) > 1e-6
  ) {
    q = Number.isFinite(rawUnits) && rawUnits >= 0 ? rawUnits : null;
    monthlySales =
      Number.isFinite(rawMonthly) && rawMonthly > 0 ? rawMonthly : null;
  } else {
    const shared = rawUnits ?? rawMonthly ?? null;
    if (shared !== null && Number.isFinite(shared) && shared >= 0) {
      q = shared;
      monthlySales =
        analysisTab === 'required_units' && shared > 0 ? shared : null;
    }
  }

  return {
    fc,
    r,
    vc,
    q,
    monthlySales,
    targetProfit,
    analysisTab,
    currency: analysis.currency || fallbackCurrency,
    hasCore: fc !== null && r !== null && vc !== null,
  };
}

function fmtHeaderValue(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return formatNumber(val, Number.isInteger(val) ? 0 : 2);
}

export function formatDataUsedLine(
  snap: LinkedAnalysisSnapshot,
  language: Language,
): string {
  const core = `FC = ${fmtHeaderValue(snap.fc)}, R = ${fmtHeaderValue(snap.r)}, VC = ${fmtHeaderValue(snap.vc)}, Q = ${fmtHeaderValue(snap.q)}`;
  const extras: string[] = [];
  if (snap.targetProfit !== null && snap.targetProfit > 0) {
    extras.push(
      language === 'ar'
        ? `الربح المستهدف = ${fmtHeaderValue(snap.targetProfit)}`
        : language === 'de'
          ? `Zielgewinn = ${fmtHeaderValue(snap.targetProfit)}`
          : `Target Profit = ${fmtHeaderValue(snap.targetProfit)}`,
    );
  }
  if (snap.monthlySales !== null && snap.monthlySales > 0) {
    extras.push(
      language === 'ar'
        ? `المبيعات الشهرية = ${fmtHeaderValue(snap.monthlySales)}`
        : language === 'de'
          ? `Monatsabsatz = ${fmtHeaderValue(snap.monthlySales)}`
          : `Monthly Sales = ${fmtHeaderValue(snap.monthlySales)}`,
    );
  }

  if (language === 'ar') {
    const tail = extras.length > 0 ? `، ${extras.join('، ')}` : '';
    return `البيانات المستخدمة: ${core}${tail}`;
  }
  if (language === 'de') {
    const tail = extras.length > 0 ? `, ${extras.join(', ')}` : '';
    return `Verwendete Daten: ${core}${tail}`;
  }
  const tail = extras.length > 0 ? `, ${extras.join(', ')}` : '';
  return `Data used: ${core}${tail}`;
}

function formatOpenAnalysisMissingMessage(
  language: Language,
  snap: LinkedAnalysisSnapshot,
): string {
  const missingNames: string[] = [];
  if (snap.fc === null) {
    missingNames.push(
      language === 'ar'
        ? 'التكاليف الثابتة (FC)'
        : language === 'de'
          ? 'Fixkosten (FC)'
          : 'Fixed Costs (FC)',
    );
  }
  if (snap.r === null) {
    missingNames.push(
      language === 'ar'
        ? 'سعر البيع للوحدة (R)'
        : language === 'de'
          ? 'Verkaufspreis je Einheit (R)'
          : 'Selling Price per Unit (R)',
    );
  }
  if (snap.vc === null) {
    missingNames.push(
      language === 'ar'
        ? 'التكلفة المتغيرة للوحدة (VC)'
        : language === 'de'
          ? 'Variable Stückkosten (VC)'
          : 'Variable Cost per Unit (VC)',
    );
  }

  const headerLine = formatDataUsedLine(snap, language);
  const missingJoined = missingNames.join(language === 'ar' ? '، ' : ', ');

  if (language === 'ar') {
    return `${headerLine}\n\nبيانات التحليل الحالية غير مكتملة. الحقول المطلوبة الناقصة: **${missingJoined}**. يرجى إدخالها أولاً لأتمكن من حساب القوانين والتوصيات بدقة دون افتراض أي أرقام.`;
  }
  if (language === 'de') {
    return `${headerLine}\n\nDie aktive Analyse ist unvollständig. Fehlende Pflichtfelder: **${missingJoined}**. Bitte geben Sie diese Werte zuerst ein.`;
  }
  return `${headerLine}\n\nThe open analysis is missing required inputs: **${missingJoined}**. Please enter these values first so I can calculate using your exact numbers without inventing data.`;
}

function fmtSignedCurrency(val: number, currency: CurrencyCode): string {
  return formatExactCurrency(val, currency, {
    accountingNegative: true,
    signed: false,
  });
}

function fmtDeltaCurrency(delta: number, currency: CurrencyCode): string {
  if (Math.abs(delta) < 0.005) return formatExactCurrency(0, currency);
  return formatExactCurrency(delta, currency, {
    accountingNegative: false,
    signed: true,
  });
}

function fmtDeltaUnits(delta: number, language: Language): string {
  const unitWord = getUnitWord(language);
  if (Math.abs(delta) < 0.005) return `0 ${unitWord}`;
  const sign = delta > 0 ? '+' : '-';
  return `${sign}${formatNumber(Math.abs(delta), 2)} ${unitWord}`;
}

export function buildFormulaExplanationReply(params: {
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  language: Language;
  currency: CurrencyCode;
}): string {
  const { analysis, evaluated, language, currency } = params;
  const snap = extractLinkedAnalysisSnapshot(analysis, evaluated, currency);
  const curr = snap.currency;
  const unitWord = getUnitWord(language);
  const dataUsedLine = formatDataUsedLine(snap, language);

  if (!snap.hasCore) {
    return formatOpenAnalysisMissingMessage(language, snap);
  }

  const fc = snap.fc!;
  const r = snap.r!;
  const vc = snap.vc!;
  const hasQ = snap.q !== null;
  const q = snap.q;
  const hasPositiveQ = q !== null && q > 0;

  // All calculations come strictly from the deterministic calculator engine
  const calc = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: r,
    variableCostPerUnit: vc,
    unitsSold: q,
  });

  const cm = calc.contributionMargin ?? r - vc;
  const cmRatioPct = calc.cmRatioPct;
  const isViable = calc.isViable;
  const bepExact = calc.breakEvenExact;
  const bepValue = calc.breakEvenValue;
  const revenue = calc.totalRevenue;
  const totalVar = calc.totalVariableCost;
  const totalCost = calc.totalCost;
  const netProfit = calc.netProfit;
  const mosUnits = calc.mosUnits;
  const mosPct = calc.mosPct;

  const targetUnitsExact =
    isViable && snap.targetProfit !== null && cm > 0
      ? (fc + snap.targetProfit) / cm
      : null;
  const monthsToBep =
    isViable &&
    bepExact !== null &&
    snap.monthlySales !== null &&
    snap.monthlySales > 0
      ? bepExact / snap.monthlySales
      : null;

  const fmtCellNum = (n: number) =>
    formatNumber(n, Number.isInteger(n) ? 0 : 2);
  const fcS = fmtCellNum(fc);
  const rS = fmtCellNum(r);
  const vcS = fmtCellNum(vc);
  const cmS = fmtCellNum(cm);
  const qS = hasQ ? fmtCellNum(q!) : '—';

  const missingQShort =
    language === 'ar'
      ? 'ناقص: عدد الوحدات (Q)'
      : language === 'de'
        ? 'Fehlt: Menge (Q)'
        : 'Missing: Q';

  const missingPositiveQShort =
    language === 'ar'
      ? 'يتطلب Q > 0'
      : language === 'de'
        ? 'Benötigt Q > 0'
        : 'Requires Q > 0';

  const notViableShort =
    language === 'ar'
      ? 'غير قابل للحساب (R ≤ VC)'
      : language === 'de'
        ? 'Nicht berechenbar (R ≤ VC)'
        : 'N/A (R ≤ VC)';

  const needPositiveRShort =
    language === 'ar'
      ? 'يتطلب R > 0'
      : language === 'de'
        ? 'Benötigt R > 0'
        : 'Requires R > 0';

  const headers =
    language === 'ar'
      ? { eq: 'المعادلة', sub: 'التعويض', res: 'النتيجة' }
      : language === 'de'
        ? { eq: 'Formel', sub: 'Einsetzen', res: 'Ergebnis' }
        : { eq: 'Equation', sub: 'Substitution', res: 'Result' };

  interface FormulaCardSpec {
    title: string;
    eq: string;
    sub: string;
    res: string;
  }

  const cards: FormulaCardSpec[] = [];

  // 1. CM = R - VC
  cards.push({
    title:
      language === 'ar'
        ? '1. هامش المساهمة (CM)'
        : language === 'de'
          ? '1. Deckungsbeitrag (CM)'
          : '1. Contribution Margin (CM)',
    eq: 'CM = R - VC',
    sub: `${rS} - ${vcS} = ${cmS}`,
    res: formatExactCurrency(cm, curr, { accountingNegative: true }),
  });

  // 2. CM Ratio = (CM over R) x 100
  cards.push({
    title:
      language === 'ar'
        ? '2. نسبة هامش المساهمة (CM Ratio)'
        : language === 'de'
          ? '2. Deckungsbeitragsquote (CM Ratio)'
          : '2. Contribution Margin Ratio (CM Ratio)',
    eq: 'CM Ratio = ([[frac:CM|R]]) × 100',
    sub:
      r > 0 && cmRatioPct !== null
        ? `([[frac:${cmS}|${rS}]]) × 100 = ${formatNumber(cmRatioPct, 1)}%`
        : needPositiveRShort,
    res: cmRatioPct !== null ? `${formatNumber(cmRatioPct, 1)}%` : needPositiveRShort,
  });

  // 3. BEP Units = FC over CM
  cards.push({
    title:
      language === 'ar'
        ? '3. نقطة التعادل بالوحدات (BEP Units)'
        : language === 'de'
          ? '3. Break-Even-Menge (BEP Units)'
          : '3. Break-Even Units (BEP Units)',
    eq: 'BEP Units = [[frac:FC|CM]]',
    sub: isViable
      ? `[[frac:${fcS}|${cmS}]] = ${fmtCellNum(bepExact!)}`
      : notViableShort,
    res: isViable ? formatUnitsWithCeil(bepExact!, language) : notViableShort,
  });

  // 4. BEP Value = BEP Units x R
  cards.push({
    title:
      language === 'ar'
        ? '4. قيمة مبيعات التعادل (BEP Value)'
        : language === 'de'
          ? '4. Break-Even-Umsatz (BEP Value)'
          : '4. Break-Even Value (BEP Value)',
    eq: 'BEP Value = BEP Units × R',
    sub: isViable
      ? `${fmtCellNum(bepExact!)} × ${rS} = ${fmtCellNum(bepValue!)}`
      : notViableShort,
    res: isViable ? formatExactCurrency(bepValue!, curr) : notViableShort,
  });

  // 5. Revenue = Q x R
  cards.push({
    title:
      language === 'ar'
        ? '5. إجمالي الإيرادات (Revenue)'
        : language === 'de'
          ? '5. Gesamtumsatz (Revenue)'
          : '5. Revenue',
    eq: 'Revenue = Q × R',
    sub:
      hasQ && revenue !== null
        ? `${qS} × ${rS} = ${fmtCellNum(revenue)}`
        : missingQShort,
    res:
      hasQ && revenue !== null
        ? formatExactCurrency(revenue, curr)
        : missingQShort,
  });

  // 6. Total Variable Cost = Q x VC
  cards.push({
    title:
      language === 'ar'
        ? '6. إجمالي التكاليف المتغيرة (Total Variable Cost)'
        : language === 'de'
          ? '6. Gesamte variable Kosten (Total Variable Cost)'
          : '6. Total Variable Cost',
    eq: 'Total Variable Cost = Q × VC',
    sub:
      hasQ && totalVar !== null
        ? `${qS} × ${vcS} = ${fmtCellNum(totalVar)}`
        : missingQShort,
    res:
      hasQ && totalVar !== null
        ? formatExactCurrency(totalVar, curr)
        : missingQShort,
  });

  // 7. Total Cost = FC + (Q x VC)
  cards.push({
    title:
      language === 'ar'
        ? '7. إجمالي التكاليف (Total Cost)'
        : language === 'de'
          ? '7. Gesamtkosten (Total Cost)'
          : '7. Total Cost',
    eq: 'Total Cost = FC + (Q × VC)',
    sub:
      hasQ && totalCost !== null
        ? `${fcS} + (${qS} × ${vcS}) = ${fmtCellNum(totalCost)}`
        : missingQShort,
    res:
      hasQ && totalCost !== null
        ? formatExactCurrency(totalCost, curr)
        : missingQShort,
  });

  // 8. Net Profit/Loss = Total Revenue - Total Cost
  const isLoss = netProfit !== null && netProfit < -0.004;
  cards.push({
    title:
      language === 'ar'
        ? isLoss
          ? '8. صافي الخسارة (Net Loss)'
          : '8. صافي الربح أو الخسارة (Net Profit/Loss)'
        : language === 'de'
          ? '8. Nettogewinn / -verlust (Net Profit/Loss)'
          : '8. Net Profit/Loss',
    eq: 'Net Profit/Loss = Total Revenue - Total Cost',
    sub:
      hasQ && revenue !== null && totalCost !== null && netProfit !== null
        ? `${fmtCellNum(revenue)} - ${fmtCellNum(totalCost)} = ${fmtCellNum(netProfit)}`
        : missingQShort,
    res:
      hasQ && netProfit !== null
        ? fmtSignedCurrency(netProfit, curr)
        : missingQShort,
  });

  // 9. MOS Units = Q - BEP Units
  cards.push({
    title:
      language === 'ar'
        ? '9. هامش الأمان بالوحدات (MOS Units)'
        : language === 'de'
          ? '9. Sicherheitsmarge (MOS Units)'
          : '9. Margin of Safety (MOS Units)',
    eq: 'MOS Units = Q - BEP Units',
    sub: !isViable
      ? notViableShort
      : !hasQ
        ? missingQShort
        : !hasPositiveQ || mosUnits === null
          ? missingPositiveQShort
          : `${qS} - ${fmtCellNum(bepExact!)} = ${fmtCellNum(mosUnits)}`,
    res: !isViable
      ? notViableShort
      : !hasQ
        ? missingQShort
        : mosUnits !== null
          ? `${fmtCellNum(mosUnits)} ${unitWord}`
          : missingPositiveQShort,
  });

  // 10. MOS % = ((Q - BEP Units) over Q) x 100
  cards.push({
    title:
      language === 'ar'
        ? '10. نسبة هامش الأمان (MOS %)'
        : language === 'de'
          ? '10. Sicherheitsmarge in % (MOS %)'
          : '10. Margin of Safety % (MOS %)',
    eq: 'MOS % = ([[frac:Q - BEP Units|Q]]) × 100',
    sub: !isViable
      ? notViableShort
      : !hasQ
        ? missingQShort
        : !hasPositiveQ || mosPct === null
          ? missingPositiveQShort
          : `([[frac:${qS} - ${fmtCellNum(bepExact!)}|${qS}]]) × 100 = ${formatNumber(mosPct, 1)}%`,
    res: !isViable
      ? notViableShort
      : !hasQ
        ? missingQShort
        : mosPct !== null
          ? `${formatNumber(mosPct, 1)}%`
          : missingPositiveQShort,
  });

  // 11. Target Units = (FC + Target Profit) over CM (only when Target Profit exists)
  if (snap.targetProfit !== null && snap.targetProfit > 0) {
    const idxNum = cards.length + 1;
    cards.push({
      title:
        language === 'ar'
          ? `${idxNum}. وحدات الربح المستهدف (Target Units)`
          : language === 'de'
            ? `${idxNum}. Zielgewinn-Menge (Target Units)`
            : `${idxNum}. Target Units`,
      eq: 'Target Units = [[frac:FC + Target Profit|CM]]',
      sub:
        isViable && targetUnitsExact !== null
          ? `[[frac:${fcS} + ${fmtCellNum(snap.targetProfit)}|${cmS}]] = ${fmtCellNum(targetUnitsExact)}`
          : notViableShort,
      res:
        isViable && targetUnitsExact !== null
          ? `${formatUnitsWithCeil(targetUnitsExact, language)} (${formatExactCurrency(targetUnitsExact * r, curr)})`
          : notViableShort,
    });
  }

  // 12. Months to BEP = BEP Units over Monthly Sales (only when Monthly Sales exists)
  if (snap.monthlySales !== null && snap.monthlySales > 0) {
    const idxNum = cards.length + 1;
    const mUnit =
      language === 'ar' ? 'شهر' : language === 'de' ? 'Monate' : 'months';
    cards.push({
      title:
        language === 'ar'
          ? `${idxNum}. الأشهر للوصول للتعادل (Months to BEP)`
          : language === 'de'
            ? `${idxNum}. Monate bis Break-Even (Months to BEP)`
            : `${idxNum}. Months to BEP`,
      eq: 'Months to BEP = [[frac:BEP Units|Monthly Sales]]',
      sub:
        isViable && monthsToBep !== null
          ? `[[frac:${fmtCellNum(bepExact!)}|${fmtCellNum(snap.monthlySales)}]] = ${formatNumber(monthsToBep, 1)}`
          : notViableShort,
      res:
        isViable && monthsToBep !== null
          ? `${formatNumber(monthsToBep, 1)} ${mUnit}`
          : notViableShort,
    });
  }

  const formulaCardsBlock = cards
    .map((card) =>
      [
        ':::formula-card',
        `title: ${card.title}`,
        `eqLabel: ${headers.eq}`,
        `eq: ${card.eq}`,
        `subLabel: ${headers.sub}`,
        `sub: ${card.sub}`,
        `resLabel: ${headers.res}`,
        `res: ${card.res}`,
        ':::',
      ].join('\n'),
    )
    .join('\n\n');

  // Short step-by-step accounting interpretation below the formula cards
  const steps: string[] = [];
  if (!isViable) {
    steps.push(
      language === 'ar'
        ? `⚠️ **سعر البيع يجب أن يكون أكبر من التكلفة المتغيرة:** هامش المساهمة للوحدة يساوي **${formatExactCurrency(cm, curr, { accountingNegative: true })}**، لذلك لا يمكن حساب نقطة التعادل أو هامش الأمان.`
        : language === 'de'
          ? `⚠️ **Der Verkaufspreis muss größer als die variablen Kosten sein:** Der Deckungsbeitrag je Einheit beträgt **${formatExactCurrency(cm, curr, { accountingNegative: true })}**, daher sind Break-Even und Sicherheitsmarge nicht berechenbar.`
          : `⚠️ **Selling price must be greater than variable cost:** Unit Contribution Margin is **${formatExactCurrency(cm, curr, { accountingNegative: true })}**, so Break-Even and Margin of Safety cannot be computed.`,
    );
  } else {
    const bepStr = formatUnitsWithCeil(bepExact!, language);
    const bepValStr = formatExactCurrency(bepValue!, curr);
    steps.push(
      language === 'ar'
        ? `1. **هامش المساهمة:** كل وحدة مباعة تضيف **${formatExactCurrency(cm, curr)}** (${cmRatioPct !== null ? `${formatNumber(cmRatioPct, 1)}%` : '—'} من سعر البيع) لتغطية التكاليف الثابتة البالغة **${formatExactCurrency(fc, curr)}**.`
        : language === 'de'
          ? `1. **Deckungsbeitrag:** Jede verkaufte Einheit trägt **${formatExactCurrency(cm, curr)}** (${cmRatioPct !== null ? `${formatNumber(cmRatioPct, 1)}%` : '—'} vom Preis) zur Deckung der Fixkosten (**${formatExactCurrency(fc, curr)}**) bei.`
          : `1. **Contribution Margin:** Each unit sold contributes **${formatExactCurrency(cm, curr)}** (${cmRatioPct !== null ? `${formatNumber(cmRatioPct, 1)}%` : '—'} of selling price) toward covering **${formatExactCurrency(fc, curr)}** in fixed costs.`,
    );
    steps.push(
      language === 'ar'
        ? `2. **نقطة التعادل:** تحتاج إلى بيع **${bepStr}** (بقيمة مبيعات **${bepValStr}**) لتتساوى الإيرادات مع إجمالي التكاليف دون ربح أو خسارة.`
        : language === 'de'
          ? `2. **Break-Even-Punkt:** Ab **${bepStr}** (**${bepValStr}** Umsatz) sind alle Kosten exakt gedeckt.`
          : `2. **Break-Even Point:** You need **${bepStr}** (${bepValStr} in sales) so total revenue equals total costs with zero profit or loss.`,
    );
    if (hasQ && netProfit !== null && revenue !== null && totalCost !== null) {
      const statusText =
        netProfit > 0.004
          ? language === 'ar'
            ? `النشاط فوق نقطة التعادل ويحقق ربحاً صافياً قدره **${fmtSignedCurrency(netProfit, curr)}**`
            : language === 'de'
              ? `Umsatz über Break-Even mit Nettogewinn **${fmtSignedCurrency(netProfit, curr)}**`
              : `Operating above break-even with a net profit of **${fmtSignedCurrency(netProfit, curr)}**`
          : netProfit < -0.004
            ? language === 'ar'
              ? `النشاط تحت نقطة التعادل ويحقق خسارة صافية قدرها **${fmtSignedCurrency(netProfit, curr)}**`
              : language === 'de'
                ? `Umsatz unter Break-Even mit Nettoverlust **${fmtSignedCurrency(netProfit, curr)}**`
                : `Operating below break-even with a net loss of **${fmtSignedCurrency(netProfit, curr)}**`
            : language === 'ar'
              ? 'النشاط عند نقطة التعادل تماماً (صافي الربح 0)'
              : language === 'de'
                ? 'Genau am Break-Even-Punkt (Gewinn = 0)'
                : 'Operating exactly at break-even (zero profit)';
      const mosNote =
        mosUnits !== null && mosPct !== null
          ? language === 'ar'
            ? `، وهامش الأمان يساوي **${fmtCellNum(mosUnits)} ${unitWord}** (**${formatNumber(mosPct, 1)}%**).`
            : language === 'de'
              ? `, Sicherheitsmarge: **${fmtCellNum(mosUnits)} ${unitWord}** (**${formatNumber(mosPct, 1)}%**).`
              : `, with a Margin of Safety of **${fmtCellNum(mosUnits)} ${unitWord}** (**${formatNumber(mosPct, 1)}%**).`
          : '.';
      steps.push(
        language === 'ar'
          ? `3. **نتيجة المبيعات والأمان:** عند بيع **${qS} ${unitWord}**، تبلغ الإيرادات **${formatExactCurrency(revenue, curr)}** والتكاليف الكلية **${formatExactCurrency(totalCost, curr)}** — ${statusText}${mosNote}`
          : language === 'de'
            ? `3. **Ergebnis & Sicherheitsmarge:** Bei **${qS} ${unitWord}** betragen Umsatz **${formatExactCurrency(revenue, curr)}** und Gesamtkosten **${formatExactCurrency(totalCost, curr)}** — ${statusText}${mosNote}`
            : `3. **Sales & Safety Verdict:** At **${qS} ${unitWord}**, revenue is **${formatExactCurrency(revenue, curr)}** vs. total cost **${formatExactCurrency(totalCost, curr)}** — ${statusText}${mosNote}`,
      );
    } else {
      steps.push(
        language === 'ar'
          ? '3. **بيان ناقص:** أدخل **عدد الوحدات المباعة (Q)** لحساب الإيرادات والتكاليف الكلية وصافي الربح أو الخسارة وهامش الأمان.'
          : language === 'de'
            ? '3. **Fehlende Eingabe:** Geben Sie **Verkaufte Einheiten (Q)** ein, um Umsatz, Gesamtkosten, Gewinn/Verlust und Sicherheitsmarge zu berechnen.'
            : '3. **Missing Input:** Enter **Units sold (Q)** to compute Revenue, Total Variable Cost, Total Cost, Net Profit/Loss, and Margin of Safety.',
      );
    }
    if (targetUnitsExact !== null && snap.targetProfit !== null) {
      steps.push(
        language === 'ar'
          ? `• **لتحقيق الربح المستهدف (${formatExactCurrency(snap.targetProfit, curr)}):** تحتاج إلى بيع **${formatUnitsWithCeil(targetUnitsExact, language)}**.`
          : language === 'de'
            ? `• **Für Zielgewinn (${formatExactCurrency(snap.targetProfit, curr)}):** **${formatUnitsWithCeil(targetUnitsExact, language)}** erforderlich.`
            : `• **Target Profit (${formatExactCurrency(snap.targetProfit, curr)}):** Requires selling **${formatUnitsWithCeil(targetUnitsExact, language)}**.`,
      );
    }
    if (monthsToBep !== null && snap.monthlySales !== null) {
      steps.push(
        language === 'ar'
          ? `• **المدة للتعادل:** بمعدل **${fmtCellNum(snap.monthlySales)} ${unitWord}/شهر** تحتاج إلى **${formatNumber(monthsToBep, 1)} شهر**.`
          : language === 'de'
            ? `• **Dauer bis Break-Even:** Bei **${fmtCellNum(snap.monthlySales)} ${unitWord}/Monat** sind **${formatNumber(monthsToBep, 1)} Monate** nötig.`
            : `• **Time to Break-Even:** At **${fmtCellNum(snap.monthlySales)} ${unitWord}/month**, break-even takes **${formatNumber(monthsToBep, 1)} months**.`,
      );
    }
  }

  const interpHeading =
    language === 'ar'
      ? '**التفسير المحاسبي المختصر:**'
      : language === 'de'
        ? '**Kurze betriebswirtschaftliche Einordnung:**'
        : '**Step-by-Step Accounting Interpretation:**';

  return [dataUsedLine, formulaCardsBlock, `${interpHeading}\n${steps.join('\n')}`].join(
    '\n\n',
  );
}

export function buildFinancialRecommendationsReply(params: {
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  language: Language;
  currency: CurrencyCode;
}): string {
  const { analysis, evaluated, language, currency } = params;
  const snap = extractLinkedAnalysisSnapshot(analysis, evaluated, currency);
  const curr = snap.currency;
  const unitWord = getUnitWord(language);
  const dataUsedLine = formatDataUsedLine(snap, language);

  if (!snap.hasCore) {
    return formatOpenAnalysisMissingMessage(language, snap);
  }

  const fc = snap.fc!;
  const r = snap.r!;
  const vc = snap.vc!;
  const q = snap.q;
  const hasPositiveQ = q !== null && q > 0;

  const baseEval = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: r,
    variableCostPerUnit: vc,
    unitsSold: q,
  });

  if (!baseEval.isViable) {
    // Non-viable scenario (R <= VC): give urgent pricing + VC recommendations using deterministic math
    const minBreakEvenPrice = vc + 1;
    const targetPrice = Math.max(vc * 1.25, vc + 5);
    const simRise = evaluateScenarioPlan({
      fixedCosts: fc,
      sellingPricePerUnit: targetPrice,
      variableCostPerUnit: vc,
      unitsSold: q,
    });
    const bepRiseStr = simRise.breakEvenExact
      ? formatUnitsWithCeil(simRise.breakEvenExact, language)
      : '—';

    if (language === 'ar') {
      return [
        dataUsedLine,
        '**توصيات وقرارات مالية (تقييم المخاطر)**',
        `• **مستوى المخاطرة: مرتفع (High)** — سعر البيع (**${formatExactCurrency(r, curr)}**) أقل من أو يساوي التكلفة المتغيرة (**${formatExactCurrency(vc, curr)}**)، مما يعني أن هامش المساهمة (**${formatExactCurrency(r - vc, curr)}**) غير موجب ولا يمكن الوصول للتعادل.`,
        `**قرارات فورية مقترحة:**`,
        `1. **تحسين سعر البيع:** يجب رفع السعر فوق ${formatExactCurrency(minBreakEvenPrice, curr)} على الأقل. عند تسعير الوحدة بـ **${formatExactCurrency(targetPrice, curr)}** يصبح هامش المساهمة **${formatExactCurrency(targetPrice - vc, curr)}** ونقطة التعادل **${bepRiseStr}**.`,
        `2. **خفض التكلفة المتغيرة:** تفاوض مع الموردين لخفض VC دون سعر البيع، مع مراجعة التكاليف الثابتة (**${formatExactCurrency(fc, curr)}**) لتقليل عبء التعادل.`,
      ].join('\n\n');
    }
    if (language === 'de') {
      return [
        dataUsedLine,
        '**Finanzempfehlungen & Risikobewertung**',
        `• **Risikoniveau: Hoch** — Verkaufspreis (**${formatExactCurrency(r, curr)}**) ≤ variable Kosten (**${formatExactCurrency(vc, curr)}**); Deckungsbeitrag ist **${formatExactCurrency(r - vc, curr)}**, Break-Even unmöglich.`,
        `1. **Preis anheben:** Über ${formatExactCurrency(minBreakEvenPrice, curr)} setzen. Bei **${formatExactCurrency(targetPrice, curr)}** sinkt der Break-Even auf **${bepRiseStr}**.`,
        `2. **Variable Kosten & Fixkosten senken:** Einkaufspreise verhandeln und Fixkosten (**${formatExactCurrency(fc, curr)}**) straffen.`,
      ].join('\n\n');
    }
    return [
      dataUsedLine,
      '**Financial Recommendations & Risk Assessment**',
      `• **Risk Level: High** — Selling price (**${formatExactCurrency(r, curr)}**) is ≤ variable cost (**${formatExactCurrency(vc, curr)}**), making Contribution Margin **${formatExactCurrency(r - vc, curr)}** and break-even unreachable.`,
      `1. **Immediate Pricing Fix:** Raise selling price above **${formatExactCurrency(minBreakEvenPrice, curr)}**. At **${formatExactCurrency(targetPrice, curr)}**, Contribution Margin becomes **${formatExactCurrency(targetPrice - vc, curr)}** with Break-Even at **${bepRiseStr}**.`,
      `2. **Cost Reduction:** Cut variable cost per unit and trim Fixed Costs (**${formatExactCurrency(fc, curr)}**) before scaling volume.`,
    ].join('\n\n');
  }

  const baseBep = baseEval.breakEvenExact!;
  const baseProfit = baseEval.netProfit;
  const baseMosPct = baseEval.mosPct;

  // Risk assessment (Low / Medium / High + exact reason)
  let riskTier: 'low' | 'medium' | 'high';
  let riskReason = '';

  if (hasPositiveQ && baseProfit !== null && baseProfit < -0.004) {
    riskTier = 'high';
    const gapUnits = formatNumber(Math.abs(baseEval.mosUnits ?? 0), 2);
    riskReason =
      language === 'ar'
        ? `المبيعات الحالية (${formatNumber(q!, 0)} ${unitWord}) أقل من نقطة التعادل بمقدار ${gapUnits} ${unitWord} وتنتج خسارة صافية ${fmtSignedCurrency(baseProfit, curr)}.`
        : language === 'de'
          ? `Absatz (${formatNumber(q!, 0)} ${unitWord}) liegt um ${gapUnits} ${unitWord} unter dem Break-Even bei Nettoverlust ${fmtSignedCurrency(baseProfit, curr)}.`
          : `Current sales (${formatNumber(q!, 0)} ${unitWord}) are ${gapUnits} ${unitWord} below break-even with net loss ${fmtSignedCurrency(baseProfit, curr)}.`;
  } else if (baseMosPct !== null && baseMosPct < 15) {
    riskTier = 'medium';
    riskReason =
      language === 'ar'
        ? `النشاط رابح لكن هامش الأمان محدود (${formatNumber(baseMosPct, 1)}% أقل من 15%)، وأي تراجع بسيط في الطلب يقربه من التعادل.`
        : language === 'de'
          ? `Gewinn vorhanden, aber geringe Sicherheitsmarge (${formatNumber(baseMosPct, 1)}% < 15%).`
          : `Profitable, but Margin of Safety is thin (${formatNumber(baseMosPct, 1)}% < 15%), leaving limited downside cushion.`;
  } else if (baseMosPct !== null) {
    riskTier = 'low';
    riskReason =
      language === 'ar'
        ? `هامش أمان قوي (${formatNumber(baseMosPct, 1)}%) يتجاوز 15% مع صافي ربح موجب ${fmtSignedCurrency(baseProfit!, curr)}.`
        : language === 'de'
          ? `Starke Sicherheitsmarge (${formatNumber(baseMosPct, 1)}%) über 15% bei Gewinn ${fmtSignedCurrency(baseProfit!, curr)}.`
          : `Healthy Margin of Safety (${formatNumber(baseMosPct, 1)}% ≥ 15%) with solid net profit ${fmtSignedCurrency(baseProfit!, curr)}.`;
  } else {
    const cmPct = baseEval.cmRatioPct ?? 0;
    const months =
      snap.monthlySales && snap.monthlySales > 0
        ? baseBep / snap.monthlySales
        : null;
    if (cmPct < 25 || (months !== null && months > 12)) {
      riskTier = 'high';
      riskReason =
        language === 'ar'
          ? `نسبة هامش المساهمة منخفضة (${formatNumber(cmPct, 1)}%)${months !== null ? ` أو مدة استرداد التعادل طويلة (${formatNumber(months, 1)} شهر)` : ''}.`
          : language === 'de'
            ? `Niedrige Deckungsbeitragsquote (${formatNumber(cmPct, 1)}%)${months !== null ? ` bzw. lange Break-Even-Dauer (${formatNumber(months, 1)} Monate)` : ''}.`
            : `Low CM Ratio (${formatNumber(cmPct, 1)}%)${months !== null ? ` and long payback (${formatNumber(months, 1)} months)` : ''}.`;
    } else if (cmPct < 45 || (months !== null && months > 6)) {
      riskTier = 'medium';
      riskReason =
        language === 'ar'
          ? `هامش مساهمة متوسط (${formatNumber(cmPct, 1)}%) ولم يُدخل عدد الوحدات المباعة (Q) بعد لقياس هامش الأمان.`
          : language === 'de'
            ? `Mittlere Marge (${formatNumber(cmPct, 1)}%); verkaufte Einheiten (Q) fehlen für die Sicherheitsmarge.`
            : `Moderate CM Ratio (${formatNumber(cmPct, 1)}%); Units sold (Q) not entered yet to measure Margin of Safety.`;
    } else {
      riskTier = 'low';
      riskReason =
        language === 'ar'
          ? `هامش مساهمة قوي (${formatNumber(cmPct, 1)}%) يساعد على تغطية التكاليف الثابتة بسرعة.`
          : language === 'de'
            ? `Starke Deckungsbeitragsquote (${formatNumber(cmPct, 1)}%) deckt Fixkosten zügig.`
            : `Strong CM Ratio (${formatNumber(cmPct, 1)}%) allows rapid coverage of fixed costs.`;
    }
  }

  // Deterministic what-if calculators for the 7 recommendation areas
  const safeVolumeRef = hasPositiveQ ? q! : ceilWholeUnits(baseBep);

  // 1. Price +10%
  const priceUpR = Number((r * 1.1).toFixed(4));
  const simPriceUp = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: priceUpR,
    variableCostPerUnit: vc,
    unitsSold: safeVolumeRef,
  });

  // 2. VC -10% (if vc === 0, use -10% FC as alternative cost cut note, but keep formula numeric)
  const vcDownVal = Number((vc * 0.9).toFixed(4));
  const simVcDown = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: r,
    variableCostPerUnit: vcDownVal,
    unitsSold: safeVolumeRef,
  });

  // 3. FC -10%
  const fcDownVal = Number((fc * 0.9).toFixed(2));
  const simFcDown = evaluateScenarioPlan({
    fixedCosts: fcDownVal,
    sellingPricePerUnit: r,
    variableCostPerUnit: vc,
    unitsSold: safeVolumeRef,
  });

  // 4. Combined CM Booster (Price +10% & VC -5%)
  const vcCut5 = Number((vc * 0.95).toFixed(4));
  const simCmBoost = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: priceUpR,
    variableCostPerUnit: vcCut5,
    unitsSold: safeVolumeRef,
  });

  // 5. Volume improvement (+20% volume from current Q or BEP)
  const volUp20 = Math.max(ceilWholeUnits(baseBep * 1.2), Math.round(safeVolumeRef * 1.2));
  const simVolUp = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: r,
    variableCostPerUnit: vc,
    unitsSold: volUp20,
  });

  // 6. Safe buffer volume (20% MOS => Q = BEP / 0.80 = 1.25 * BEP)
  const safeBufferUnits = ceilWholeUnits(baseBep / 0.8);
  const simSafeBuffer = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: r,
    variableCostPerUnit: vc,
    unitsSold: safeBufferUnits,
  });

  // 7. Target volume if Target Profit exists
  const targetUnitsExact =
    snap.targetProfit !== null ? (fc + snap.targetProfit) / (r - vc) : null;

  const baseProfitAtRef = evaluateScenarioPlan({
    fixedCosts: fc,
    sellingPricePerUnit: r,
    variableCostPerUnit: vc,
    unitsSold: safeVolumeRef,
  }).netProfit!;

  const describeEffect = (
    sim: ReturnType<typeof evaluateScenarioPlan>,
    refProfit = baseProfitAtRef,
  ) => {
    const newBep = sim.breakEvenExact!;
    const bepDelta = newBep - baseBep;
    const profDelta = (sim.netProfit ?? 0) - refProfit;
    const bepPart = formatUnitsWithCeil(newBep, language);
    const bepDiffStr = fmtDeltaUnits(bepDelta, language);
    const profStr = fmtSignedCurrency(sim.netProfit ?? 0, curr);
    const profDiffStr = fmtDeltaCurrency(profDelta, curr);
    const qNote = !hasPositiveQ
      ? language === 'ar'
        ? ` (عند ${formatNumber(safeVolumeRef, 0)} ${unitWord})`
        : language === 'de'
          ? ` (bei ${formatNumber(safeVolumeRef, 0)} ${unitWord})`
          : ` (at ${formatNumber(safeVolumeRef, 0)} ${unitWord})`
      : '';

    return language === 'ar'
      ? `التعادل: **${bepPart}** (${bepDiffStr}) | الربح/الخسارة${qNote}: **${profStr}** (${profDiffStr})`
      : language === 'de'
        ? `BEP: **${bepPart}** (${bepDiffStr}) | Gewinn/Verlust${qNote}: **${profStr}** (${profDiffStr})`
        : `BEP: **${bepPart}** (${bepDiffStr}) | Profit/Loss${qNote}: **${profStr}** (${profDiffStr})`;
  };

  const riskBadge =
    language === 'ar'
      ? riskTier === 'high'
        ? 'مرتفع (High)'
        : riskTier === 'medium'
          ? 'متوسط (Medium)'
          : 'منخفض (Low)'
      : language === 'de'
        ? riskTier === 'high'
          ? 'Hoch'
          : riskTier === 'medium'
            ? 'Mittel'
            : 'Niedrig'
        : riskTier === 'high'
          ? 'High'
          : riskTier === 'medium'
            ? 'Medium'
            : 'Low';

  const gapToBepUnits = hasPositiveQ && q! < baseBep ? baseBep - q! : 0;

  if (language === 'ar') {
    return [
      dataUsedLine,
      `**توصيات وقرارات مالية (مبنية على حاسبة BreakPoint)**`,
      `**تقييم المخاطر — ${riskBadge}:** ${riskReason}`,
      [
        `1. **تحسين الربحية:** ${
          gapToBepUnits > 0
            ? `أنت بحاجة إلى **+${formatNumber(Math.ceil(gapToBepUnits), 0)} ${unitWord}** للوصول للتعادل وإلغاء الخسارة، ورفع حجم المبيعات إلى **${formatNumber(volUp20, 0)} ${unitWord}** يرفع النتيجة إلى **${fmtSignedCurrency(simVolUp.netProfit!, curr)}** (${fmtDeltaCurrency(simVolUp.netProfit! - baseProfitAtRef, curr)}) مع بقاء التعادل عند **${formatUnitsWithCeil(baseBep, language)}**.`
            : `زيادة حجم المبيعات إلى **${formatNumber(volUp20, 0)} ${unitWord}** ترفع الربح بمقدار **${fmtDeltaCurrency(simVolUp.netProfit! - baseProfitAtRef, curr)}** ليصل إلى **${fmtSignedCurrency(simVolUp.netProfit!, curr)}** مع بقاء التعادل عند **${formatUnitsWithCeil(baseBep, language)}**.`
        }`,
        `2. **خفض التكاليف (FC -10% و VC -10%):**\n   • خفض التكاليف الثابتة **10%** (إلى ${formatExactCurrency(fcDownVal, curr)}) ← ${describeEffect(simFcDown)}\n   • ${
          vc > 0
            ? `خفض التكلفة المتغيرة **10%** (إلى ${formatExactCurrency(vcDownVal, curr)}) ← ${describeEffect(simVcDown)}`
            : `التكلفة المتغيرة حالياً 0؛ ركّز على خفض التكاليف الثابتة والعقود الدورية.`
        }`,
        `3. **تحسين سعر البيع (السعر +10%):** رفع السعر من ${formatExactCurrency(r, curr)} إلى **${formatExactCurrency(priceUpR, curr)}** ← ${describeEffect(simPriceUp)}`,
        `4. **زيادة هامش المساهمة (السعر +10% و VC -5%):** يرتفع هامش المساهمة من ${formatExactCurrency(baseEval.contributionMargin!, curr)} إلى **${formatExactCurrency(simCmBoost.contributionMargin!, curr)}** (${formatNumber(simCmBoost.cmRatioPct!, 1)}%) ← ${describeEffect(simCmBoost)}`,
        `5. **تحسين هامش الأمان:** الوصول إلى **${formatNumber(safeBufferUnits, 0)} ${unitWord}** يحقق هامش أمان **20%** وصافي ربح **${fmtSignedCurrency(simSafeBuffer.netProfit!, curr)}** (${fmtDeltaCurrency(simSafeBuffer.netProfit! - baseProfitAtRef, curr)}) مع إبقاء التعادل عند **${formatUnitsWithCeil(baseBep, language)}**.`,
        `6. **تقليل المخاطر المالية:** تحويل جزء من المصاريف الثابتة (**${formatExactCurrency(fc, curr)}**) إلى تكلفة متغيرة مرتبطة بالمبيعات؛ خفض الثابتة **10%** يخفض التعادل فوراً بمقدار **${fmtDeltaUnits(simFcDown.breakEvenExact! - baseBep, language)}** ويزيد الربح **${fmtDeltaCurrency(simFcDown.netProfit! - baseProfitAtRef, curr)}**.`,
        `7. **حجم المبيعات المناسب:**\n   • الحد الأدنى للتعادل: **${formatUnitsWithCeil(baseBep, language)}** (ربح 0)\n   • الحجم الآمن الموصى به (هامش أمان 20%): **${formatNumber(safeBufferUnits, 0)} ${unitWord}** (ربح **${fmtSignedCurrency(simSafeBuffer.netProfit!, curr)}**)${
          targetUnitsExact !== null && snap.targetProfit !== null
            ? `\n   • حجم الربح المستهدف (${formatExactCurrency(snap.targetProfit, curr)}): **${formatUnitsWithCeil(targetUnitsExact, language)}**`
            : ''
        }`,
      ].join('\n\n'),
    ].join('\n\n');
  }

  if (language === 'de') {
    return [
      dataUsedLine,
      `**Finanzempfehlungen & Maßnahmen (BreakPoint-Rechner)**`,
      `**Risikoniveau — ${riskBadge}:** ${riskReason}`,
      [
        `1. **Rentabilität steigern:** ${
          gapToBepUnits > 0
            ? `Es fehlen **+${formatNumber(Math.ceil(gapToBepUnits), 0)} ${unitWord}** bis zum Break-Even; bei **${formatNumber(volUp20, 0)} ${unitWord}** steigt das Ergebnis auf **${fmtSignedCurrency(simVolUp.netProfit!, curr)}** (${fmtDeltaCurrency(simVolUp.netProfit! - baseProfitAtRef, curr)}), BEP bleibt **${formatUnitsWithCeil(baseBep, language)}**.`
            : `Absatzsteigerung auf **${formatNumber(volUp20, 0)} ${unitWord}** verbessert den Gewinn um **${fmtDeltaCurrency(simVolUp.netProfit! - baseProfitAtRef, curr)}** auf **${fmtSignedCurrency(simVolUp.netProfit!, curr)}** (BEP unverändert **${formatUnitsWithCeil(baseBep, language)}**).`
        }`,
        `2. **Kosten senken (FC −10 % / VC −10 %):**\n   • Fixkosten **−10 %** (${formatExactCurrency(fcDownVal, curr)}) → ${describeEffect(simFcDown)}\n   • ${
          vc > 0
            ? `Variable Kosten **−10 %** (${formatExactCurrency(vcDownVal, curr)}) → ${describeEffect(simVcDown)}`
            : `Variable Kosten sind 0; Fokus auf Fixkostensenkung.`
        }`,
        `3. **Verkaufspreis verbessern (Preis +10 %):** Anhebung auf **${formatExactCurrency(priceUpR, curr)}** → ${describeEffect(simPriceUp)}`,
        `4. **Deckungsbeitrag erhöhen (Preis +10 % & VC −5 %):** DB steigt auf **${formatExactCurrency(simCmBoost.contributionMargin!, curr)}** (${formatNumber(simCmBoost.cmRatioPct!, 1)}%) → ${describeEffect(simCmBoost)}`,
        `5. **Sicherheitsmarge verbessern:** **${formatNumber(safeBufferUnits, 0)} ${unitWord}** sichern **20 %** Marge und **${fmtSignedCurrency(simSafeBuffer.netProfit!, curr)}** Gewinn (${fmtDeltaCurrency(simSafeBuffer.netProfit! - baseProfitAtRef, curr)}, BEP **${formatUnitsWithCeil(baseBep, language)}**).`,
        `6. **Finanzrisiko senken:** Fixe Kosten (**${formatExactCurrency(fc, curr)}**) flexibilisieren; **−10 % FC** senkt den BEP um **${fmtDeltaUnits(simFcDown.breakEvenExact! - baseBep, language)}** bei **${fmtDeltaCurrency(simFcDown.netProfit! - baseProfitAtRef, curr)}** Ergebnisplus.`,
        `7. **Geeignetes Verkaufsvolumen:**\n   • Break-Even-Minimum: **${formatUnitsWithCeil(baseBep, language)}**\n   • Empfohlenes Sicherheitsvolumen (20 % MOS): **${formatNumber(safeBufferUnits, 0)} ${unitWord}** (Gewinn **${fmtSignedCurrency(simSafeBuffer.netProfit!, curr)}**)${
          targetUnitsExact !== null && snap.targetProfit !== null
            ? `\n   • Zielgewinn-Volumen (${formatExactCurrency(snap.targetProfit, curr)}): **${formatUnitsWithCeil(targetUnitsExact, language)}**`
            : ''
        }`,
      ].join('\n\n'),
    ].join('\n\n');
  }

  return [
    dataUsedLine,
    `**Financial Recommendations (Calculator-Backed)**`,
    `**Risk Level — ${riskBadge}:** ${riskReason}`,
    [
      `1. **Improving Profitability:** ${
        gapToBepUnits > 0
          ? `Close the loss by adding **+${formatNumber(Math.ceil(gapToBepUnits), 0)} ${unitWord}** to break even; reaching **${formatNumber(volUp20, 0)} ${unitWord}** moves net profit to **${fmtSignedCurrency(simVolUp.netProfit!, curr)}** (${fmtDeltaCurrency(simVolUp.netProfit! - baseProfitAtRef, curr)}) with BEP staying **${formatUnitsWithCeil(baseBep, language)}**.`
          : `Scaling volume to **${formatNumber(volUp20, 0)} ${unitWord}** adds **${fmtDeltaCurrency(simVolUp.netProfit! - baseProfitAtRef, curr)}** to reach **${fmtSignedCurrency(simVolUp.netProfit!, curr)}** net profit while BEP stays **${formatUnitsWithCeil(baseBep, language)}**.`
      }`,
      `2. **Reducing Costs (FC −10% & VC −10%):**\n   • Cut Fixed Costs **10%** (to ${formatExactCurrency(fcDownVal, curr)}) → ${describeEffect(simFcDown)}\n   • ${
        vc > 0
          ? `Cut Variable Cost **10%** (to ${formatExactCurrency(vcDownVal, curr)}) → ${describeEffect(simVcDown)}`
          : `Variable cost is currently 0; prioritize Fixed Cost discipline.`
      }`,
      `3. **Improving Selling Price (Price +10%):** Raising price from ${formatExactCurrency(r, curr)} to **${formatExactCurrency(priceUpR, curr)}** → ${describeEffect(simPriceUp)}`,
      `4. **Increasing Contribution Margin (Price +10% & VC −5%):** Lifts CM from ${formatExactCurrency(baseEval.contributionMargin!, curr)} to **${formatExactCurrency(simCmBoost.contributionMargin!, curr)}** (${formatNumber(simCmBoost.cmRatioPct!, 1)}%) → ${describeEffect(simCmBoost)}`,
      `5. **Improving Margin of Safety:** Reaching **${formatNumber(safeBufferUnits, 0)} ${unitWord}** builds a **20%** safety buffer and **${fmtSignedCurrency(simSafeBuffer.netProfit!, curr)}** profit (${fmtDeltaCurrency(simSafeBuffer.netProfit! - baseProfitAtRef, curr)}) with BEP at **${formatUnitsWithCeil(baseBep, language)}**.`,
      `6. **Reducing Financial Risk:** Shift fixed overhead (**${formatExactCurrency(fc, curr)}**) toward variable/commission structures; a **10% FC** cut lowers BEP by **${fmtDeltaUnits(simFcDown.breakEvenExact! - baseBep, language)}** and improves profit by **${fmtDeltaCurrency(simFcDown.netProfit! - baseProfitAtRef, curr)}**.`,
      `7. **Suitable Sales Volume:**\n   • Break-Even Minimum: **${formatUnitsWithCeil(baseBep, language)}** (zero loss)\n   • Safe Buffer Volume (20% MOS): **${formatNumber(safeBufferUnits, 0)} ${unitWord}** (profit **${fmtSignedCurrency(simSafeBuffer.netProfit!, curr)}**)${
        targetUnitsExact !== null && snap.targetProfit !== null
          ? `\n   • Target Profit Volume (${formatExactCurrency(snap.targetProfit, curr)}): **${formatUnitsWithCeil(targetUnitsExact, language)}**`
          : ''
      }`,
    ].join('\n\n'),
  ].join('\n\n');
}
