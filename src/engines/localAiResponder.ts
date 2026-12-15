import { CurrencyCode, Language, formatCurrency, formatNumber } from '../utils/formatters';
import {
  buildFinancialRecommendationsReply,
  buildFormulaExplanationReply,
  detectAiQuickActionFromPrompt,
  extractLinkedAnalysisSnapshot,
  formatDataUsedLine,
} from './aiAnalysisFormatter';
import { AiMode, AiProposedScenarioValues, AiUserMemory } from './aiTypes';
import { EvaluatedAnalysis, SavedAnalysis } from './analysisTypes';
import { evaluateAnalysis } from './evaluateAnalysis';
import { formatUnitsWithCeil } from './scenarioComparison';

export interface LocalAiMatchResult {
  reply: string;
  detectedLanguage: Language;
  proposedChange?: AiProposedScenarioValues | null;
  canExplainMore?: boolean;
}

export function detectPromptLanguage(
  rawText: string,
  fallback: Language,
): Language {
  const sample = rawText.trim();
  if (!sample) return fallback;
  const arabicMatches =
    sample.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || [];
  const latinMatches = sample.match(/[a-zA-ZäöüßÄÖÜ]/g) || [];
  if (
    arabicMatches.length > 0 &&
    arabicMatches.length >= Math.min(3, latinMatches.length)
  ) {
    return 'ar';
  }
  if (latinMatches.length > 0) {
    if (
      /[äöüßÄÖÜ]/.test(sample) ||
      /\b(warum|wie|preis|kosten|gewinn|menge|monate|erkläre|fixkosten|stückpreis|verkaufspreis|sicherheitsmarge|was wäre|hallo|danke)\b/i.test(
        sample,
      )
    ) {
      return 'de';
    }
    if (
      fallback === 'de' &&
      !/\b(what|why|how|price|cost|costs|fixed|variable|margin|profit|break|units|months|explain|compare|report|excel|pdf|hi|hello|thanks)\b/i.test(
        sample,
      )
    ) {
      return 'de';
    }
    return 'en';
  }
  return fallback;
}

function normalizeArabicDigits(input: string): string {
  const map: Record<string, string> = {
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
    '٫': '.',
    '،': ',',
    '×': '*',
    '÷': '/',
    '−': '-',
  };
  return input.replace(/[٠-٩٫،×÷−]/g, (ch) => map[ch] ?? ch);
}

/**
 * Safe arithmetic expression parser (+, -, *, /, parentheses, decimals).
 * Returns null if the input contains anything outside valid math syntax.
 */
function evaluateArithmeticExpression(exprRaw: string): number | null {
  const expr = normalizeArabicDigits(exprRaw).replace(/\s+/g, '');
  if (!expr || expr.length > 120) return null;
  if (!/^[0-9+\-*/().]+$/.test(expr)) return null;
  if (!/[+\-*/]/.test(expr)) return null;

  let pos = 0;

  const parseExpression = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
      const op = expr[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    if (pos >= expr.length) return null;
    if (expr[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (expr[pos] === '-') {
      pos++;
      const inner = parseFactor();
      return inner === null ? null : -inner;
    }
    if (expr[pos] === '(') {
      pos++;
      const inner = parseExpression();
      if (inner === null || expr[pos] !== ')') return null;
      pos++;
      return inner;
    }
    const start = pos;
    let dots = 0;
    while (pos < expr.length && ((expr[pos] >= '0' && expr[pos] <= '9') || expr[pos] === '.')) {
      if (expr[pos] === '.') dots++;
      if (dots > 1) return null;
      pos++;
    }
    if (pos === start) return null;
    const num = Number(expr.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  };

  const result = parseExpression();
  if (result === null || pos !== expr.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

function extractMathCandidate(prompt: string): string | null {
  const cleaned = normalizeArabicDigits(prompt)
    .trim()
    .replace(/^(?:what\s+is|calc(?:ulate)?|compute|=|كم\s+يساوي|احسب|ناتج|was\s+ist|berechne)\s+/i, '')
    .replace(/[?؟=]+$/g, '')
    .trim();
  if (!cleaned) return null;
  // Do not capture percentage what-if or unit questions
  if (/[%a-zA-Z\u0600-\u06FF]/.test(cleaned)) return null;
  return cleaned;
}

export function tryLocalInstantReply(params: {
  prompt: string;
  uiLanguage: Language;
  currency: CurrencyCode;
  userName?: string;
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  hasAttachedExternal?: boolean;
  explainMore?: boolean;
}): LocalAiMatchResult | null {
  const {
    prompt,
    uiLanguage,
    currency,
    userName = '',
    analysis,
    evaluated,
    hasAttachedExternal = false,
    explainMore = false,
  } = params;

  const trimmed = prompt.trim();
  if (!trimmed || hasAttachedExternal || explainMore) return null;

  // 0. Linked Live Analysis Quick Actions (Formulas & Financial Recommendations)
  const quickAction = detectAiQuickActionFromPrompt(trimmed);
  if (quickAction === 'explain_formulas') {
    return {
      detectedLanguage: uiLanguage,
      reply: buildFormulaExplanationReply({
        analysis,
        evaluated,
        language: uiLanguage,
        currency: analysis.currency || currency,
      }),
    };
  }
  if (quickAction === 'financial_recommendations') {
    return {
      detectedLanguage: uiLanguage,
      reply: buildFinancialRecommendationsReply({
        analysis,
        evaluated,
        language: uiLanguage,
        currency: analysis.currency || currency,
      }),
    };
  }

  const lang = detectPromptLanguage(trimmed, uiLanguage);
  const lower = trimmed.toLowerCase();

  // 1. Supervisor question (strictly verified fact, no hallucination)
  const isSupervisorQuery =
    /(?:who\s+is\s+(?:the\s+)?supervisor|who\s+supervis|under\s+whose\s+supervision|supervisor|تحت\s*إ?شراف\s*مين|مين\s*(?:ال)?مشرف|المشرف\s*(?:على|مين|هو)|الدكتور\s*المشرف|إشراف\s*مين|wer\s+leitet|betreuer)/i.test(
      trimmed,
    );
  if (isSupervisorQuery) {
    return {
      detectedLanguage: lang,
      reply:
        lang === 'ar'
          ? 'تحت إشراف دكتور محمود رجب زقزوق.'
          : lang === 'de'
            ? 'Unter der Leitung von Dr. Mahmoud Ragab Zakzouk.'
            : 'Under the supervision of Dr. Mahmoud Ragab Zakzouk.',
    };
  }

  // 2. Pure Greetings / Thanks (without asking an accounting question)
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const hasFinancialKeyword =
    /(break|bep|cost|price|profit|loss|margin|unit|sales|fc|vc|formula|table|compare|report|what if|سعر|تكلف|ربح|خسار|تعادل|وحد|مبيعات|هامش|معادل|قارن|تقرير|ماذا لو|gewinn|preis|kosten)/i.test(
      trimmed,
    );
  const isPureGreeting =
    wordCount <= 5 &&
    !hasFinancialKeyword &&
    /^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|yo|salam|السلام\s+عليكم|أهلا+|اهلا+|مرحبا+|صباح\s+الخير|مساء\s+الخير|ازيك|إزيك|عامل\s+ايه|hallo|guten\s+(?:tag|morgen)|servus)[\s!.,؟?]*$/i.test(
      trimmed,
    );
  if (isPureGreeting) {
    const namePart = userName.trim() ? ` ${userName.trim()}` : '';
    return {
      detectedLanguage: lang,
      reply:
        lang === 'ar'
          ? `أهلاً${namePart}! أنا مساعد BreakPoint المالي. اسألني عن تحليلك الحالي أو جرّب سيناريو "ماذا لو" أو اكتب الأرقام لأحسبها لك فوراً.`
          : lang === 'de'
            ? `Hallo${namePart}! Ich bin Ihr BreakPoint-Finanzassistent. Fragen Sie mich zu Ihrer Analyse, testen Sie ein Was-wäre-wenn-Szenario oder nennen Sie mir Zahlen.`
            : `Hi${namePart}! I'm your BreakPoint financial assistant. Ask about your open analysis, test a what-if scenario, or paste numbers to calculate instantly.`,
    };
  }

  const isPureThanks =
    wordCount <= 5 &&
    !hasFinancialKeyword &&
    /^(?:thanks|thank\s+you|thx|ty|merci|شكرا+|شكراً|تسلم|مشكور|يعطيك\s+العافية|danke|vielen\s+dank)[\s!.,؟?]*$/i.test(
      trimmed,
    );
  if (isPureThanks) {
    return {
      detectedLanguage: lang,
      reply:
        lang === 'ar'
          ? 'العفو! تحت أمرك في أي وقت — اسألني لو حابب نختبر سيناريو جديد.'
          : lang === 'de'
            ? 'Gerne! Sagen Sie Bescheid, wenn wir weitere Szenarien prüfen sollen.'
            : "You're welcome! Let me know whenever you want to test another scenario.",
    };
  }

  // 3. Pure Arithmetic Calculator (no model call)
  const mathCandidate = extractMathCandidate(trimmed);
  if (mathCandidate) {
    const mathRes = evaluateArithmeticExpression(mathCandidate);
    if (mathRes !== null) {
      const formatted = formatNumber(mathRes, Number.isInteger(mathRes) ? 0 : 4);
      return {
        detectedLanguage: lang,
        reply:
          lang === 'ar'
            ? `**النتيجة:** ${formatted}\n\n\`${mathCandidate} = ${formatted}\``
            : lang === 'de'
              ? `**Ergebnis:** ${formatted}\n\n\`${mathCandidate} = ${formatted}\``
              : `**Result:** ${formatted}\n\n\`${mathCandidate} = ${formatted}\``,
      };
    }
  }

  // 4. Direct Break-Even Formula lookup (strictly when asking only for formula, NOT advice/explanation of user data)
  const asksWhyOrAdvice =
    /(?:why|how\s+can\s+i|how\s+to\s+reduce|advice|recommend|improve|what\s+if|compare|report|my\s+(?:data|analysis|numbers)|لماذا|ليه|ازاي|إزاي|كيف\s+(?:أقلل|أحسن|أرفع)|نصيحة|توصي|ماذا\s+لو|قارن|تقرير|بياناتي|أرقامي|عندي|warum|wie\s+kann\s+ich|empfehlung|was\s+wäre)/i.test(
      lower,
    );

  const isPureFormulaAsk =
    !asksWhyOrAdvice &&
    /(?:^(?:break-?even\s+(?:volume\s+)?formula|formula\s+for\s+break-?even|contribution\s+margin\s+formula)|^(?:ما\s+هي\s+)?معادلة\s+(?:حجم\s+|نقطة\s+)?التعادل|^(?:formel\s+für\s+)?break-?even-?(?:menge|formel))[\s?؟!.]*$/i.test(
      trimmed,
    );
  if (isPureFormulaAsk) {
    return {
      detectedLanguage: lang,
      canExplainMore: true,
      reply:
        lang === 'ar'
          ? [
              '**معادلات نقطة التعادل الأساسية:**',
              '• **هامش المساهمة للوحدة (CM):** `سعر الوحدة (R) − التكلفة المتغيرة (VC)`',
              '• **نقطة التعادل بالوحدات (BEP):** `التكاليف الثابتة (FC) ÷ (R − VC)`',
              '• **التعادل مع ربح مستهدف:** `(FC + الربح المستهدف) ÷ (R − VC)`',
              '• **هامش الأمان (%):** `(المبيعات الفعلية − BEP) ÷ المبيعات الفعلية`',
            ].join('\n')
          : lang === 'de'
            ? [
                '**Break-Even-Grundformeln:**',
                '• **Deckungsbeitrag/Stück (CM):** `Stückpreis (R) − Variable Kosten (VC)`',
                '• **Break-Even-Menge (BEP):** `Fixkosten (FC) ÷ (R − VC)`',
                '• **Mit Zielgewinn:** `(FC + Zielgewinn) ÷ (R − VC)`',
                '• **Sicherheitsmarge (%):** `(Planmenge − BEP) ÷ Planmenge`',
              ].join('\n')
            : [
                '**Core Break-Even Formulas:**',
                '• **Contribution Margin (CM):** `Unit Price (R) − Variable Cost (VC)`',
                '• **Break-Even Units (BEP):** `Fixed Costs (FC) ÷ (R − VC)`',
                '• **With Target Profit:** `(FC + Target Profit) ÷ (R − VC)`',
                '• **Margin of Safety (%):** `(Expected Volume − BEP) ÷ Expected Volume`',
              ].join('\n'),
    };
  }

  // 5. Direct Inline Numbers Calculator (when user passes explicit FC, R, VC values inline) WITHOUT advice/explanation request
  const norm = normalizeArabicDigits(trimmed);
  const extractNamed = (re: RegExp): number | null => {
    const m = norm.match(re);
    if (!m?.[1]) return null;
    const n = Number(m[1].replace(/,/g, ''));
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const inlineFc = extractNamed(
    /(?:fixed\s*costs?|fc|الثابتة|التكلفة\s*الثابتة|التكاليف\s*الثابتة)\s*[:=]?\s*(\d[\d.,]*)/i,
  );
  const inlineR = extractNamed(
    /(?:unit\s*price|price|\br\b|السعر|سعر\s*(?:البيع|الوحدة))\s*[:=]?\s*(\d[\d.,]*)/i,
  );
  const inlineVc = extractNamed(
    /(?:variable\s*costs?|vc|المتغيرة|التكلفة\s*المتغيرة)\s*[:=]?\s*(\d[\d.,]*)/i,
  );
  const inlineVol = extractNamed(
    /(?:volume|units|monthly|qty|الوحدات|الكمية|المبيعات\s*الشهرية)\s*[:=]?\s*(\d[\d.,]*)/i,
  );

  if (
    !asksWhyOrAdvice &&
    inlineFc !== null &&
    inlineR !== null &&
    inlineR > 0 &&
    inlineVc !== null
  ) {
    const synth: SavedAnalysis = {
      ...analysis,
      modelType: 'breakeven',
      useItemizedFixed: false,
      useItemizedVariable: false,
      useItemizedHarvard: false,
      fixedCostItems: [],
      variableCostItems: [],
      fixedCosts: inlineFc,
      sellingPricePerUnit: inlineR,
      variableCostPerUnit: inlineVc,
      expectedUnitsToSell: inlineVol ?? 0,
      expectedMonthlyUnits: inlineVol ?? 0,
      targetProfit: 0,
    };
    const ev = evaluateAnalysis(synth);
    const activeCurr = analysis.currency || currency;
    const proposal: AiProposedScenarioValues = {
      actionType: 'open_new_analysis',
      label: lang === 'ar' ? 'حساب سريع' : lang === 'de' ? 'Schnellberechnung' : 'Quick Calculation',
      fixedCosts: inlineFc,
      sellingPricePerUnit: inlineR,
      variableCostPerUnit: inlineVc,
      expectedUnitsToSell: inlineVol,
      expectedMonthlyUnits: inlineVol,
      targetProfit: 0,
    };

    const inlineHeader = formatDataUsedLine(
      {
        fc: inlineFc,
        r: inlineR,
        vc: inlineVc,
        q: inlineVol,
        monthlySales: null,
        targetProfit: null,
        analysisTab: 'sales_evaluation',
        currency: activeCurr,
        hasCore: true,
      },
      lang,
    );

    if (!ev.isViable) {
      return {
        detectedLanguage: lang,
        proposedChange: proposal,
        canExplainMore: true,
        reply:
          lang === 'ar'
            ? `${inlineHeader}\n\n• **هامش المساهمة:** **${formatCurrency(ev.contributionMargin, activeCurr)}**\n• لا يمكن الوصول للتعادل لأن سعر البيع (${formatCurrency(inlineR, activeCurr)}) أقل من أو يساوي التكلفة المتغيرة (${formatCurrency(inlineVc, activeCurr)}).`
            : lang === 'de'
              ? `${inlineHeader}\n\n• **Deckungsbeitrag:** **${formatCurrency(ev.contributionMargin, activeCurr)}**\n• Kein Break-Even möglich, da Preis (${formatCurrency(inlineR, activeCurr)}) ≤ variable Kosten (${formatCurrency(inlineVc, activeCurr)}).`
              : `${inlineHeader}\n\n• **Contribution Margin:** **${formatCurrency(ev.contributionMargin, activeCurr)}**\n• Break-even is impossible because Unit Price (${formatCurrency(inlineR, activeCurr)}) ≤ Variable Cost (${formatCurrency(inlineVc, activeCurr)}).`,
      };
    }

    const bepText =
      ev.breakEvenUnits !== null ? formatUnitsWithCeil(ev.breakEvenUnits, lang) : '—';
    const bepRevText =
      ev.breakEvenRevenue !== null ? formatCurrency(ev.breakEvenRevenue, activeCurr) : '—';
    const isLoss = ev.netProfit < -0.004;
    const profitLine =
      inlineVol !== null
        ? lang === 'ar'
          ? `• **${isLoss ? 'الخسارة' : 'الربح'} عند ${formatNumber(inlineVol, 0)} وحدة:** **${formatCurrency(Math.abs(ev.netProfit), activeCurr)}**`
          : lang === 'de'
            ? `• **${isLoss ? 'Verlust' : 'Gewinn'} bei ${formatNumber(inlineVol, 0)} Stk.:** **${formatCurrency(Math.abs(ev.netProfit), activeCurr)}**`
            : `• **${isLoss ? 'Loss' : 'Profit'} at ${formatNumber(inlineVol, 0)} units:** **${formatCurrency(Math.abs(ev.netProfit), activeCurr)}**`
        : '';

    return {
      detectedLanguage: lang,
      proposedChange: proposal,
      canExplainMore: true,
      reply:
        lang === 'ar'
          ? [
              inlineHeader,
              `**نتيجة الحاسبة (نقطة التعادل):**`,
              `• **هامش المساهمة للوحدة:** **${formatCurrency(ev.contributionMargin, activeCurr)}**`,
              `• **نقطة التعادل:** **${bepText}** (${bepRevText})`,
              profitLine,
            ]
              .filter(Boolean)
              .join('\n')
          : lang === 'de'
            ? [
                inlineHeader,
                `**Rechner-Ergebnis:**`,
                `• **Deckungsbeitrag/Stück:** **${formatCurrency(ev.contributionMargin, activeCurr)}**`,
                `• **Break-Even-Punkt:** **${bepText}** (${bepRevText})`,
                profitLine,
              ]
                .filter(Boolean)
                .join('\n')
            : [
                inlineHeader,
                `**Calculator Result:**`,
                `• **Contribution Margin/Unit:** **${formatCurrency(ev.contributionMargin, activeCurr)}**`,
                `• **Break-Even Point:** **${bepText}** (${bepRevText})`,
                profitLine,
              ]
                .filter(Boolean)
                .join('\n'),
    };
  }

  // 6. Direct active break-even number lookup ("how many units to break even" / "كم وحدة للتعادل") ONLY when core inputs exist and no advice/why is requested
  const isPureActiveBepCount =
    !asksWhyOrAdvice &&
    evaluated.hasCoreInputs &&
    evaluated.isViable &&
    evaluated.breakEvenUnits !== null &&
    /(?:^(?:how\s+many\s+units\s+to\s+break\s*even|what\s+is\s+my\s+break-?even(?:\s+point)?|break-?even\s+units)\??$|^(?:كم\s+وحدة\s+(?:أحتاج(?:ها)?\s+)?(?:للوصول\s+)?للتعادل|ما\s+هي\s+نقطة\s+التعادل(?:\s+عندي)?)[؟?]?$)/i.test(
      trimmed,
    );
  if (isPureActiveBepCount && evaluated.breakEvenUnits !== null) {
    const activeCurr = analysis.currency || currency;
    const activeSnap = extractLinkedAnalysisSnapshot(analysis, evaluated, activeCurr);
    const activeHeader = formatDataUsedLine(activeSnap, lang);
    const bepText = formatUnitsWithCeil(evaluated.breakEvenUnits, lang);
    const bepRev =
      evaluated.breakEvenRevenue !== null
        ? formatCurrency(evaluated.breakEvenRevenue, activeCurr)
        : '—';
    const isLoss = evaluated.netProfit < -0.004;
    const absProfit = formatCurrency(Math.abs(evaluated.netProfit), activeCurr);
    return {
      detectedLanguage: lang,
      canExplainMore: true,
      reply:
        lang === 'ar'
          ? [
              activeHeader,
              '',
              `• **نقطة التعادل:** **${bepText}** (${bepRev})`,
              `• **هامش المساهمة:** **${formatCurrency(evaluated.contributionMargin, activeCurr)}** للوحدة`,
              ...(evaluated.hasScenarioVolume
                ? [`• **${isLoss ? 'الخسارة' : 'الربح'} الحالي:** **${absProfit}**`]
                : []),
            ].join('\n')
          : lang === 'de'
            ? [
                activeHeader,
                '',
                `• **Break-Even-Punkt:** **${bepText}** (${bepRev})`,
                `• **Deckungsbeitrag:** **${formatCurrency(evaluated.contributionMargin, activeCurr)}**`,
                ...(evaluated.hasScenarioVolume
                  ? [`• **Aktueller ${isLoss ? 'Verlust' : 'Gewinn'}:** **${absProfit}**`]
                  : []),
              ].join('\n')
            : [
                activeHeader,
                '',
                `• **Break-Even Point:** **${bepText}** (${bepRev})`,
                `• **Contribution Margin:** **${formatCurrency(evaluated.contributionMargin, activeCurr)}**/unit`,
                ...(evaluated.hasScenarioVolume
                  ? [`• **Current ${isLoss ? 'Loss' : 'Profit'}:** **${absProfit}**`]
                  : []),
              ].join('\n'),
    };
  }

  return null;
}

function scrubSensitiveText(raw: string): string {
  // Never persist emails, phone numbers, long numeric IDs, or URLs into AI memory
  return raw
    .replace(/\S+@\S+\.\S+/g, '')
    .replace(/\+?\d[\d\s-]{6,}\d/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractLastingUserFacts(
  userText: string,
  currentLanguage: Language,
  currentCurrency: CurrencyCode,
  activeProductTitle?: string,
): Partial<AiUserMemory> {
  const patch: Partial<AiUserMemory> = {};
  const trimmed = userText.trim();
  if (!trimmed) return patch;

  // 1. Explicit language preference
  if (/(?:always\s+(?:reply|answer|speak)\s+in\s+arabic|رد\s+بالعربي|تكلم\s+عربي|بالعربية\s+دايماً)/i.test(trimmed)) {
    patch.preferredLanguage = 'ar';
  } else if (/(?:always\s+(?:reply|answer|speak)\s+in\s+english|رد\s+بالإنجليزي|speak\s+english)/i.test(trimmed)) {
    patch.preferredLanguage = 'en';
  } else if (/(?:auf\s+deutsch|immer\s+deutsch)/i.test(trimmed)) {
    patch.preferredLanguage = 'de';
  } else {
    patch.preferredLanguage = detectPromptLanguage(trimmed, currentLanguage);
  }

  // 2. Explicit currency preference mentioned by user
  const currMatch = trimmed.match(/\b(EGP|USD|SAR|AED|EUR|GBP)\b/i);
  if (currMatch) {
    patch.preferredCurrency = currMatch[1].toUpperCase() as CurrencyCode;
  } else if (/بالجنيه|جنيه\s*مصري/i.test(trimmed)) {
    patch.preferredCurrency = 'EGP';
  } else if (/بالدولار|دولار/i.test(trimmed)) {
    patch.preferredCurrency = 'USD';
  } else if (/بالريال|ريال\s*سعودي/i.test(trimmed)) {
    patch.preferredCurrency = 'SAR';
  } else if (/باليورو|يورو/i.test(trimmed)) {
    patch.preferredCurrency = 'EUR';
  } else if (!patch.preferredCurrency && currentCurrency) {
    patch.preferredCurrency = currentCurrency;
  }

  // 3. Typical product / business stated explicitly
  const prodMatch = trimmed.match(
    /(?:(?:i\s+sell|my\s+product\s+is|we\s+sell|typical\s+product\s*(?:is|:)?)\s+([a-zA-Z0-9\s&-]{2,45})|(?:أنا\s+ببيع|منتجي\s+(?:هو\s+)?|ببيع|نبيع)\s+([\u0600-\u06FFa-zA-Z0-9\s-]{2,45}))/i,
  );
  const rawProduct = (prodMatch?.[1] || prodMatch?.[2] || '').trim();
  const safeProduct = scrubSensitiveText(rawProduct).slice(0, 80);
  if (safeProduct && safeProduct.length >= 2) {
    patch.typicalProduct = safeProduct;
  } else if (
    activeProductTitle &&
    activeProductTitle.trim().length >= 2 &&
    !/^(?:untitled|تحليل|sample|تقرير|break-even|نقطة التعادل|t5)/i.test(
      activeProductTitle.trim(),
    )
  ) {
    const cleanTitle = scrubSensitiveText(activeProductTitle).slice(0, 80);
    if (cleanTitle) patch.typicalProduct = cleanTitle;
  }

  const bizMatch = trimmed.match(
    /(?:(?:my\s+business\s+is|i\s+run\s+(?:a|an))\s+([a-zA-Z0-9\s&-]{2,45})|(?:مشروعي|نشاطي|شغلي)\s+(?:عبارة عن\s+)?([\u0600-\u06FFa-zA-Z0-9\s-]{2,45}))/i,
  );
  const rawBiz = (bizMatch?.[1] || bizMatch?.[2] || '').trim();
  const safeBiz = scrubSensitiveText(rawBiz).slice(0, 80);
  if (safeBiz && safeBiz.length >= 2) {
    patch.businessType = safeBiz;
  }

  return patch;
}

export function buildSmartSuggestionChips(params: {
  language: Language;
  mode: AiMode;
  evaluated: EvaluatedAnalysis;
  historyCount: number;
  fallbackGeneral: readonly string[];
  fallbackExternal: readonly string[];
}): readonly string[] {
  const {
    language,
    mode,
    evaluated,
    historyCount,
    fallbackGeneral,
    fallbackExternal,
  } = params;

  if (mode === 'general') return fallbackGeneral;
  if (mode === 'external') return fallbackExternal;

  // Mode === 'my_data': Tailor chips to the live calculation state
  if (!evaluated.hasCoreInputs) {
    return language === 'ar'
      ? [
          'ما الأرقام المطلوبة لحساب التعادل؟',
          'اشرح لي خطوات نموذج نقطة التعادل',
          'كيف أقدّر التكاليف الثابتة والمتغيرة؟',
        ]
      : language === 'de'
        ? [
            'Welche Eingaben braucht die Analyse?',
            'Break-Even-Modell kurz erklären',
            'Fixe vs. variable Kosten einschätzen',
          ]
        : [
            'What numbers do I need to enter?',
            'Walk me through the Break-Even inputs',
            'How do I estimate fixed vs. variable costs?',
          ];
  }

  if (!evaluated.isViable) {
    return language === 'ar'
      ? [
          'لماذا لا يمكنني الوصول للتعادل حالياً؟',
          'ما أقل سعر يحقق هامش مساهمة موجب؟',
          'ماذا لو رفعت السعر 20%؟',
        ]
      : language === 'de'
        ? [
            'Warum ist kein Break-Even erreichbar?',
            'Welcher Preis macht die Marge positiv?',
            'Was passiert bei +20 % Preis?',
          ]
        : [
            "Why can't I reach break-even right now?",
            'What price makes contribution margin positive?',
            'What if I raise the price by 20%?',
          ];
  }

  const isLoss = evaluated.hasScenarioVolume && evaluated.netProfit < -0.01;
  if (isLoss) {
    return language === 'ar'
      ? [
          'كم وحدة أحتاج للوصول للتعادل؟',
          'ماذا لو خفّضت التكلفة المتغيرة 10%؟',
          'ماذا لو رفعت السعر 10%؟',
        ]
      : language === 'de'
        ? [
            'Wie viele Einheiten bis Break-Even?',
            'Was wenn variable Kosten −10 % sinken?',
            'Was wenn der Preis +10 % steigt?',
          ]
        : [
            'How many units to break even?',
            'What if I cut variable cost by 10%?',
            'What if I raise price by 10%?',
          ];
  }

  const mosPct =
    evaluated.marginOfSafetyRatio !== null
      ? evaluated.marginOfSafetyRatio * 100
      : null;
  if (mosPct !== null && mosPct < 15) {
    return language === 'ar'
      ? [
          'كيف أزيد هامش الأمان عندي؟',
          'ماذا لو زادت المبيعات 20%؟',
          'ماذا لو انخفضت التكاليف الثابتة 10%؟',
        ]
      : language === 'de'
        ? [
            'Wie erhöhe ich meine Sicherheitsmarge?',
            'Was wenn das Volumen +20 % steigt?',
            'Was wenn Fixkosten −10 % sinken?',
          ]
        : [
            'How can I increase my Margin of Safety?',
            'What if sales volume increases 20%?',
            'What if fixed costs drop 10%?',
          ];
  }

  // Profitable & healthy
  const chips =
    language === 'ar'
      ? [
          'ماذا لو زاد السعر 10%؟',
          'كيف أزيد صافي الربح أكثر؟',
          historyCount >= 2 ? 'قارن تحليلاتي المحفوظة' : 'اكتب ملخصاً تنفيذياً للتقرير',
        ]
      : language === 'de'
        ? [
            'Was passiert bei +10 % Stückpreis?',
            'Wie steigere ich den Gewinn weiter?',
            historyCount >= 2 ? 'Gespeicherte Analysen vergleichen' : 'Kurzen Executive-Bericht erstellen',
          ]
        : [
            'What if the price increases 10%?',
            'How can I grow net profit further?',
            historyCount >= 2 ? 'Compare my saved periods' : 'Write an executive PDF summary',
          ];

  return chips;
}
