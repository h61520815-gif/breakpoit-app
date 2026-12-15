import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  Copy,
  CopyPlus,
  Edit3,
  FolderOpen,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { UnitValue, renderUnitAwareText } from '../UnitValue';
import {
  SavedScenarioPlan,
  SavedScenarioSet,
  ScenarioPlanInputs,
} from '../../engines/analysisTypes';
import {
  ComparisonRowKey,
  ScenarioPlanMetrics,
  clonePlan,
  compareScenarioPlans,
  createEmptyScenarioPlan,
  formatExactCurrency,
  formatExactUnits,
} from '../../engines/scenarioComparison';
import { COPY } from '../../i18n/translations';
import {
  CURRENCY_CONFIG,
  CurrencyCode,
  Language,
  formatNumber,
} from '../../utils/formatters';

interface ScenariosScreenProps {
  language: Language;
  defaultCurrency: CurrencyCode;
  savedScenarioSets: SavedScenarioSet[];
  initialScenarioSet?: SavedScenarioSet | null;
  onSaveScenarioSet: (scenarioSet: SavedScenarioSet) => void;
  onDeleteScenarioSet: (id: string) => void;
  onExportPlanBAsNewAnalysis: (
    planB: ScenarioPlanInputs,
    planCurrency: CurrencyCode,
  ) => void;
  onBack: () => void;
}

function parsePlanNumericInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

const CURRENCY_CODES: CurrencyCode[] = ['EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'];

export function ScenariosScreen({
  language,
  defaultCurrency,
  savedScenarioSets,
  initialScenarioSet = null,
  onSaveScenarioSet,
  onDeleteScenarioSet,
  onExportPlanBAsNewAnalysis,
  onBack,
}: ScenariosScreenProps) {
  const t = COPY[language].scenarios;
  const c = COPY[language].common;
  const unitWord = c.unitsShort;

  // Standalone Plan A & Plan B state — ALWAYS starts completely empty unless explicitly opened from History
  const [planA, setPlanA] = useState<SavedScenarioPlan>(() =>
    initialScenarioSet ? clonePlan(initialScenarioSet.planA) : createEmptyScenarioPlan(''),
  );
  const [planB, setPlanB] = useState<SavedScenarioPlan>(() =>
    initialScenarioSet ? clonePlan(initialScenarioSet.planB) : createEmptyScenarioPlan(''),
  );
  const [scenarioCurrency, setScenarioCurrency] = useState<CurrencyCode>(
    () => initialScenarioSet?.currency || defaultCurrency,
  );
  const [activeSetId, setActiveSetId] = useState<string | null>(
    () => initialScenarioSet?.id ?? null,
  );
  const [comparisonTitle, setComparisonTitle] = useState(
    () => initialScenarioSet?.title ?? '',
  );

  const [savedFeedback, setSavedFeedback] = useState(false);
  const [exportedFeedback, setExportedFeedback] = useState(false);

  // Inline rename state for "My saved comparisons"
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const appliedInitialSetRef = useRef<string | null>(
    initialScenarioSet ? `${initialScenarioSet.id}:${initialScenarioSet.updatedAt}` : null,
  );
  useEffect(() => {
    if (!initialScenarioSet) return;
    const key = `${initialScenarioSet.id}:${initialScenarioSet.updatedAt}`;
    if (appliedInitialSetRef.current === key) return;
    appliedInitialSetRef.current = key;
    setPlanA(clonePlan(initialScenarioSet.planA));
    setPlanB(clonePlan(initialScenarioSet.planB));
    setScenarioCurrency(initialScenarioSet.currency || defaultCurrency);
    setActiveSetId(initialScenarioSet.id);
    setComparisonTitle(initialScenarioSet.title);
    setRenamingId(null);
  }, [initialScenarioSet, defaultCurrency]);

  const currSymbol = CURRENCY_CONFIG[scenarioCurrency].symbol.trim();

  const updatePlanNumeric = (
    target: 'A' | 'B',
    field: 'fixedCosts' | 'sellingPricePerUnit' | 'variableCostPerUnit' | 'unitsSold',
    raw: string,
  ) => {
    const parsed = parsePlanNumericInput(raw);
    if (target === 'A') {
      setPlanA((prev) => ({ ...prev, [field]: parsed }));
    } else {
      setPlanB((prev) => ({ ...prev, [field]: parsed }));
    }
  };

  const updatePlanName = (target: 'A' | 'B', value: string) => {
    const clean = value.slice(0, 120);
    if (target === 'A') {
      setPlanA((prev) => ({ ...prev, name: clean }));
    } else {
      setPlanB((prev) => ({ ...prev, name: clean }));
    }
  };

  const handleClearFields = () => {
    setPlanA(createEmptyScenarioPlan(''));
    setPlanB(createEmptyScenarioPlan(''));
    setActiveSetId(null);
    setComparisonTitle('');
  };

  const comparisonResult = useMemo(
    () => compareScenarioPlans(planA, planB, scenarioCurrency, language),
    [planA, planB, scenarioCurrency, language],
  );

  const rowLabelMap: Record<ComparisonRowKey, string> = {
    contribution_margin: t.rowCm,
    cm_ratio: t.rowCmRatio,
    bep_units: t.rowBepUnits,
    bep_value: t.rowBepValue,
    total_revenue: t.rowRevenue,
    total_variable_cost: t.rowTvc,
    total_cost: t.rowTotalCost,
    net_profit: t.rowNetProfit,
    margin_of_safety: t.rowMos,
  };

  const resolveAutoComparisonTitle = (): string => {
    const manual = comparisonTitle.trim();
    if (manual) return manual.slice(0, 140);
    const nameA = planA.name.trim() || t.planALabel;
    const nameB = planB.name.trim() || t.planBLabel;
    if (planA.name.trim() || planB.name.trim()) {
      return `${nameA} vs ${nameB}`.slice(0, 140);
    }
    const dateLabel = new Date().toISOString().slice(0, 10);
    return `${c.untitledAnalysis} ${dateLabel}`.slice(0, 140);
  };

  const handleSaveComparisonClick = () => {
    const now = new Date().toISOString();
    const existing = activeSetId
      ? savedScenarioSets.find((s) => s.id === activeSetId)
      : undefined;

    const record: SavedScenarioSet = {
      id: existing
        ? existing.id
        : `scn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: resolveAutoComparisonTitle(),
      currency: scenarioCurrency,
      planA: clonePlan(planA),
      planB: clonePlan(planB),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    onSaveScenarioSet(record);
    setActiveSetId(record.id);
    if (comparisonTitle.trim()) {
      setComparisonTitle(record.title);
    }
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2000);
  };

  const handleExportPlanBClick = () => {
    onExportPlanBAsNewAnalysis(clonePlan(planB), scenarioCurrency);
    setExportedFeedback(true);
    window.setTimeout(() => setExportedFeedback(false), 2200);
  };

  const handleOpenSavedSet = (setItem: SavedScenarioSet) => {
    setPlanA(clonePlan(setItem.planA));
    setPlanB(clonePlan(setItem.planB));
    setScenarioCurrency(setItem.currency || defaultCurrency);
    setActiveSetId(setItem.id);
    setComparisonTitle(setItem.title);
    setRenamingId(null);
  };

  const handleDuplicateSavedSet = (setItem: SavedScenarioSet) => {
    const now = new Date().toISOString();
    const duplicated: SavedScenarioSet = {
      id: `scn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${setItem.title || t.defaultSetTitle} (${t.copySuffix})`.slice(0, 140),
      currency: setItem.currency,
      planA: clonePlan(setItem.planA),
      planB: clonePlan(setItem.planB),
      createdAt: now,
      updatedAt: now,
    };
    onSaveScenarioSet(duplicated);
  };

  const handleCommitRename = (setItem: SavedScenarioSet) => {
    const clean = renameDraft.trim().slice(0, 140);
    if (!clean) {
      setRenamingId(null);
      return;
    }
    const updated: SavedScenarioSet = {
      ...setItem,
      title: clean,
      updatedAt: new Date().toISOString(),
    };
    onSaveScenarioSet(updated);
    if (activeSetId === setItem.id) {
      setComparisonTitle(clean);
    }
    setRenamingId(null);
  };

  const handleDeleteSavedSet = (id: string) => {
    onDeleteScenarioSet(id);
    if (activeSetId === id) {
      setActiveSetId(null);
    }
    if (renamingId === id) {
      setRenamingId(null);
    }
  };

  const renderPlanCard = (
    target: 'A' | 'B',
    defaultLabel: string,
    plan: SavedScenarioPlan,
    hasWarn: boolean,
  ) => {
    const numericFields: {
      key: 'fixedCosts' | 'sellingPricePerUnit' | 'variableCostPerUnit' | 'unitsSold';
      label: string;
      unitTag: string;
    }[] = [
      { key: 'fixedCosts', label: t.planInputFc, unitTag: currSymbol },
      { key: 'sellingPricePerUnit', label: t.planInputR, unitTag: currSymbol },
      { key: 'variableCostPerUnit', label: t.planInputVc, unitTag: currSymbol },
      { key: 'unitsSold', label: t.planInputQ, unitTag: unitWord },
    ];

    const isWinnerCard =
      comparisonResult.winner === target && !comparisonResult.hasWarning;

    return (
      <div
        className={`min-w-0 space-y-3 rounded-[var(--bp-card-radius)] border p-[var(--bp-card-pad)] transition-colors ${
          isWinnerCard
            ? 'border-[#B6E21E] bg-[var(--bg-surface)] shadow-[0_0_0_1px_rgba(182,226,30,0.22)]'
            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[12px] font-bold ${
                target === 'B'
                  ? 'bg-[#B6E21E] text-[#0B0B0B]'
                  : 'bg-[#0B0B0E] text-white dark:bg-white/15'
              }`}
            >
              {target}
            </span>
            <h3 className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
              {defaultLabel}
            </h3>
          </div>

          {isWinnerCard && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#B6E21E]/20 px-2 py-0.5 text-[10.5px] font-bold text-[#658405] dark:text-[#B6E21E]">
              <Award className="h-3 w-3" />
              <span>{t.betterBadge}</span>
            </span>
          )}
        </div>

        {/* Scenario Name Input */}
        <label className="block space-y-1">
          <span className="block truncate text-[11.5px] font-medium text-[var(--text-secondary)]">
            {t.scenarioNameLabel}
          </span>
          <input
            type="text"
            maxLength={120}
            value={plan.name}
            onChange={(e) => updatePlanName(target, e.target.value)}
            placeholder={
              target === 'A'
                ? t.scenarioNamePlaceholderA
                : t.scenarioNamePlaceholderB
            }
            className="min-h-[44px] w-full min-w-0 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2 text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#0B0B0B] focus:outline-none dark:focus:border-[#B6E21E]"
          />
        </label>

        {/* Numeric Inputs (FC, R, VC, Q) */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {numericFields.map(({ key, label, unitTag }) => {
            const val = plan[key];
            return (
              <label key={key} className="block min-w-0 space-y-1">
                <span className="block truncate text-[11.5px] font-medium text-[var(--text-secondary)]">
                  {label}
                </span>
                <div className="flex min-h-[44px] items-center overflow-hidden rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 focus-within:border-[#0B0B0B] dark:focus-within:border-[#B6E21E]">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    dir="ltr"
                    value={val === null ? '' : String(val)}
                    onChange={(e) => updatePlanNumeric(target, key, e.target.value)}
                    placeholder="—"
                    className="font-num w-full min-w-0 bg-transparent py-2 text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                  <span className="ms-2 shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
                    {unitTag}
                  </span>
                </div>
              </label>
            );
          })}
        </div>

        {hasWarn && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--semantic-loss)]/35 bg-[var(--semantic-loss-soft)] px-3 py-2 text-[12px] font-medium text-[var(--semantic-loss)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t.warnSellingPrice}</span>
          </div>
        )}
      </div>
    );
  };

  const renderDetailsBlock = (
    target: 'A' | 'B',
    defaultLabel: string,
    plan: SavedScenarioPlan,
    metrics: ScenarioPlanMetrics,
  ) => {
    const planDisplayName = plan.name.trim();
    const profitColorClass =
      metrics.netProfit === null
        ? 'text-[var(--text-primary)]'
        : metrics.netProfit > 0.004
          ? 'text-[var(--semantic-profit)]'
          : metrics.netProfit < -0.004
            ? 'text-[var(--semantic-loss)]'
            : 'text-[var(--text-primary)]';

    return (
      <div
        className={`min-w-0 rounded-[20px] border p-4 ${
          target === 'B'
            ? 'border-[#B6E21E]/35 bg-[#B6E21E]/[0.05] dark:bg-[#B6E21E]/[0.04]'
            : 'border-[var(--border-hairline)] bg-[var(--bg-input)]/55'
        }`}
      >
        {/* Plan Identity Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${
                target === 'B'
                  ? 'bg-[#B6E21E] text-[#0B0B0B]'
                  : 'bg-[#0B0B0E] text-white dark:bg-white/15'
              }`}
            >
              {target}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                {planDisplayName || defaultLabel}
              </p>
              {planDisplayName && (
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  {defaultLabel}
                </p>
              )}
            </div>
          </div>
          <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
            {scenarioCurrency}
          </span>
        </div>

        {/* Inputs Section */}
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
            {t.detailsInputsLabel}
          </p>
          <div className="divide-y divide-[var(--border-hairline)]/60 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3">
            <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
              <span className="text-[var(--text-secondary)]">{t.planInputFc}</span>
              <span dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                {metrics.hasFC
                  ? formatExactCurrency(metrics.fc, scenarioCurrency)
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
              <span className="text-[var(--text-secondary)]">{t.planInputR}</span>
              <span dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                {metrics.hasR
                  ? formatExactCurrency(metrics.r, scenarioCurrency)
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
              <span className="text-[var(--text-secondary)]">{t.planInputVc}</span>
              <span dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                {metrics.hasVC
                  ? formatExactCurrency(metrics.vc, scenarioCurrency)
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
              <span className="text-[var(--text-secondary)]">{t.planInputQ}</span>
              <span dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                {metrics.hasQ && metrics.q !== null ? (
                  <UnitValue
                    value={formatNumber(metrics.q, 2)}
                    unit={unitWord}
                    language={language}
                    unitClassName="text-[0.8em] font-medium text-[var(--text-muted)]"
                  />
                ) : (
                  '—'
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Key Results Section */}
        <div className="mt-3 border-t border-[var(--border-hairline)] pt-3 space-y-2">
          <p className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
            {t.detailsResultsLabel}
          </p>
          <div className="divide-y divide-[var(--border-hairline)]/60 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3">
            <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
              <span className="text-[var(--text-secondary)]">{t.rowCm}</span>
              <span dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                {metrics.contributionMargin !== null
                  ? formatExactCurrency(metrics.contributionMargin, scenarioCurrency, {
                      accountingNegative: true,
                    })
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
              <span className="text-[var(--text-secondary)]">{t.rowBepUnits}</span>
              <span dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                {metrics.breakEvenExact !== null
                  ? renderUnitAwareText(
                      formatExactUnits(metrics.breakEvenExact, language),
                      language,
                    )
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
              <span className="font-semibold text-[var(--text-primary)]">
                {t.rowNetProfit}
              </span>
              <span dir="ltr" className={`font-num font-bold ${profitColorClass}`}>
                {metrics.netProfit !== null
                  ? formatExactCurrency(metrics.netProfit, scenarioCurrency, {
                      accountingNegative: true,
                    })
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full max-w-full space-y-[var(--bp-section-gap)]">
      {/* Screen Header */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={c.back}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
        >
          <ArrowLeft className="h-5 w-5 rtl:scale-x-[-1]" strokeWidth={1.85} />
        </button>

        <h1 className="truncate text-[clamp(1rem,3vw,1.0625rem)] font-semibold text-[var(--text-primary)]">
          {t.title}
        </h1>

        <div className="w-[44px]" />
      </header>

      {/* =================================================================== */}
      {/* STANDALONE PLAN A vs PLAN B WORKSPACE                               */}
      {/* =================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
              {t.compSectionTitle}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
              {t.compSectionSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={COPY[language].newAnalysis.currencyLabel}
              value={scenarioCurrency}
              onChange={(e) => setScenarioCurrency(e.target.value as CurrencyCode)}
              className="min-h-[38px] rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[13px] font-semibold text-[var(--text-primary)] focus:border-[#0B0B0B] focus:outline-none dark:focus:border-[#B6E21E]"
            >
              {CURRENCY_CODES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleClearFields}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t.clearFieldsBtn}</span>
            </button>
          </div>
        </div>

        {/* Plan A & Plan B Independent Input Cards */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {renderPlanCard(
            'A',
            t.planALabel,
            planA,
            comparisonResult.evalA.isNonViableWarning,
          )}
          {renderPlanCard(
            'B',
            t.planBLabel,
            planB,
            comparisonResult.evalB.isNonViableWarning,
          )}
        </div>

        {/* ================================================================= */}
        {/* MAIN COMPARISON TABLE (9 Exact Metrics in Fixed Columns)          */}
        {/* ================================================================= */}
        <div className="rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-x-clip">
          <div className="w-full overflow-x-auto overscroll-x-contain">
            <table className="w-full table-fixed border-collapse text-[12px] sm:text-[13px]">
              <colgroup>
                <col className="w-[40%] sm:w-[38%]" />
                <col className="w-[30%] sm:w-[22%]" />
                <col className="w-[30%] sm:w-[22%]" />
                <col className="hidden sm:table-column sm:w-[18%]" />
              </colgroup>
              <thead className="sticky top-0 z-10 border-b border-[var(--border-hairline)] bg-[var(--bg-input)] backdrop-blur-sm">
                <tr className="min-h-[48px] text-[var(--text-secondary)]">
                  <th className="px-2.5 py-2.5 text-start font-semibold sm:px-3.5">
                    {t.tableHeaderMetric}
                  </th>
                  <th className="border-e border-[var(--border-strong)]/60 px-2.5 py-2.5 text-end font-semibold text-[var(--text-primary)] sm:px-3.5">
                    <span className="block truncate">{t.tableHeaderPlanA}</span>
                    {planA.name.trim() && (
                      <span className="block truncate text-[10.5px] font-normal text-[var(--text-muted)]">
                        {planA.name.trim()}
                      </span>
                    )}
                  </th>
                  <th className="px-2.5 py-2.5 text-end font-semibold text-[var(--text-primary)] sm:px-3.5">
                    <span className="block truncate">{t.tableHeaderPlanB}</span>
                    {planB.name.trim() && (
                      <span className="block truncate text-[10.5px] font-normal text-[var(--text-muted)]">
                        {planB.name.trim()}
                      </span>
                    )}
                  </th>
                  <th className="hidden border-s border-[var(--border-hairline)] px-2.5 py-2.5 text-end font-semibold sm:table-cell sm:px-3.5">
                    <span className="block truncate">{t.tableHeaderDiff}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {comparisonResult.rows.map((row) => {
                  const isProfitRow = row.key === 'net_profit';
                  const profitColor = (val: number | null | undefined): string => {
                    if (val === null || val === undefined) {
                      return 'text-[var(--text-primary)]';
                    }
                    if (val > 0.004) return 'text-[var(--semantic-profit)]';
                    if (val < -0.004) return 'text-[var(--semantic-loss)]';
                    return 'text-[var(--text-primary)]';
                  };
                  const winA = row.winner === 'A';
                  const winB = row.winner === 'B';

                  return (
                    <tr
                      key={row.key}
                      className={`min-h-[52px] ${
                        isProfitRow ? 'bg-[var(--bg-input)]/35' : ''
                      }`}
                    >
                      <td
                        className={`px-2.5 py-3 text-start align-middle leading-snug sm:px-3.5 ${
                          isProfitRow
                            ? 'font-semibold text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {rowLabelMap[row.key]}
                      </td>

                      <td
                        dir="ltr"
                        className={`font-num border-e border-[var(--border-strong)]/60 px-2.5 py-3 text-end align-middle leading-snug sm:px-3.5 ${
                          winA ? 'bg-[#B6E21E]/14 font-bold' : 'font-medium'
                        } ${
                          isProfitRow
                            ? profitColor(row.planANetProfit)
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="inline-flex max-w-full flex-wrap items-center justify-end gap-1">
                          {winA && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#B6E21E]" />
                          )}
                          <span className="break-words">
                            {renderUnitAwareText(row.planAText, language)}
                          </span>
                        </div>
                      </td>

                      <td
                        dir="ltr"
                        className={`font-num px-2.5 py-3 text-end align-middle leading-snug sm:px-3.5 ${
                          winB ? 'bg-[#B6E21E]/14 font-bold' : 'font-medium'
                        } ${
                          isProfitRow
                            ? profitColor(row.planBNetProfit)
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="inline-flex max-w-full flex-wrap items-center justify-end gap-1">
                          {winB && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#B6E21E]" />
                          )}
                          <span className="break-words">
                            {renderUnitAwareText(row.planBText, language)}
                          </span>
                        </div>
                      </td>

                      <td
                        dir="ltr"
                        className="font-num hidden border-s border-[var(--border-hairline)] px-2.5 py-3 text-end align-middle leading-snug font-semibold text-[var(--text-secondary)] sm:table-cell sm:px-3.5"
                      >
                        <span className="break-words">
                          {renderUnitAwareText(row.diffText, language)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Mobile Differences B - A Card (cleanly shown under table on small phones) */}
        <div className="rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 sm:hidden">
          <p className="mb-2 text-[12px] font-semibold text-[var(--text-primary)]">
            {t.differencesSummaryTitle}
          </p>
          <div className="divide-y divide-[var(--border-hairline)]/60">
            {comparisonResult.rows.map((row) => (
              <div
                key={`mob-diff-${row.key}`}
                className="flex items-center justify-between gap-3 py-1.5 text-[11.5px]"
              >
                <span className="min-w-0 truncate text-[var(--text-secondary)]">
                  {rowLabelMap[row.key]}
                </span>
                <span
                  dir="ltr"
                  className="font-num shrink-0 font-semibold text-[var(--text-primary)]"
                >
                  {renderUnitAwareText(row.diffText, language)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* One-line Verdict UNDER the Comparison Table (suppressed when R <= VC) */}
        {comparisonResult.verdictText && (
          <div className="liquid-glass flex items-center gap-3 rounded-[20px] px-4 py-3.5 text-white">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#B6E21E] text-[#0B0B0B]">
              <Award className="h-4 w-4" />
            </span>
            <p className="min-w-0 text-[13px] leading-relaxed font-semibold text-white">
              {renderUnitAwareText(
                comparisonResult.verdictText,
                language,
                'text-[0.82em] font-medium text-white/75',
              )}
            </p>
          </div>
        )}

        {/* ================================================================= */}
        {/* PART 3: SCENARIO DETAILS TABLE (after the 9 metrics)              */}
        {/* ================================================================= */}
        <div className="space-y-3 pt-2">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
            {t.detailsSectionTitle}
          </h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {renderDetailsBlock('A', t.planALabel, planA, comparisonResult.evalA)}
            {renderDetailsBlock('B', t.planBLabel, planB, comparisonResult.evalB)}
          </div>
        </div>

        {/* ================================================================= */}
        {/* SAVE COMPARISON + OPTIONAL ONE-WAY EXPORT PLAN B                  */}
        {/* ================================================================= */}
        <div className="space-y-3 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <label className="block space-y-1">
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
              {t.comparisonTitleLabel}
            </span>
            <input
              type="text"
              maxLength={140}
              value={comparisonTitle}
              onChange={(e) => setComparisonTitle(e.target.value)}
              placeholder={t.comparisonTitlePlaceholder}
              className="min-h-[44px] w-full rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2 text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#0B0B0B] focus:outline-none dark:focus:border-[#B6E21E]"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleSaveComparisonClick}
              className="liquid-glass-btn flex min-h-[46px] items-center justify-center gap-2 rounded-[20px] px-4 text-[13px] font-semibold text-white"
            >
              {savedFeedback ? (
                <>
                  <Check className="h-4 w-4 text-[#B6E21E]" />
                  <span>{t.comparisonSavedMsg}</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 text-[#B6E21E]" />
                  <span>
                    {activeSetId ? t.updateComparisonBtn : t.saveComparisonBtn}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportPlanBClick}
              className="lime-sheen-btn flex min-h-[46px] items-center justify-center gap-2 rounded-[20px] bg-[#B6E21E] px-4 text-[13px] font-semibold text-[#0B0B0B]"
            >
              {exportedFeedback ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>{t.exportPlanBMsg}</span>
                </>
              ) : (
                <>
                  <CopyPlus className="h-4 w-4" />
                  <span>{t.exportPlanBBtn}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* MY SAVED COMPARISONS (Standalone users/{uid}/scenarioSets list)     */}
      {/* =================================================================== */}
      <section className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
            {t.savedListTitle}
          </h2>
          {savedScenarioSets.length > 0 && (
            <span className="font-num text-[12px] font-medium text-[var(--text-muted)]">
              {savedScenarioSets.length}
            </span>
          )}
        </div>

        {savedScenarioSets.length === 0 ? (
          <div className="rounded-[var(--bp-card-radius)] border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center">
            <p className="text-[13px] text-[var(--text-secondary)]">
              {t.savedListEmpty}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {savedScenarioSets.map((setItem) => {
              const isLoaded = activeSetId === setItem.id;
              const isRenaming = renamingId === setItem.id;
              const nameA = setItem.planA.name.trim() || t.planALabel;
              const nameB = setItem.planB.name.trim() || t.planBLabel;

              return (
                <div
                  key={setItem.id}
                  className={`rounded-[20px] border p-4 transition-colors ${
                    isLoaded
                      ? 'border-[#B6E21E] bg-[var(--bg-surface)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                  }`}
                >
                  {isRenaming ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        maxLength={140}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        className="min-h-[40px] flex-1 min-w-[160px] rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-1.5 text-[16px] font-medium text-[var(--text-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleCommitRename(setItem)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#B6E21E] px-3 text-[12px] font-semibold text-[#0B0B0B]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{t.actionSaveName}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>{t.actionCancel}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                          {setItem.title || t.defaultSetTitle}
                        </p>
                        <p className="truncate text-[12px] text-[var(--text-secondary)]">
                          {nameA} vs {nameB} · {setItem.currency}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenSavedSet(setItem)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#0B0B0E] px-3 text-[12px] font-semibold text-white dark:bg-white/15"
                        >
                          <FolderOpen className="h-3.5 w-3.5 text-[#B6E21E]" />
                          <span>{t.actionOpen}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(setItem.id);
                            setRenameDraft(setItem.title || t.defaultSetTitle);
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>{t.actionRename}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateSavedSet(setItem)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{t.actionDuplicate}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSavedSet(setItem.id)}
                          aria-label={t.actionDelete}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 text-[12px] font-medium text-[var(--semantic-loss)] hover:bg-[var(--semantic-loss-soft)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{t.actionDelete}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
