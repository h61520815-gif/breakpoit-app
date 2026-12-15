import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Eraser,
  FileSpreadsheet,
  Pencil,
  Plus,
  Printer,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  WhatIfSimulationInputs,
  computeWhatIfSimulation,
} from '../../engines/analysisTools';
import {
  AnalysisTabMode,
  CostLineItem,
  EvaluatedAnalysis,
  MultiProductAssistantContext,
  PeriodType,
  SavedAnalysis,
  SavedMultiProductAnalysis,
} from '../../engines/analysisTypes';
import { evaluateAnalysis, normalizePeriodType } from '../../engines/evaluateAnalysis';
import { COPY, getBreakEvenLabels } from '../../i18n/translations';
import {
  CurrencyCode,
  Language,
  formatCurrency,
  formatNumber,
} from '../../utils/formatters';
import { AnalysisToolsPanel } from '../AnalysisToolsPanel';
import { BreakPointLogo } from '../BreakPointLogo';
import {
  BasketFormDraftState,
  MultiProductBreakEvenTab,
} from '../MultiProductBreakEvenTab';
import { ChartSimulationOverlay, T5Chart } from '../T5Chart';
import { UnitValue } from '../UnitValue';

export type SingleStep2Tab = 'analysis' | 'chart' | 'table';
export type AnalysisStep = 'inputs' | 'results';

interface NewAnalysisScreenProps {
  language: Language;
  draft: SavedAnalysis;
  calculatedAnalysis?: SavedAnalysis | null;
  calculatedEvaluated?: EvaluatedAnalysis | null;
  isChartStale?: boolean;
  history: SavedAnalysis[];
  isEditingExisting: boolean;
  analysisStep?: AnalysisStep;
  initialStep2Tab?: SingleStep2Tab;
  step2ScrollTrigger?: number;
  onChangeDraft: (updater: (prev: SavedAnalysis) => SavedAnalysis) => void;
  onLoadSample: () => void;
  onDuplicatePeriod: (sourceId: string) => void;
  onClearFields: () => void;
  onCalculationInvalid?: () => void;
  onOpenImportModal: () => void;
  onCalculate: () => void;
  onReturnToInputs?: () => void;
  onInlineUnitsChange?: (units: number | null) => void;
  onBack: () => void;
  onShareViewOnly?: () => void;
  shareCopied?: boolean;
  isMultiProductTabOpen?: boolean;
  onToggleMultiProductTab?: (open: boolean) => void;
  multiProductAnalyses?: SavedMultiProductAnalysis[];
  basketDraft: BasketFormDraftState;
  onChangeBasketDraft: (
    updater: (prev: BasketFormDraftState) => BasketFormDraftState,
  ) => void;
  onCalculateBasketScreen?: () => void;
  onOpenSavedBasketScreen?: () => void;
  onSaveMultiProductAnalysis?: (item: SavedMultiProductAnalysis) => void;
  onDeleteMultiProductAnalysis?: (id: string) => void;
  onSyncMultiProductAssistantContext?: (
    ctx: MultiProductAssistantContext | null,
  ) => void;
}

const CURRENCIES: CurrencyCode[] = ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'];

interface ValidationErrors {
  fixedCosts?: string;
  variableCostPerUnit?: string;
  sellingPricePerUnit?: string;
  expectedUnitsToSell?: string;
  targetProfit?: string;
  tableStart?: string;
  tableStep?: string;
}

export function NewAnalysisScreen({
  language,
  draft,
  calculatedAnalysis = null,
  calculatedEvaluated = null,
  isChartStale = false,
  history,
  isEditingExisting,
  analysisStep = 'inputs',
  initialStep2Tab = 'analysis',
  step2ScrollTrigger = 0,
  onChangeDraft,
  onLoadSample,
  onDuplicatePeriod,
  onClearFields,
  onCalculationInvalid,
  onOpenImportModal,
  onCalculate,
  onReturnToInputs,
  onInlineUnitsChange,
  onBack,
  onShareViewOnly,
  shareCopied = false,
  isMultiProductTabOpen = false,
  onToggleMultiProductTab,
  multiProductAnalyses = [],
  basketDraft,
  onChangeBasketDraft,
  onCalculateBasketScreen,
  onOpenSavedBasketScreen,
  onSaveMultiProductAnalysis,
  onDeleteMultiProductAnalysis,
  onSyncMultiProductAssistantContext,
}: NewAnalysisScreenProps) {
  const t = COPY[language].newAnalysis;
  const rt = COPY[language].results;
  const tt = COPY[language].table;
  const c = COPY[language].common;
  const be = getBreakEvenLabels(language);

  const [dupMenuOpen, setDupMenuOpen] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [rawErrors, setRawErrors] = useState<ValidationErrors>({});
  const [chartSettingsOpen, setChartSettingsOpen] = useState(
    () => draft.tableStart !== null || draft.tableStep !== null,
  );
  const [resultTab, setResultTab] = useState<SingleStep2Tab>(initialStep2Tab);
  const [tableViewMode, setTableViewMode] = useState<'matrix' | 'vertical'>('matrix');
  const [resultsPanelWidth, setResultsPanelWidth] = useState<number>(800);
  const [simDeltas, setSimDeltas] = useState<WhatIfSimulationInputs>({
    sellingPrice: null,
    variableCost: null,
    fixedCosts: null,
  });

  const inputCardRef = useRef<HTMLElement | null>(null);
  const resultsPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAttemptedSubmit(false);
    setRawErrors({});
    setDupMenuOpen(false);
  }, [draft.id]);

  // Sync Step 2 active tab when requested externally (e.g., from History or Home)
  useEffect(() => {
    setResultTab(initialStep2Tab);
  }, [initialStep2Tab, step2ScrollTrigger]);

  // Observe Screen 2 results container width to auto-switch narrow (<640px) containers to vertical 12-row table
  useEffect(() => {
    const el = resultsPanelRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setResultsPanelWidth(w);
    };
    measure();
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number' && w > 0) {
        setResultsPanelWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isMultiProductTabOpen, analysisStep]);

  const activeCurrency = draft.currency;
  const activeTab: AnalysisTabMode = draft.analysisTab || 'required_units';
  const liveEvaluated = evaluateAnalysis(draft);
  const normalizedPeriod = normalizePeriodType(draft.periodType);

  const hasFixedSubItems = draft.fixedCostItems.length > 0;
  const hasVarSubItems = draft.variableCostItems.length > 0;
  const fixedHasAmounts = draft.fixedCostItems.some((x) => x.amount !== null);
  const varHasAmounts = draft.variableCostItems.some((x) => x.amount !== null);
  const fixedItemsSum = draft.fixedCostItems.reduce((s, x) => s + (x.amount ?? 0), 0);
  const varItemsSum = draft.variableCostItems.reduce((s, x) => s + (x.amount ?? 0), 0);

  const displayedFixedValue = hasFixedSubItems
    ? fixedHasAmounts
      ? fixedItemsSum
      : ''
    : (draft.fixedCosts ?? '');

  const displayedVarValue = hasVarSubItems
    ? varHasAmounts
      ? varItemsSum
      : ''
    : (draft.variableCostPerUnit ?? '');

  const sharedUnitsValue = draft.expectedUnitsToSell ?? draft.expectedMonthlyUnits ?? null;

  const hasContributionWarning =
    liveEvaluated.hasSellingPrice &&
    liveEvaluated.hasVariableInput &&
    liveEvaluated.contributionMargin <= 0;

  // Determine whether Step 2 results section should be shown for the active single-product mode
  const calculatedMode: AnalysisTabMode =
    calculatedAnalysis?.analysisTab || 'required_units';
  const showSingleStep2 =
    !isMultiProductTabOpen &&
    Boolean(
      calculatedAnalysis &&
        calculatedEvaluated &&
        calculatedMode === activeTab &&
        calculatedEvaluated.hasCoreInputs,
    );

  const handleNumericInput = (
    field: keyof Pick<
      SavedAnalysis,
      | 'fixedCosts'
      | 'variableCostPerUnit'
      | 'sellingPricePerUnit'
      | 'targetProfit'
      | 'tableStart'
      | 'tableStep'
    >,
    rawValue: string,
  ) => {
    const trimmed = rawValue.trim();
    if (trimmed === '') {
      setRawErrors((prev) => ({ ...prev, [field]: undefined }));
      onChangeDraft((prev) => ({ ...prev, [field]: null }));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setRawErrors((prev) => ({ ...prev, [field]: t.errNegative }));
      return;
    }
    setRawErrors((prev) => ({ ...prev, [field]: undefined }));
    onChangeDraft((prev) => ({ ...prev, [field]: parsed }));
  };

  const handleSharedUnitsInput = (rawValue: string) => {
    const trimmed = rawValue.trim();
    if (trimmed === '') {
      setRawErrors((prev) => ({ ...prev, expectedUnitsToSell: undefined }));
      onChangeDraft((prev) => ({
        ...prev,
        expectedUnitsToSell: null,
        expectedMonthlyUnits: null,
      }));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setRawErrors((prev) => ({ ...prev, expectedUnitsToSell: t.errNegative }));
      return;
    }
    setRawErrors((prev) => ({ ...prev, expectedUnitsToSell: undefined }));
    onChangeDraft((prev) => ({
      ...prev,
      expectedUnitsToSell: parsed,
      expectedMonthlyUnits: parsed,
    }));
  };

  const handleAddSubItem = (kind: 'fixed' | 'variable') => {
    const listKey = kind === 'fixed' ? 'fixedCostItems' : 'variableCostItems';
    const flagKey = kind === 'fixed' ? 'useItemizedFixed' : 'useItemizedVariable';
    const totalKey = kind === 'fixed' ? 'fixedCosts' : 'variableCostPerUnit';
    const prefix = kind === 'fixed' ? 'fc' : 'vc';

    setRawErrors((prev) => ({ ...prev, [totalKey]: undefined }));

    onChangeDraft((prev) => {
      const current = prev[listKey];
      const seedAmount =
        current.length === 0 && prev[totalKey] !== null && prev[totalKey]! >= 0
          ? prev[totalKey]
          : null;
      const nextItem: CostLineItem = {
        id: `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: '',
        amount: seedAmount,
      };
      const nextList = [...current, nextItem];
      const anyFilled = nextList.some((x) => x.amount !== null);
      const sum = nextList.reduce((s, x) => s + (x.amount ?? 0), 0);
      return {
        ...prev,
        [listKey]: nextList,
        [flagKey]: true,
        [totalKey]: anyFilled ? sum : null,
      };
    });
  };

  const handleUpdateSubItem = (
    kind: 'fixed' | 'variable',
    itemId: string,
    patch: { label?: string; amountRaw?: string },
  ) => {
    const listKey = kind === 'fixed' ? 'fixedCostItems' : 'variableCostItems';
    const totalKey = kind === 'fixed' ? 'fixedCosts' : 'variableCostPerUnit';

    onChangeDraft((prev) => {
      const nextList: CostLineItem[] = prev[listKey].map((item) => {
        if (item.id !== itemId) return item;
        if (patch.amountRaw !== undefined) {
          const trimmed = patch.amountRaw.trim();
          if (trimmed === '') {
            return { ...item, amount: null };
          }
          const num = Number(trimmed);
          if (!Number.isFinite(num) || num < 0) return item;
          return { ...item, amount: num };
        }
        return { ...item, label: patch.label ?? item.label };
      });
      const anyFilled = nextList.some((x) => x.amount !== null);
      const sum = nextList.reduce((s, x) => s + (x.amount ?? 0), 0);
      return {
        ...prev,
        [listKey]: nextList,
        [totalKey]: anyFilled ? sum : null,
      };
    });
  };

  const handleRemoveSubItem = (kind: 'fixed' | 'variable', itemId: string) => {
    const listKey = kind === 'fixed' ? 'fixedCostItems' : 'variableCostItems';
    const flagKey = kind === 'fixed' ? 'useItemizedFixed' : 'useItemizedVariable';
    const totalKey = kind === 'fixed' ? 'fixedCosts' : 'variableCostPerUnit';

    onChangeDraft((prev) => {
      const nextList = prev[listKey].filter((item) => item.id !== itemId);
      if (nextList.length === 0) {
        return {
          ...prev,
          [listKey]: [],
          [flagKey]: false,
          [totalKey]: null,
        };
      }
      const anyFilled = nextList.some((x) => x.amount !== null);
      const sum = nextList.reduce((s, x) => s + (x.amount ?? 0), 0);
      return {
        ...prev,
        [listKey]: nextList,
        [flagKey]: true,
        [totalKey]: anyFilled ? sum : null,
      };
    });
  };

  const handleSwitchModeTab = (mode: AnalysisTabMode) => {
    onToggleMultiProductTab?.(false);
    if (mode === activeTab && !isMultiProductTabOpen) return;
    setAttemptedSubmit(false);
    setRawErrors((prev) => ({ ...prev, expectedUnitsToSell: undefined }));
    onCalculationInvalid?.();
    onChangeDraft((prev) => ({
      ...prev,
      analysisTab: mode,
    }));
  };

  const handleOpenMultiProductTab = () => {
    onCalculationInvalid?.();
    onToggleMultiProductTab?.(true);
  };

  const computeValidationErrors = (): ValidationErrors => {
    const errs: ValidationErrors = { ...rawErrors };

    if (hasFixedSubItems) {
      if (!fixedHasAmounts) {
        errs.fixedCosts = t.errNoFixedItem;
      }
    } else if (draft.fixedCosts === null || draft.fixedCosts < 0) {
      errs.fixedCosts = t.errRequired;
    }

    if (hasVarSubItems) {
      if (!varHasAmounts) {
        errs.variableCostPerUnit = t.errNoVarItem;
      }
    } else if (
      draft.variableCostPerUnit === null ||
      draft.variableCostPerUnit < 0
    ) {
      errs.variableCostPerUnit = t.errRequired;
    }

    if (
      draft.sellingPricePerUnit === null ||
      draft.sellingPricePerUnit <= 0
    ) {
      errs.sellingPricePerUnit = t.errPositivePrice;
    }

    if (
      activeTab === 'sales_evaluation' &&
      (sharedUnitsValue === null || sharedUnitsValue < 0)
    ) {
      errs.expectedUnitsToSell = t.errUnitsRequired;
    }

    return errs;
  };

  const isSingleFormValid =
    Object.values(computeValidationErrors()).every((v) => !v);
  const errors = attemptedSubmit ? computeValidationErrors() : rawErrors;
  const hasAnyError = Object.values(errors).some(Boolean);

  const handleCalculateClick = () => {
    setAttemptedSubmit(true);
    const currentErrors = computeValidationErrors();
    if (Object.values(currentErrors).some(Boolean)) {
      onCalculationInvalid?.();
      return;
    }
    setResultTab('analysis');
    onCalculate();
  };

  const handleWrapperKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter') return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') {
      e.preventDefault();
      handleCalculateClick();
    }
  };

  const periodTypes: { id: PeriodType; label: string }[] = [
    { id: 'daily', label: t.periodDaily },
    { id: 'monthly', label: t.periodMonthly },
    { id: 'quarterly', label: t.periodQuarterly },
    { id: 'yearly', label: t.periodYearly },
    { id: 'custom', label: t.periodCustom },
  ];

  // Shared 3-mode segmented bar inside top of Step 1 card
  const renderModeTabsSlot = () => (
    <div
      role="tablist"
      aria-label={be.title}
      className="grid grid-cols-1 gap-1.5 rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-input)] p-1 sm:grid-cols-3"
    >
      <button
        type="button"
        role="tab"
        aria-selected={!isMultiProductTabOpen && activeTab === 'required_units'}
        onClick={() => handleSwitchModeTab('required_units')}
        className={`min-h-[42px] truncate rounded-[clamp(0.875rem,2vw,1.125rem)] px-2.5 text-[clamp(0.75rem,2.8vw,0.8125rem)] font-semibold whitespace-nowrap transition-all ${
          !isMultiProductTabOpen && activeTab === 'required_units'
            ? 'liquid-glass-chip text-white'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        {t.modeRequiredUnits}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={!isMultiProductTabOpen && activeTab === 'sales_evaluation'}
        onClick={() => handleSwitchModeTab('sales_evaluation')}
        className={`min-h-[42px] truncate rounded-[clamp(0.875rem,2vw,1.125rem)] px-2.5 text-[clamp(0.75rem,2.8vw,0.8125rem)] font-semibold whitespace-nowrap transition-all ${
          !isMultiProductTabOpen && activeTab === 'sales_evaluation'
            ? 'liquid-glass-chip text-white'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        {t.modeSalesEvaluation}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={isMultiProductTabOpen}
        onClick={handleOpenMultiProductTab}
        className={`min-h-[42px] truncate rounded-[clamp(0.875rem,2vw,1.125rem)] px-2.5 text-[clamp(0.75rem,2.8vw,0.8125rem)] font-semibold whitespace-nowrap transition-all ${
          isMultiProductTabOpen
            ? 'liquid-glass-chip text-[#B6E21E]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        {t.modeProductBasket}
      </button>
    </div>
  );

  const cmReady = liveEvaluated.hasSellingPrice && liveEvaluated.hasVariableInput;
  const chartCurrency = calculatedAnalysis?.currency || activeCurrency;

  useEffect(() => {
    setSimDeltas({
      sellingPrice: null,
      variableCost: null,
      fixedCosts: null,
    });
  }, [
    calculatedAnalysis?.id,
    calculatedAnalysis?.updatedAt,
    calculatedEvaluated?.sellingPrice,
    calculatedEvaluated?.effectiveVariableCost,
    calculatedEvaluated?.effectiveFixedCosts,
    chartCurrency,
  ]);

  const chartSimulatedOverlay: ChartSimulationOverlay | null = useMemo(() => {
    if (!calculatedAnalysis || !calculatedEvaluated) return null;
    const sim = computeWhatIfSimulation({
      analysis: calculatedAnalysis,
      evaluated: calculatedEvaluated,
      deltas: simDeltas,
    });
    if (!sim.isActive) {
      return null;
    }
    return {
      sellingPrice: sim.simulated.sellingPrice,
      effectiveVariableCost: sim.simulated.variableCost,
      effectiveFixedCosts: sim.simulated.fixedCosts,
      isViable: sim.simulated.isViable,
      breakEvenExactUnits: sim.simulated.breakEvenUnits,
    };
  }, [calculatedAnalysis, calculatedEvaluated, simDeltas]);

  // Derived values for Step 2 (strictly from calculated snapshot)
  const calcBepUnits = calculatedEvaluated?.breakEvenUnits ?? null;
  const calcBepSales = calculatedEvaluated?.breakEvenRevenue ?? null;
  const calcCmRatioPct =
    calculatedEvaluated && calculatedEvaluated.sellingPrice > 0
      ? (calculatedEvaluated.contributionMargin /
          calculatedEvaluated.sellingPrice) *
        100
      : null;
  const calcHasTargetProfit = (calculatedAnalysis?.targetProfit ?? 0) > 0;
  const calcMonthlyUnits =
    calculatedAnalysis?.expectedMonthlyUnits ??
    calculatedAnalysis?.expectedUnitsToSell ??
    null;
  const calcHasMonthlyUnits = calcMonthlyUnits !== null && calcMonthlyUnits > 0;
  const calcProfitVal = calculatedEvaluated?.netProfit ?? null;
  const calcProfitIsLoss = calcProfitVal !== null && calcProfitVal < -0.004;
  const calcProfitIsGain = calcProfitVal !== null && calcProfitVal > 0.004;
  const calcProfitHeroColor = calcProfitIsLoss
    ? 'text-[#FF6B63]'
    : calcProfitIsGain
      ? 'text-[#22C55E]'
      : 'text-[#B6E21E]';
  const calcProfitCardColor = calcProfitIsLoss
    ? 'text-[var(--semantic-loss)]'
    : calcProfitIsGain
      ? 'text-[var(--semantic-profit)]'
      : 'text-[var(--semantic-breakeven)]';

  const isNarrowResultsCol = resultsPanelWidth > 0 && resultsPanelWidth < 640;

  const cleanResultSubtitle = [
    calculatedAnalysis?.title,
    calculatedAnalysis?.periodName || calculatedAnalysis?.periodDate,
  ]
    .map((part) => (part || '').replace(/\bT5\b/gi, '').trim())
    .filter(Boolean)
    .join(' · ');

  const renderSensitivityTable = () => {
    if (!calculatedEvaluated) return null;
    if (!calculatedEvaluated.isViable) {
      return (
        <div className="flex flex-col items-center rounded-[var(--bp-card-radius-sm)] border border-[var(--semantic-loss)]/35 bg-[var(--semantic-loss-soft)] p-5 text-center">
          <AlertTriangle className="h-5 w-5 text-[var(--semantic-loss)]" />
          <p className="mt-1.5 text-[13px] font-semibold text-[var(--semantic-loss)]">
            {tt.nonViableTitle}
          </p>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            {tt.nonViableDesc}
          </p>
        </div>
      );
    }
    const showMatrix =
      !isNarrowResultsCol &&
      tableViewMode === 'matrix' &&
      calculatedEvaluated.t5HorizontalColumns.length > 0;

    return (
      <div className="space-y-3">
        {/* View Switch only when results panel is >= 640px wide */}
        {!isNarrowResultsCol &&
          calculatedEvaluated.t5HorizontalColumns.length > 0 && (
            <div className="bp-no-print grid grid-cols-2 gap-1 rounded-[18px] bg-[var(--bg-input)] p-1">
              <button
                type="button"
                onClick={() => setTableViewMode('matrix')}
                className={`min-h-[34px] rounded-[14px] px-2 text-[12px] font-semibold transition-colors ${
                  tableViewMode === 'matrix'
                    ? 'liquid-glass-chip text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {tt.viewMatrix}
              </button>
              <button
                type="button"
                onClick={() => setTableViewMode('vertical')}
                className={`min-h-[34px] rounded-[14px] px-2 text-[12px] font-semibold transition-colors ${
                  tableViewMode === 'vertical'
                    ? 'liquid-glass-chip text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {tt.viewVertical}
              </button>
            </div>
          )}

        {showMatrix ? (
          <div className="overflow-hidden rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] print:!overflow-visible">
            <div className="overflow-x-auto print:!overflow-visible">
              <table className="w-full min-w-[640px] border-collapse text-[12px]">
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  <tr className="h-10 bg-[var(--bg-input)] font-semibold">
                    <th className="sticky start-0 z-10 border-e border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-start whitespace-nowrap text-[var(--text-primary)]">
                      <span>{be.tableCols.volume}</span>
                      <span className="ms-1 text-[0.82em] font-normal text-[var(--text-muted)]">
                        ({c.units})
                      </span>
                    </th>
                    {calculatedEvaluated.t5HorizontalColumns.map((col) => (
                      <td
                        key={`v-${col.colIndex}`}
                        dir="ltr"
                        className="font-num px-3 text-end whitespace-nowrap text-[var(--text-primary)]"
                      >
                        {formatNumber(col.volume, 0)}
                      </td>
                    ))}
                  </tr>
                  <tr className="h-10">
                    <th className="sticky start-0 z-10 border-e border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-start font-medium whitespace-nowrap text-[var(--text-secondary)]">
                      {be.tableCols.revenue}
                    </th>
                    {calculatedEvaluated.t5HorizontalColumns.map((col) => (
                      <td
                        key={`r-${col.colIndex}`}
                        dir="ltr"
                        className="font-num px-3 text-end whitespace-nowrap text-[var(--text-primary)]"
                      >
                        {formatNumber(col.revenue, 0)}
                      </td>
                    ))}
                  </tr>
                  <tr className="h-10">
                    <th className="sticky start-0 z-10 border-e border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-start font-medium whitespace-nowrap text-[var(--text-secondary)]">
                      {be.tableCols.cost}
                    </th>
                    {calculatedEvaluated.t5HorizontalColumns.map((col) => (
                      <td
                        key={`c-${col.colIndex}`}
                        dir="ltr"
                        className="font-num px-3 text-end whitespace-nowrap text-[var(--text-secondary)]"
                      >
                        {formatNumber(col.cost, 0)}
                      </td>
                    ))}
                  </tr>
                  <tr className="h-10">
                    <th className="sticky start-0 z-10 border-e border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-start font-semibold whitespace-nowrap text-[var(--text-primary)]">
                      {be.tableCols.profit}
                    </th>
                    {calculatedEvaluated.t5HorizontalColumns.map((col) => (
                      <td
                        key={`p-${col.colIndex}`}
                        dir="ltr"
                        className={`font-num px-3 text-end font-semibold whitespace-nowrap ${
                          col.profit < -0.004
                            ? 'text-[var(--semantic-loss)]'
                            : col.profit > 0.004
                              ? 'text-[var(--semantic-profit)]'
                              : 'text-[var(--semantic-breakeven)]'
                        }`}
                      >
                        {col.profit < -0.004
                          ? `(${formatNumber(Math.abs(col.profit), 0)})`
                          : formatNumber(col.profit, 0)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="max-h-[min(58dvh,28.75rem)] overflow-auto">
              <table className="w-full min-w-[320px] border-collapse text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-[var(--border-hairline)] bg-[var(--bg-input)]">
                  <tr className="h-10 text-[var(--text-secondary)]">
                    <th className="px-3 text-start font-semibold whitespace-nowrap">
                      <span>{be.tableCols.volume}</span>
                      <span className="ms-1 text-[0.82em] font-normal text-[var(--text-muted)]">
                        ({c.units})
                      </span>
                    </th>
                    <th className="px-3 text-end font-semibold whitespace-nowrap">
                      {be.tableCols.revenue}
                    </th>
                    <th className="px-3 text-end font-semibold whitespace-nowrap">
                      {be.tableCols.cost}
                    </th>
                    <th className="px-3 text-end font-semibold whitespace-nowrap">
                      {be.tableCols.profit}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {calculatedEvaluated.tableRows.map((row) => {
                    const rowProfitColor =
                      row.profit < -0.004
                        ? 'text-[var(--semantic-loss)]'
                        : row.profit > 0.004
                          ? 'text-[var(--semantic-profit)]'
                          : 'text-[var(--semantic-breakeven)]';

                    return (
                      <tr
                        key={row.index}
                        className={`h-[38px] transition-colors ${
                          row.isBreakEvenRow
                            ? 'bg-[#B6E21E]/28 font-semibold dark:bg-[#B6E21E]/22'
                            : 'hover:bg-[var(--bg-input)]/60'
                        }`}
                      >
                        <td className="px-3 text-start whitespace-nowrap">
                          <span
                            dir="ltr"
                            className="font-num text-[var(--text-primary)]"
                          >
                            {formatNumber(row.units, 0)}
                          </span>
                          {row.isBreakEvenRow && (
                            <span className="ms-1.5 text-[10px] font-bold text-[#0B0B0B] dark:text-[#B6E21E]">
                              · {c.bepShort}
                            </span>
                          )}
                        </td>
                        <td
                          dir="ltr"
                          className="font-num px-3 text-end whitespace-nowrap text-[var(--text-primary)]"
                        >
                          {formatNumber(row.totalRevenue, 0)}
                        </td>
                        <td
                          dir="ltr"
                          className="font-num px-3 text-end whitespace-nowrap text-[var(--text-secondary)]"
                        >
                          {formatNumber(row.totalCosts, 0)}
                        </td>
                        <td
                          dir="ltr"
                          className={`font-num px-3 text-end font-semibold whitespace-nowrap ${rowProfitColor}`}
                        >
                          {row.profit < -0.004
                            ? `(${formatNumber(Math.abs(row.profit), 0)})`
                            : formatNumber(row.profit, 0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderSummaryChips = () => {
    if (!calculatedAnalysis || !calculatedEvaluated) return null;
    const modeName =
      calculatedMode === 'required_units'
        ? t.modeRequiredUnits
        : t.modeSalesEvaluation;
    const unitsForSummary =
      calculatedAnalysis.expectedUnitsToSell ??
      calculatedAnalysis.expectedMonthlyUnits ??
      null;

    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">
          {modeName}
        </span>
        <span className="text-[var(--text-muted)]">·</span>
        <span>
          {t.summaryFc}:{' '}
          <strong dir="ltr" className="font-num text-[var(--text-primary)]">
            {formatCurrency(
              calculatedEvaluated.effectiveFixedCosts,
              chartCurrency,
            )}
          </strong>
        </span>
        <span className="text-[var(--text-muted)]">·</span>
        <span>
          {t.summaryR}:{' '}
          <strong dir="ltr" className="font-num text-[var(--text-primary)]">
            {formatCurrency(calculatedEvaluated.sellingPrice, chartCurrency)}
          </strong>
        </span>
        <span className="text-[var(--text-muted)]">·</span>
        <span>
          {t.summaryVc}:{' '}
          <strong dir="ltr" className="font-num text-[var(--text-primary)]">
            {formatCurrency(
              calculatedEvaluated.effectiveVariableCost,
              chartCurrency,
            )}
          </strong>
        </span>
        {unitsForSummary !== null && (
          <>
            <span className="text-[var(--text-muted)]">·</span>
            <span>
              {calculatedMode === 'sales_evaluation'
                ? t.summaryQ
                : t.summaryMonthly}
              :{' '}
              <strong dir="ltr" className="font-num text-[var(--text-primary)]">
                {formatNumber(unitsForSummary, 0)}
              </strong>
            </span>
          </>
        )}
        {calculatedMode === 'required_units' && calcHasTargetProfit && (
          <>
            <span className="text-[var(--text-muted)]">·</span>
            <span>
              {t.summaryTarget}:{' '}
              <strong dir="ltr" className="font-num text-[var(--text-primary)]">
                {formatCurrency(
                  calculatedAnalysis.targetProfit ?? 0,
                  chartCurrency,
                )}
              </strong>
            </span>
          </>
        )}
        {cleanResultSubtitle && (
          <>
            <span className="text-[var(--text-muted)]">·</span>
            <span className="truncate font-medium text-[var(--text-primary)]">
              {cleanResultSubtitle}
            </span>
          </>
        )}
      </div>
    );
  };

  if (isMultiProductTabOpen) {
    return (
      <div
        className={`mx-auto w-full space-y-[var(--bp-section-gap)] ${
          analysisStep === 'results' ? 'max-w-[1100px]' : 'max-w-[720px]'
        }`}
      >
        {analysisStep === 'inputs' && (
          <header className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label={c.back}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-input)]"
            >
              <ArrowLeft
                className="h-5 w-5 rtl:scale-x-[-1]"
                strokeWidth={1.85}
              />
            </button>

            <h1 className="truncate text-[clamp(0.9375rem,3.6vw,1.125rem)] font-bold tracking-tight text-[var(--text-primary)]">
              {be.title}
            </h1>

            <div className="min-w-[44px]" />
          </header>
        )}

        <MultiProductBreakEvenTab
          key="multi-product-tab"
          language={language}
          analysisStep={analysisStep}
          savedAnalyses={multiProductAnalyses}
          basketDraft={basketDraft}
          onChangeBasketDraft={onChangeBasketDraft}
          modeTabsSlot={renderModeTabsSlot()}
          onOpenImportModal={onOpenImportModal}
          onCalculateBasketScreen={onCalculateBasketScreen}
          onOpenSavedBasketScreen={onOpenSavedBasketScreen}
          onReturnToInputs={onReturnToInputs}
          onSaveAnalysis={onSaveMultiProductAnalysis}
          onDeleteAnalysis={onDeleteMultiProductAnalysis}
          onSyncAssistantContext={onSyncMultiProductAssistantContext}
        />
      </div>
    );
  }

  if (analysisStep === 'results' && showSingleStep2 && calculatedAnalysis && calculatedEvaluated) {
    const printDateText = new Intl.DateTimeFormat(
      language === 'ar' ? 'ar-EG' : language === 'de' ? 'de-DE' : 'en-US',
      { year: 'numeric', month: 'short', day: 'numeric' },
    ).format(new Date());

    return (
      <div
        ref={resultsPanelRef}
        className="mx-auto w-full max-w-[1100px] space-y-4"
      >
        {/* Official Print-Only Header */}
        <div className="hidden bp-print-only border-b-2 border-[#0B0B0E] pb-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <BreakPointLogo size={36} />
              <div>
                <p className="text-[11px] font-bold text-[#52525B]">
                  {COPY[language].brand}
                </p>
                <h2 className="text-[18px] font-bold text-[#0B0B0E]">
                  {c.officialReportTitle}
                </h2>
                <p className="text-[12px] font-semibold text-[#374151]">
                  {calculatedMode === 'required_units'
                    ? t.modeRequiredUnits
                    : t.modeSalesEvaluation}
                  {cleanResultSubtitle ? ` · ${cleanResultSubtitle}` : ''}
                </p>
              </div>
            </div>
            <div className="text-end text-[11px] font-medium text-[#374151]">
              <p>
                {c.printedAtLabel}: {printDateText}
              </p>
              <p className="font-num font-bold text-[#0B0B0E]">
                {chartCurrency}
              </p>
            </div>
          </div>
        </div>

        {/* SCREEN 2 Header: Back Arrow + Title + Print + Share + Edit data */}
        <header className="bp-no-print flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => onReturnToInputs?.()}
              aria-label={c.back}
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-input)]"
            >
              <ArrowLeft
                className="h-5 w-5 rtl:scale-x-[-1]"
                strokeWidth={1.85}
              />
            </button>

            <h1 className="truncate text-[clamp(1rem,3.6vw,1.25rem)] font-bold tracking-tight text-[var(--text-primary)]">
              {t.resultsSectionTitle}
            </h1>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-lime)]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{c.printReportPdf}</span>
            </button>

            {onShareViewOnly && (
              <button
                type="button"
                onClick={onShareViewOnly}
                aria-label={c.shareViewOnly}
                title={c.shareViewOnly}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[var(--text-primary)] transition-colors hover:border-[var(--accent-lime)]"
              >
                {shareCopied ? (
                  <Check className="h-4 w-4 text-[var(--semantic-profit)]" />
                ) : (
                  <Share2 className="h-4 w-4" strokeWidth={1.85} />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => onReturnToInputs?.()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-lime)]"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{t.editDataBtn}</span>
            </button>
          </div>
        </header>

        {/* Compact Input Summary Line directly under Header */}
        {renderSummaryChips()}

        {/* Stale Notice if inputs changed */}
        {isChartStale && (
          <div className="bp-no-print flex items-center gap-2 rounded-xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-3.5 py-2.5 text-[12.5px] font-medium text-[#B45309] dark:text-[#FBBF24]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t.valuesChangedNotice}</span>
          </div>
        )}

        {/* ONE Tabs Bar directly under Summary Line */}
        <div
          role="tablist"
          aria-label={t.resultsSectionTitle}
          className="bp-no-print grid grid-cols-3 gap-1 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={resultTab === 'analysis'}
            onClick={() => setResultTab('analysis')}
            className={`min-h-[40px] rounded-[16px] px-2 text-[13px] font-semibold transition-all ${
              resultTab === 'analysis'
                ? 'liquid-glass-chip text-[#B6E21E]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.tabAnalysis}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={resultTab === 'chart'}
            onClick={() => setResultTab('chart')}
            className={`min-h-[40px] rounded-[16px] px-2 text-[13px] font-semibold transition-all ${
              resultTab === 'chart'
                ? 'liquid-glass-chip text-[#B6E21E]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.tabChart}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={resultTab === 'table'}
            onClick={() => setResultTab('table')}
            className={`min-h-[40px] rounded-[16px] px-2 text-[13px] font-semibold transition-all ${
              resultTab === 'table'
                ? 'liquid-glass-chip text-[#B6E21E]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.tabTable}
          </button>
        </div>

        {/* TAB 1: Analysis — Shows EVERYTHING together (Black card + Indicator cards + AnalysisToolsPanel + Chart + Sensitivity Table) */}
        {resultTab === 'analysis' && (
          <div className="space-y-4">
            {/* 1. Black Main-Result Card on Top */}
            {calculatedMode === 'required_units' ? (
              <div className="liquid-glass rounded-[var(--bp-card-radius-sm)] border border-[#B6E21E]/25 bg-[#0B0B0E] p-5 text-white shadow-sm">
                <p className="text-[12px] font-semibold text-white/70">
                  {be.breakEvenUnits}
                </p>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
                  <div
                    dir="ltr"
                    className="font-num text-[clamp(1.75rem,4.5vw,2.35rem)] font-bold tracking-tight text-[#B6E21E]"
                  >
                    {calcBepUnits !== null ? (
                      <UnitValue
                        value={formatNumber(calcBepUnits, 2)}
                        unit={c.units}
                        language={language}
                        unitClassName="text-[0.52em] font-semibold text-white/80"
                      />
                    ) : (
                      '—'
                    )}
                  </div>
                  <div className="text-end">
                    <span className="block text-[11px] font-medium text-white/65">
                      {be.breakEvenSales}
                    </span>
                    <span
                      dir="ltr"
                      className="font-num text-[17px] font-bold text-white"
                    >
                      {calcBepSales !== null
                        ? formatCurrency(calcBepSales, chartCurrency)
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="liquid-glass rounded-[var(--bp-card-radius-sm)] border border-white/10 bg-[#0B0B0E] p-5 text-white shadow-sm">
                <p className="text-[12px] font-semibold text-white/70">
                  {calcProfitIsLoss ? be.results.loss : be.results.profit}
                </p>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
                  <div
                    dir="ltr"
                    className={`font-num text-[clamp(1.75rem,4.5vw,2.35rem)] font-bold tracking-tight ${calcProfitHeroColor}`}
                  >
                    {calcProfitVal !== null
                      ? formatCurrency(calcProfitVal, chartCurrency, {
                          accountingNegative: true,
                        })
                      : '—'}
                  </div>
                  <div className="text-end">
                    <span className="block text-[11px] font-medium text-white/65">
                      {be.breakEvenUnits}
                    </span>
                    <span
                      dir="ltr"
                      className="font-num text-[16px] font-bold text-[#B6E21E]"
                    >
                      {calcBepUnits !== null ? (
                        <UnitValue
                          value={formatNumber(calcBepUnits, 2)}
                          unit={c.units}
                          language={language}
                          unitClassName="text-[0.72em] font-medium text-white/75"
                        />
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Operational Status Banner */}
            {calculatedEvaluated.hasScenarioVolume &&
              calculatedEvaluated.salesStatus && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-[12.5px] font-semibold ${
                    calculatedEvaluated.salesStatus === 'below'
                      ? 'border-[var(--semantic-loss)]/40 bg-[var(--semantic-loss-soft)] text-[var(--semantic-loss)]'
                      : calculatedEvaluated.salesStatus === 'above'
                        ? 'border-[var(--semantic-profit)]/35 bg-[var(--semantic-profit-soft)] text-[var(--semantic-profit)]'
                        : 'border-[#B6E21E]/60 bg-[#F2FCE2] text-[#0B0B0B] dark:border-[#B6E21E]/35 dark:bg-[#B6E21E]/14 dark:text-[#B6E21E]'
                  }`}
                >
                  {calculatedEvaluated.salesStatus === 'above'
                    ? be.statusAbove
                    : calculatedEvaluated.salesStatus === 'at'
                      ? be.statusAt
                      : be.statusBelow}
                </div>
              )}

            {/* 2. Detailed Indicator Cards */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  {be.breakEvenUnits}
                </p>
                <p
                  dir="ltr"
                  className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                >
                  {calcBepUnits !== null ? (
                    <UnitValue
                      value={formatNumber(calcBepUnits, 2)}
                      unit={c.units}
                      language={language}
                      unitClassName="text-[0.75em] font-medium text-[var(--text-secondary)]"
                    />
                  ) : (
                    '—'
                  )}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  {be.breakEvenSales}
                </p>
                <p
                  dir="ltr"
                  className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                >
                  {calcBepSales !== null
                    ? formatCurrency(calcBepSales, chartCurrency)
                    : '—'}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  {be.contributionMarginLabel}
                </p>
                <p
                  dir="ltr"
                  className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                >
                  {formatCurrency(
                    calculatedEvaluated.contributionMargin,
                    chartCurrency,
                    { forceDecimals: true },
                  )}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  {t.cmRatioLabel}
                </p>
                <p
                  dir="ltr"
                  className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                >
                  {calcCmRatioPct !== null
                    ? `${formatNumber(calcCmRatioPct, 1)}%`
                    : '—'}
                </p>
              </div>

              {calculatedMode === 'required_units' && calcHasTargetProfit && (
                <>
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3 sm:col-span-1 lg:col-span-2">
                    <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                      {be.targetVolumeResult}
                    </p>
                    <p
                      dir="ltr"
                      className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                    >
                      {calculatedEvaluated.targetProfitUnits !== null ? (
                        <UnitValue
                          value={formatNumber(
                            calculatedEvaluated.targetProfitUnits,
                            2,
                          )}
                          unit={c.units}
                          language={language}
                          unitClassName="text-[0.75em] font-medium text-[var(--text-secondary)]"
                        />
                      ) : (
                        '—'
                      )}
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3 sm:col-span-1 lg:col-span-2">
                    <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                      {be.targetSalesResult}
                    </p>
                    <p
                      dir="ltr"
                      className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                    >
                      {calculatedEvaluated.targetProfitSales !== null
                        ? formatCurrency(
                            calculatedEvaluated.targetProfitSales,
                            chartCurrency,
                          )
                        : '—'}
                    </p>
                  </div>
                </>
              )}

              {calculatedMode === 'required_units' && calcHasMonthlyUnits && (
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3 sm:col-span-2 lg:col-span-4">
                  <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                    {be.monthsToBreakEven}
                  </p>
                  <p
                    dir="ltr"
                    className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                  >
                    {calculatedEvaluated.monthsToBreakEven !== null
                      ? `${formatNumber(calculatedEvaluated.monthsToBreakEven, 1)} ${rt.monthsSuffix}`
                      : '—'}
                  </p>
                </div>
              )}

              {calculatedMode === 'sales_evaluation' &&
                calculatedEvaluated.hasScenarioVolume && (
                  <>
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                      <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        {be.results.totalRevenue}
                      </p>
                      <p
                        dir="ltr"
                        className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                      >
                        {formatCurrency(
                          calculatedEvaluated.totalRevenue,
                          chartCurrency,
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                      <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        {be.results.totalVariableCost}
                      </p>
                      <p
                        dir="ltr"
                        className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                      >
                        {formatCurrency(
                          calculatedEvaluated.totalVariableCost,
                          chartCurrency,
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                      <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        {be.results.totalCost}
                      </p>
                      <p
                        dir="ltr"
                        className="font-num mt-1 text-[16px] font-bold text-[var(--text-primary)]"
                      >
                        {formatCurrency(
                          calculatedEvaluated.totalCosts,
                          chartCurrency,
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
                      <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        {calcProfitIsLoss ? be.results.loss : be.results.profit}
                      </p>
                      <p
                        dir="ltr"
                        className={`font-num mt-1 text-[16px] font-bold ${calcProfitCardColor}`}
                      >
                        {calcProfitVal !== null
                          ? formatCurrency(calcProfitVal, chartCurrency, {
                              accountingNegative: true,
                            })
                          : '—'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3 sm:col-span-1 lg:col-span-2">
                      <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        {be.marginOfSafetyUnits}
                      </p>
                      <p
                        dir="ltr"
                        className={`font-num mt-1 text-[16px] font-bold ${
                          calculatedEvaluated.marginOfSafetyUnits === null
                            ? 'text-[var(--text-muted)]'
                            : calculatedEvaluated.marginOfSafetyUnits < -0.004
                              ? 'text-[var(--semantic-loss)]'
                              : 'text-[var(--semantic-profit)]'
                        }`}
                      >
                        {calculatedEvaluated.marginOfSafetyUnits !== null ? (
                          <UnitValue
                            value={`${calculatedEvaluated.marginOfSafetyUnits > 0.004 ? '+' : ''}${formatNumber(calculatedEvaluated.marginOfSafetyUnits, 2)}`}
                            unit={c.units}
                            language={language}
                            unitClassName="text-[0.75em] font-medium opacity-75"
                          />
                        ) : (
                          '—'
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3 sm:col-span-1 lg:col-span-2">
                      <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        {be.marginOfSafetyPercent}
                      </p>
                      <p
                        dir="ltr"
                        className={`font-num mt-1 text-[16px] font-bold ${
                          calculatedEvaluated.marginOfSafetyRatio === null
                            ? 'text-[var(--text-muted)]'
                            : calculatedEvaluated.marginOfSafetyRatio < -0.0001
                              ? 'text-[var(--semantic-loss)]'
                              : 'text-[var(--semantic-profit)]'
                        }`}
                      >
                        {calculatedEvaluated.marginOfSafetyRatio !== null
                          ? `${calculatedEvaluated.marginOfSafetyRatio > 0.0001 ? '+' : ''}${formatNumber(calculatedEvaluated.marginOfSafetyRatio * 100, 1)}%`
                          : '—'}
                      </p>
                    </div>
                  </>
                )}
            </div>

            {/* 3. Analysis Decision Tools (Read-Only Margin of Safety Gauge, Smart Advisor & Compact What-If) */}
            <AnalysisToolsPanel
              language={language}
              currency={chartCurrency}
              analysis={calculatedAnalysis}
              evaluated={calculatedEvaluated}
              deltas={simDeltas}
              onChangeDeltas={setSimDeltas}
              onInlineUnitsChange={(units) => {
                if (onInlineUnitsChange) {
                  onInlineUnitsChange(units);
                } else {
                  onChangeDraft((prev) => ({
                    ...prev,
                    expectedUnitsToSell: units,
                    expectedMonthlyUnits: units,
                  }));
                }
              }}
            />

            {/* 4. Interactive Break-Even Chart */}
            <T5Chart
              language={language}
              currency={chartCurrency}
              evaluated={calculatedEvaluated}
              nonViableMessage={be.warnSellingPrice}
              simulatedOverlay={chartSimulatedOverlay}
            />

            {/* 5. Sensitivity Table */}
            {renderSensitivityTable()}
          </div>
        )}

        {/* TAB 2: Chart ONLY */}
        {resultTab === 'chart' && (
          <T5Chart
            language={language}
            currency={chartCurrency}
            evaluated={calculatedEvaluated}
            nonViableMessage={be.warnSellingPrice}
            simulatedOverlay={chartSimulatedOverlay}
          />
        )}

        {/* TAB 3: Table ONLY */}
        {resultTab === 'table' && renderSensitivityTable()}
      </div>
    );
  }

  /* SCREEN 1 — Full-Screen Single-Column Input Form (max-w-[720px]) */
  return (
    <div className="mx-auto w-full max-w-[720px] space-y-[var(--bp-section-gap)]">
      {/* Screen 1 Header */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={c.back}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-input)]"
        >
          <ArrowLeft className="h-5 w-5 rtl:scale-x-[-1]" strokeWidth={1.85} />
        </button>

        <h1 className="truncate text-[clamp(0.9375rem,3.6vw,1.125rem)] font-bold tracking-tight text-[var(--text-primary)]">
          {isEditingExisting ? `${be.title} · ${t.editTitle}` : be.title}
        </h1>

        <div className="min-w-[44px]" />
      </header>

      <div className="w-full space-y-5">
        <div className="min-w-0 space-y-3">
          {/* Compact Utility Action Row Above the Input Card */}
          <div className="relative flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                onLoadSample();
                setAttemptedSubmit(false);
                setRawErrors({});
              }}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[clamp(0.6875rem,2.6vw,0.75rem)] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:px-3"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t.loadSample}</span>
            </button>

            {history.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDupMenuOpen((p) => !p)}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[clamp(0.6875rem,2.6vw,0.75rem)] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:px-3"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t.duplicateFrom}</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>

                {dupMenuOpen && (
                  <div className="absolute start-0 top-10 z-30 max-h-56 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1.5 shadow-xl">
                    {history.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onDuplicatePeriod(item.id);
                          setAttemptedSubmit(false);
                          setRawErrors({});
                          setDupMenuOpen(false);
                        }}
                        className="flex min-h-[38px] w-full flex-col justify-center rounded-xl px-3 py-1.5 text-start hover:bg-[var(--bg-input)]"
                      >
                        <span className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                          {item.title || item.periodName || c.untitled}
                        </span>
                        <span className="truncate text-[11px] text-[var(--text-muted)]">
                          {item.periodName || item.periodDate} · {item.currency}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                onClearFields();
                setAttemptedSubmit(false);
                setRawErrors({});
              }}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[clamp(0.6875rem,2.6vw,0.75rem)] font-medium whitespace-nowrap text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:px-3"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>{t.clearAll}</span>
            </button>

            <button
              type="button"
              onClick={onOpenImportModal}
              className="ms-auto flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[clamp(0.6875rem,2.6vw,0.75rem)] font-medium whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-input)] sm:px-3"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.85} />
              <span>{t.importBtn}</span>
            </button>
          </div>

          {/* STEP 1 — Input Card */}
          <section
            ref={inputCardRef}
            onKeyDown={handleWrapperKeyDown}
            className="space-y-4 rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
          >
            <h2 className="text-[15.5px] font-bold tracking-tight text-[var(--text-primary)]">
              {be.title}
            </h2>

            {/* Segmented Mode Control at Top of Card */}
            {renderModeTabsSlot()}

            {/* Shared Core Inputs */}
            <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)]/40 p-3.5">
              {/* 1. Fixed Cost (FC) + (+) sub-item button */}
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="bp-fc"
                      className="text-[12.5px] font-semibold text-[var(--text-primary)]"
                    >
                      {be.fixedCost}
                    </label>
                    <span
                      dir="ltr"
                      className="font-num text-[11.5px] font-bold text-[var(--text-muted)]"
                    >
                      {be.fixedCostCode}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div
                      dir="ltr"
                      className={`flex min-h-[44px] w-full items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-2.5 sm:w-[9.5rem] ${
                        hasFixedSubItems
                          ? 'bg-[var(--bg-input)] text-[var(--text-primary)]'
                          : 'bg-white focus-within:border-[#0B0B0B] dark:bg-[#1C1C20] dark:focus-within:border-white/50'
                      } ${errors.fixedCosts ? 'ring-1 ring-[var(--semantic-loss)]' : ''}`}
                    >
                      <input
                        id="bp-fc"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        dir="ltr"
                        readOnly={hasFixedSubItems}
                        value={displayedFixedValue}
                        onChange={(e) => {
                          if (!hasFixedSubItems) {
                            handleNumericInput('fixedCosts', e.target.value);
                          }
                        }}
                        aria-label={be.fixedCost}
                        className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                      />
                      <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
                        {activeCurrency}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAddSubItem('fixed')}
                      aria-label={`${be.fixedCost} — ${be.addSubItem}`}
                      title={be.addSubItem}
                      className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[#B6E21E] hover:bg-[#B6E21E]/15"
                    >
                      <Plus className="h-4 w-4" strokeWidth={2.2} />
                    </button>
                  </div>
                </div>

                {hasFixedSubItems && (
                  <div className="space-y-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 p-2.5">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      {be.autoSumHint}
                    </p>
                    {draft.fixedCostItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="grid min-h-[42px] grid-cols-[minmax(0,1fr)_minmax(5.5rem,38%)_auto] items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) =>
                            handleUpdateSubItem('fixed', item.id, {
                              label: e.target.value,
                            })
                          }
                          placeholder={`${be.subItemNamePlaceholder} ${idx + 1}`}
                          className="min-h-[44px] w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-white px-2.5 text-start text-[16px] text-[var(--text-primary)] placeholder:text-[13px] placeholder:text-[var(--text-muted)] focus:border-[#0B0B0B] focus:outline-none dark:bg-[#1C1C20] dark:focus:border-white/50"
                        />
                        <div
                          dir="ltr"
                          className="flex min-h-[44px] items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-white px-2 focus-within:border-[#0B0B0B] dark:bg-[#1C1C20] dark:focus-within:border-white/50"
                        >
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            dir="ltr"
                            value={item.amount ?? ''}
                            onChange={(e) =>
                              handleUpdateSubItem('fixed', item.id, {
                                amountRaw: e.target.value,
                              })
                            }
                            placeholder={be.subItemAmountPlaceholder}
                            className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveSubItem('fixed', item.id)}
                          aria-label={c.remove}
                          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--semantic-loss-soft)] hover:text-[var(--semantic-loss)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAddSubItem('fixed')}
                      className="inline-flex min-h-[30px] items-center gap-1 px-1 text-[11.5px] font-semibold text-[var(--text-primary)] hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{be.addSubItem}</span>
                    </button>
                  </div>
                )}

                {errors.fixedCosts && (
                  <p className="px-1 text-[11px] font-medium text-[var(--semantic-loss)]">
                    {errors.fixedCosts}
                  </p>
                )}
              </div>

              {/* 2. Revenue per unit (R) */}
              <div className="space-y-1">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="bp-r"
                      className="text-[12.5px] font-semibold text-[var(--text-primary)]"
                    >
                      {be.revenuePerUnit}
                    </label>
                    <span
                      dir="ltr"
                      className="font-num text-[11.5px] font-bold text-[var(--text-muted)]"
                    >
                      {be.revenuePerUnitCode}
                    </span>
                  </div>

                  <div
                    dir="ltr"
                    className={`flex min-h-[44px] w-full items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-white px-2.5 focus-within:border-[#0B0B0B] sm:w-[12.6rem] dark:bg-[#1C1C20] dark:focus-within:border-white/50 ${
                      errors.sellingPricePerUnit || hasContributionWarning
                        ? 'ring-1 ring-[var(--semantic-loss)]'
                        : ''
                    }`}
                  >
                    <input
                      id="bp-r"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      dir="ltr"
                      value={draft.sellingPricePerUnit ?? ''}
                      onChange={(e) =>
                        handleNumericInput('sellingPricePerUnit', e.target.value)
                      }
                      aria-label={be.revenuePerUnit}
                      className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                    />
                    <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
                      {activeCurrency}
                    </span>
                  </div>
                </div>
                {errors.sellingPricePerUnit && !hasContributionWarning && (
                  <p className="px-1 text-[11px] font-medium text-[var(--semantic-loss)]">
                    {errors.sellingPricePerUnit}
                  </p>
                )}
              </div>

              {/* 3. Variable Cost per Unit (VC) + (+) sub-item button */}
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="bp-vc"
                      className="text-[12.5px] font-semibold text-[var(--text-primary)]"
                    >
                      {be.variableCostPerUnit}
                    </label>
                    <span
                      dir="ltr"
                      className="font-num text-[11.5px] font-bold text-[var(--text-muted)]"
                    >
                      {be.variableCostCode}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div
                      dir="ltr"
                      className={`flex min-h-[44px] w-full items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-2.5 sm:w-[9.5rem] ${
                        hasVarSubItems
                          ? 'bg-[var(--bg-input)] text-[var(--text-primary)]'
                          : 'bg-white focus-within:border-[#0B0B0B] dark:bg-[#1C1C20] dark:focus-within:border-white/50'
                      } ${
                        errors.variableCostPerUnit
                          ? 'ring-1 ring-[var(--semantic-loss)]'
                          : ''
                      }`}
                    >
                      <input
                        id="bp-vc"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        dir="ltr"
                        readOnly={hasVarSubItems}
                        value={displayedVarValue}
                        onChange={(e) => {
                          if (!hasVarSubItems) {
                            handleNumericInput(
                              'variableCostPerUnit',
                              e.target.value,
                            );
                          }
                        }}
                        aria-label={be.variableCostPerUnit}
                        className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                      />
                      <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
                        {activeCurrency}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAddSubItem('variable')}
                      aria-label={`${be.variableCostPerUnit} — ${be.addSubItem}`}
                      title={be.addSubItem}
                      className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[#B6E21E] hover:bg-[#B6E21E]/15"
                    >
                      <Plus className="h-4 w-4" strokeWidth={2.2} />
                    </button>
                  </div>
                </div>

                {hasVarSubItems && (
                  <div className="space-y-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 p-2.5">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">
                      {be.autoSumHint}
                    </p>
                    {draft.variableCostItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="grid min-h-[42px] grid-cols-[minmax(0,1fr)_minmax(5.5rem,38%)_auto] items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) =>
                            handleUpdateSubItem('variable', item.id, {
                              label: e.target.value,
                            })
                          }
                          placeholder={`${be.subItemNamePlaceholder} ${idx + 1}`}
                          className="min-h-[44px] w-full min-w-0 rounded-lg border border-[var(--border-hairline)] bg-white px-2.5 text-start text-[16px] text-[var(--text-primary)] placeholder:text-[13px] placeholder:text-[var(--text-muted)] focus:border-[#0B0B0B] focus:outline-none dark:bg-[#1C1C20] dark:focus:border-white/50"
                        />
                        <div
                          dir="ltr"
                          className="flex min-h-[44px] items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-white px-2 focus-within:border-[#0B0B0B] dark:bg-[#1C1C20] dark:focus-within:border-white/50"
                        >
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            dir="ltr"
                            value={item.amount ?? ''}
                            onChange={(e) =>
                              handleUpdateSubItem('variable', item.id, {
                                amountRaw: e.target.value,
                              })
                            }
                            placeholder={be.subItemAmountPlaceholder}
                            className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveSubItem('variable', item.id)}
                          aria-label={c.remove}
                          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--semantic-loss-soft)] hover:text-[var(--semantic-loss)]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleAddSubItem('variable')}
                      className="inline-flex min-h-[30px] items-center gap-1 px-1 text-[11.5px] font-semibold text-[var(--text-primary)] hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{be.addSubItem}</span>
                    </button>
                  </div>
                )}

                {errors.variableCostPerUnit && (
                  <p className="px-1 text-[11px] font-medium text-[var(--semantic-loss)]">
                    {errors.variableCostPerUnit}
                  </p>
                )}
              </div>

              {/* R <= VC Red Warning Banner */}
              {hasContributionWarning && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[var(--semantic-loss)]/40 bg-[var(--semantic-loss-soft)] px-3 py-2.5 text-[12px] text-[var(--semantic-loss)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="font-semibold leading-snug">
                    {be.warnSellingPrice}
                  </p>
                </div>
              )}

              {/* Unit Contribution Margin (shown in BOTH single-product tabs) */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#B6E21E]/60 bg-[#F2FCE2] px-3.5 py-2.5 text-[12.5px] dark:border-[#B6E21E]/35 dark:bg-[#B6E21E]/14">
                <span className="font-semibold text-[#0B0B0B] dark:text-white">
                  {be.contributionMarginLabel}
                </span>
                <span
                  dir="ltr"
                  className={`font-num shrink-0 font-bold ${
                    cmReady && liveEvaluated.contributionMargin <= 0
                      ? 'text-[var(--semantic-loss)]'
                      : 'text-[#0B0B0B] dark:text-[#B6E21E]'
                  }`}
                >
                  {cmReady
                    ? formatCurrency(
                        liveEvaluated.contributionMargin,
                        activeCurrency,
                        { forceDecimals: true },
                      )
                    : '—'}
                </span>
              </div>

              {/* 4. ONE Shared Units Field (label swaps per mode, value synced) */}
              <div className="space-y-1">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                  <label
                    htmlFor="bp-shared-units"
                    className="text-[12.5px] font-semibold text-[var(--text-primary)]"
                  >
                    {activeTab === 'sales_evaluation'
                      ? be.unitsSold
                      : be.expectedMonthlyUnits}{' '}
                    <span
                      className={`text-[11px] font-medium ${
                        activeTab === 'sales_evaluation'
                          ? 'text-[var(--semantic-loss)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {activeTab === 'sales_evaluation'
                        ? be.requiredTag
                        : be.optionalTag}
                    </span>
                  </label>

                  <div
                    dir="ltr"
                    className={`flex min-h-[44px] w-full items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-white px-2.5 focus-within:border-[#0B0B0B] sm:w-[12.6rem] dark:bg-[#1C1C20] dark:focus-within:border-white/50 ${
                      errors.expectedUnitsToSell
                        ? 'ring-1 ring-[var(--semantic-loss)]'
                        : ''
                    }`}
                  >
                    <input
                      id="bp-shared-units"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      dir="ltr"
                      value={sharedUnitsValue ?? ''}
                      onChange={(e) => handleSharedUnitsInput(e.target.value)}
                      aria-label={
                        activeTab === 'sales_evaluation'
                          ? be.unitsSold
                          : be.expectedMonthlyUnits
                      }
                      className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                    />
                    <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
                      {activeTab === 'sales_evaluation'
                        ? c.units
                        : be.unitsPerMonthTag}
                    </span>
                  </div>
                </div>
                {activeTab === 'required_units' && (
                  <p className="px-1 text-[11px] leading-snug text-[var(--text-muted)]">
                    {be.expectedMonthlyUnitsHelper}
                  </p>
                )}
                {errors.expectedUnitsToSell && (
                  <p className="px-1 text-[11px] font-medium text-[var(--semantic-loss)]">
                    {errors.expectedUnitsToSell}
                  </p>
                )}
              </div>

              {/* 5. Target Profit (optional) — Required Units only */}
              {activeTab === 'required_units' && (
                <div className="space-y-1">
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-2">
                    <label
                      htmlFor="bp-target-profit"
                      className="text-[12.5px] font-semibold text-[var(--text-primary)]"
                    >
                      {be.targetProfitInput}
                    </label>

                    <div
                      dir="ltr"
                      className="flex min-h-[44px] w-full items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-white px-2.5 focus-within:border-[#0B0B0B] sm:w-[12.6rem] dark:bg-[#1C1C20] dark:focus-within:border-white/50"
                    >
                      <input
                        id="bp-target-profit"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        dir="ltr"
                        value={draft.targetProfit ?? ''}
                        onChange={(e) =>
                          handleNumericInput('targetProfit', e.target.value)
                        }
                        aria-label={be.targetProfitInput}
                        className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                      />
                      <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
                        {activeCurrency}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Period & Currency Fields */}
            <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)]/25 p-3.5">
              <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                {t.sectionPeriod}
              </span>

              <div className="rounded-xl bg-[var(--bg-input)] px-3 py-1.5">
                <label
                  htmlFor="bp-title"
                  className="block text-[11px] font-medium text-[var(--text-muted)]"
                >
                  {c.titleLabel}
                </label>
                <input
                  id="bp-title"
                  type="text"
                  value={draft.title}
                  onChange={(e) =>
                    onChangeDraft((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder={c.titlePlaceholder}
                  className="min-h-[42px] w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-[20px] bg-[var(--bg-input)] p-1 sm:grid-cols-5">
                {periodTypes.map((pt) => {
                  const active = normalizedPeriod === pt.id;
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() =>
                        onChangeDraft((prev) => ({ ...prev, periodType: pt.id }))
                      }
                      className={`min-h-[36px] truncate rounded-[16px] px-1.5 text-[11.5px] font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'liquid-glass-chip text-white'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {pt.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl bg-[var(--bg-input)] px-3 py-1.5">
                  <label
                    htmlFor="bp-period-name"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {normalizedPeriod === 'custom'
                      ? t.periodCustomLabel
                      : t.periodNameLabel}
                  </label>
                  <input
                    id="bp-period-name"
                    type="text"
                    value={
                      normalizedPeriod === 'custom'
                        ? draft.periodCustomLabel || draft.periodName
                        : draft.periodName
                    }
                    onChange={(e) =>
                      onChangeDraft((prev) => ({
                        ...prev,
                        periodName: e.target.value,
                        periodCustomLabel:
                          normalizedPeriod === 'custom'
                            ? e.target.value
                            : prev.periodCustomLabel,
                      }))
                    }
                    placeholder={
                      normalizedPeriod === 'custom'
                        ? t.periodCustomPlaceholder
                        : t.periodNamePlaceholder
                    }
                    className="min-h-[42px] w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                </div>

                <div className="rounded-xl bg-[var(--bg-input)] px-3 py-1.5">
                  <label
                    htmlFor="bp-period-date"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {t.periodDateLabel}
                  </label>
                  <input
                    id="bp-period-date"
                    type={
                      normalizedPeriod === 'daily' || normalizedPeriod === 'custom'
                        ? 'date'
                        : 'month'
                    }
                    value={
                      normalizedPeriod === 'daily' || normalizedPeriod === 'custom'
                        ? draft.periodDate.length === 7
                          ? `${draft.periodDate}-01`
                          : draft.periodDate
                        : draft.periodDate.slice(0, 7)
                    }
                    onChange={(e) =>
                      onChangeDraft((prev) => ({
                        ...prev,
                        periodDate: e.target.value,
                      }))
                    }
                    className="font-num min-h-[42px] w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] focus:outline-none"
                  />
                </div>
              </div>

              {normalizedPeriod === 'custom' && (
                <div className="rounded-xl bg-[var(--bg-input)] px-3 py-1.5">
                  <label
                    htmlFor="bp-period-end-date"
                    className="block text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {t.periodEndDateLabel}
                  </label>
                  <input
                    id="bp-period-end-date"
                    type="date"
                    value={draft.periodEndDate ?? ''}
                    onChange={(e) =>
                      onChangeDraft((prev) => ({
                        ...prev,
                        periodEndDate: e.target.value,
                      }))
                    }
                    className="font-num min-h-[42px] w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid grid-cols-6 gap-1 rounded-[20px] bg-[var(--bg-input)] p-1">
                {CURRENCIES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() =>
                      onChangeDraft((prev) => ({ ...prev, currency: code }))
                    }
                    className={`font-num min-h-[34px] rounded-[16px] px-0.5 text-[clamp(0.625rem,2.5vw,0.72rem)] font-semibold transition-colors ${
                      activeCurrency === code
                        ? 'liquid-glass-chip text-[#B6E21E]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>

              <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2">
                <textarea
                  rows={2}
                  value={draft.notes}
                  onChange={(e) =>
                    onChangeDraft((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  placeholder={c.notesPlaceholder}
                  className="w-full resize-y bg-transparent text-start text-[14px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>
            </div>

            {/* Collapsible Section: Chart & table settings (collapsed by default) */}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)]/30">
              <button
                type="button"
                aria-expanded={chartSettingsOpen}
                onClick={() => setChartSettingsOpen((prev) => !prev)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-start text-[13px] font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                <span>{t.chartTableSettings}</span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                    chartSettingsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {chartSettingsOpen && (
                <div className="border-t border-[var(--border-hairline)] px-3.5 py-3">
                  <div dir="ltr" className="grid grid-cols-2 gap-2">
                    <div className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-white px-2 focus-within:border-[#0B0B0B] sm:gap-1.5 sm:px-2.5 dark:bg-[#1C1C20] dark:focus-within:border-white/50">
                      <label
                        htmlFor="bp-start"
                        dir="ltr"
                        className="shrink-0 text-[11px] font-semibold text-[var(--text-muted)] sm:text-[11.5px]"
                      >
                        {be.startLabel}
                      </label>
                      <input
                        id="bp-start"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        dir="ltr"
                        value={draft.tableStart ?? ''}
                        onChange={(e) =>
                          handleNumericInput('tableStart', e.target.value)
                        }
                        className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                      />
                    </div>

                    <div className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-white px-2 focus-within:border-[#0B0B0B] sm:gap-1.5 sm:px-2.5 dark:bg-[#1C1C20] dark:focus-within:border-white/50">
                      <label
                        htmlFor="bp-step"
                        dir="ltr"
                        className="shrink-0 text-[11px] font-semibold text-[var(--text-muted)] sm:text-[11.5px]"
                      >
                        {be.stepLabel}
                      </label>
                      <input
                        id="bp-step"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        dir="ltr"
                        value={draft.tableStep ?? ''}
                        onChange={(e) =>
                          handleNumericInput('tableStep', e.target.value)
                        }
                        className="font-num min-h-[44px] w-full min-w-0 bg-transparent text-right text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {hasAnyError && attemptedSubmit && (
              <p className="px-1 text-center text-[12px] font-medium text-[var(--semantic-loss)]">
                {t.fixErrorsBanner}
              </p>
            )}

            {/* Primary Full-Width Calculate Button (disabled until required fields of active mode are valid) */}
            <button
              type="button"
              disabled={!isSingleFormValid}
              onClick={handleCalculateClick}
              className="liquid-glass-btn min-h-[52px] w-full rounded-[22px] text-[15px] font-semibold text-white transition-all active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
            >
              {t.calculate}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
