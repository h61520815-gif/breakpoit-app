import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Check,
  Copy,
  Info,
  Share2,
  Table2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useId, useMemo, useRef, useState } from 'react';
import { EvaluatedAnalysis, SavedAnalysis } from '../../engines/analysisTypes';
import { COPY, getBreakEvenLabels } from '../../i18n/translations';
import {
  CurrencyCode,
  Language,
  formatAxisShort,
  formatCurrency,
  formatNumber,
} from '../../utils/formatters';
import { UnitValue } from '../UnitValue';
import { WorkspaceTabId, WorkspaceTabs } from '../WorkspaceTabs';

interface ResultsScreenProps {
  language: Language;
  currency: CurrencyCode;
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  liveEvaluated?: EvaluatedAnalysis;
  hasCalculated?: boolean;
  isStale?: boolean;
  readOnly?: boolean;
  isLoading?: boolean;
  onChangeDraft?: (updater: (prev: SavedAnalysis) => SavedAnalysis) => void;
  onBack: () => void;
  onSelectWorkspaceTab?: (tab: WorkspaceTabId) => void;
  onOpenTable: () => void;
  onShareViewOnly?: () => void;
  shareCopied?: boolean;
  onDuplicatePeriod?: () => void;
}

function niceStep(range: number, ticks = 4): number {
  if (range <= 0) return 1000;
  const rough = range / ticks;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  let nice = 1;
  if (norm <= 1.5) nice = 1;
  else if (norm <= 3) nice = 2;
  else if (norm <= 7) nice = 5;
  else nice = 10;
  return nice * mag;
}

export function ResultsScreen({
  language,
  currency,
  analysis,
  evaluated,
  liveEvaluated,
  hasCalculated = true,
  isStale = false,
  readOnly = false,
  isLoading = false,
  onBack,
  onSelectWorkspaceTab,
  onOpenTable,
  onShareViewOnly,
  shareCopied = false,
  onDuplicatePeriod,
}: ResultsScreenProps) {
  const t = COPY[language].results;
  const na = COPY[language].newAnalysis;
  const c = COPY[language].common;
  const be = getBreakEvenLabels(language);
  const liveResultsEval = liveEvaluated ?? evaluated;
  const activeCurrency = analysis.currency || currency;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const clipBaseId = useId().replace(/:/g, '');
  const clipAboveId = `${clipBaseId}-above`;
  const clipBelowId = `${clipBaseId}-below`;
  const [scrubUnits, setScrubUnits] = useState<number | null>(null);

  const svgIsRtl = false;

  // Responsive SVG geometry
  const width = 620;
  const height = 300;
  const padTop = 38;
  const padBottom = 42;
  const sideMargin = 62;
  const padLeft = svgIsRtl ? 18 : sideMargin;
  const padRight = svgIsRtl ? sideMargin : 18;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const domain = useMemo(() => {
    const bep = evaluated.breakEvenExactUnits ?? 0;
    const minUnits = evaluated.effectiveTableStart;
    const maxUnits = Math.max(
      evaluated.effectiveTableStart + evaluated.effectiveTableStep * 11,
      bep * 1.4,
      evaluated.expectedUnits * 1.15,
      100,
    );

    const maxRev = maxUnits * evaluated.sellingPrice;
    const maxVar = maxUnits * evaluated.effectiveVariableCost;
    const maxCost = evaluated.effectiveFixedCosts + maxVar;
    const maxProfit = maxRev - maxCost;

    const minProfitAtStart =
      minUnits * evaluated.sellingPrice -
      (evaluated.effectiveFixedCosts +
        minUnits * evaluated.effectiveVariableCost);
    const rawMinY = Math.min(0, minProfitAtStart);
    const rawMaxY = Math.max(
      maxRev,
      maxCost,
      evaluated.effectiveFixedCosts,
      maxProfit,
      100,
    );

    const span = rawMaxY - rawMinY || 100;
    const stepY = niceStep(span, 4);
    const yMin = rawMinY < 0 ? Math.floor(rawMinY / stepY) * stepY : 0;
    const yMax = Math.ceil(rawMaxY / stepY) * stepY;

    const yTicks: number[] = [];
    for (let v = yMin; v <= yMax + stepY * 0.01; v += stepY) {
      yTicks.push(Math.round(v));
    }

    const xTicks = [0, 0.25, 0.5, 0.75, 1].map((r) =>
      Math.round(minUnits + (maxUnits - minUnits) * r),
    );

    return { minUnits, maxUnits, yMin, yMax, yTicks, xTicks };
  }, [
    evaluated.breakEvenExactUnits,
    evaluated.expectedUnits,
    evaluated.sellingPrice,
    evaluated.effectiveFixedCosts,
    evaluated.effectiveVariableCost,
    evaluated.effectiveTableStart,
    evaluated.effectiveTableStep,
  ]);

  const toX = (u: number) =>
    padLeft +
    ((Math.max(domain.minUnits, Math.min(domain.maxUnits, u)) -
      domain.minUnits) /
      (domain.maxUnits - domain.minUnits || 1)) *
      plotW;

  const toY = (v: number) =>
    padTop +
    plotH *
      (1 -
        (Math.max(domain.yMin, Math.min(domain.yMax, v)) - domain.yMin) /
          (domain.yMax - domain.yMin || 1));

  const handlePointer = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padLeft, Math.min(padLeft + plotW, svgX));
    const ratio = (clamped - padLeft) / plotW;
    setScrubUnits(
      Math.round(domain.minUnits + ratio * (domain.maxUnits - domain.minUnits)),
    );
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-[22px] bg-[var(--bg-input)]" />
        <div className="h-64 animate-pulse rounded-[22px] bg-[var(--bg-input)]" />
        <p className="text-center text-[12px] text-[var(--text-muted)]">
          {c.loading}
        </p>
      </div>
    );
  }

  if (!hasCalculated || !evaluated.hasChartInputs) {
    return (
      <div className="space-y-[var(--bp-section-gap)]">
        {!readOnly && (
          <>
            <header className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onBack}
                aria-label={c.back}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
              >
                <ArrowLeft className="h-5 w-5 rtl:scale-x-[-1]" strokeWidth={1.85} />
              </button>
              <h1 className="truncate text-[clamp(0.9375rem,3.6vw,1.0625rem)] font-semibold text-[var(--text-primary)]">
                {be.chartTitle}
              </h1>
              <div className="w-[44px]" />
            </header>

            {onSelectWorkspaceTab && (
              <WorkspaceTabs
                language={language}
                activeTab="chart"
                onSelectTab={onSelectWorkspaceTab}
              />
            )}
          </>
        )}

        <section className="flex flex-col items-center rounded-[var(--bp-card-radius-sm)] border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[clamp(1.25rem,4vw,2rem)] text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-input)] text-[var(--text-primary)]">
            <Calculator className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">
            {!hasCalculated ? na.chartPlaceholder : t.emptyPromptTitle}
          </h2>
          {hasCalculated && (
            <p className="mt-1.5 max-w-xs text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {t.emptyPromptDesc}
            </p>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={onBack}
              className="liquid-glass-btn mt-5 min-h-[44px] rounded-[20px] px-5 text-[13px] font-semibold text-white"
            >
              {t.goToInputs}
            </button>
          )}
        </section>
      </div>
    );
  }

  const periodSubtitle = [
    analysis.title || c.untitled,
    analysis.periodCustomLabel || analysis.periodName || analysis.periodDate,
    activeCurrency,
  ]
    .filter(Boolean)
    .join(' · ');

  const bepUnits = evaluated.breakEvenExactUnits;
  const bepSales =
    bepUnits !== null ? bepUnits * evaluated.sellingPrice : null;

  const scrubRev =
    scrubUnits !== null ? scrubUnits * evaluated.sellingPrice : null;
  const scrubVar =
    scrubUnits !== null ? scrubUnits * evaluated.effectiveVariableCost : null;
  const scrubTotalCost =
    scrubVar !== null ? evaluated.effectiveFixedCosts + scrubVar : null;
  const scrubProfit =
    scrubRev !== null && scrubTotalCost !== null
      ? scrubRev - scrubTotalCost
      : null;

  const isLoss = liveResultsEval.netProfit < -0.004;
  const isPositiveProfit = liveResultsEval.netProfit > 0.004;
  const profitOrLossLabel = isLoss ? be.results.loss : be.results.profit;

  const statusColor = isLoss
    ? 'text-[var(--semantic-loss)]'
    : isPositiveProfit
      ? 'text-[var(--semantic-profit)]'
      : 'text-[var(--semantic-breakeven)]';

  return (
    <div className="space-y-[var(--bp-section-gap)]">
      {!readOnly && (
        <>
          <header className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label={c.back}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
            >
              <ArrowLeft className="h-5 w-5 rtl:scale-x-[-1]" strokeWidth={1.85} />
            </button>

            <div className="min-w-0 text-center">
              <h1 className="truncate text-[clamp(0.9375rem,3.6vw,1.0625rem)] font-semibold text-[var(--text-primary)]">
                {be.chartTitle}
              </h1>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {periodSubtitle}
              </p>
            </div>

            {onShareViewOnly ? (
              <button
                type="button"
                onClick={onShareViewOnly}
                aria-label={c.shareViewOnly}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
              >
                {shareCopied ? (
                  <Check className="h-[18px] w-[18px] text-[var(--semantic-profit)]" />
                ) : (
                  <Share2 className="h-[18px] w-[18px]" strokeWidth={1.85} />
                )}
              </button>
            ) : (
              <div className="w-[44px]" />
            )}
          </header>

          {onSelectWorkspaceTab && (
            <WorkspaceTabs
              language={language}
              activeTab="chart"
              onSelectTab={onSelectWorkspaceTab}
            />
          )}
        </>
      )}

      {shareCopied && (
        <div className="liquid-glass rounded-[var(--bp-card-radius-sm)] px-3.5 py-2.5 text-center text-[12px] font-semibold text-[#B6E21E]">
          {t.shareReady}
        </div>
      )}

      {/* Unified Break-Even Hero Card */}
      <section className="liquid-glass rounded-[var(--bp-card-radius)] p-[var(--bp-hero-pad)] text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-white/80 sm:text-[12.5px]">
            {be.results.bep}
          </span>
          {!liveResultsEval.isViable ? (
            <span className="font-num text-[clamp(0.75rem,2.8vw,0.8125rem)] font-semibold text-[#FF6B63]">
              {t.nonViableTitle}
            </span>
          ) : liveResultsEval.hasScenarioVolume ||
            liveResultsEval.analysisTab === 'sales_evaluation' ? (
            <span
              className={`font-num text-[clamp(0.75rem,2.8vw,0.8125rem)] font-semibold ${
                isLoss
                  ? 'text-[#FF6B63]'
                  : isPositiveProfit
                    ? 'text-[#22C55E]'
                    : 'text-white'
              }`}
            >
              {profitOrLossLabel}:{' '}
              <span dir="ltr">
                {formatCurrency(liveResultsEval.netProfit, activeCurrency, {
                  accountingNegative: true,
                })}
              </span>
            </span>
          ) : (
            <span className="text-[clamp(0.75rem,2.8vw,0.8125rem)] font-semibold text-[#B6E21E]">
              {be.tabRequiredUnits}
            </span>
          )}
        </div>

        <p
          dir="ltr"
          className="font-num mt-1.5 text-[length:var(--bp-hero-big-num)] leading-tight font-bold tracking-tight text-[#B6E21E] sm:mt-2"
        >
          {liveResultsEval.breakEvenUnits !== null ? (
            <UnitValue
              value={formatNumber(liveResultsEval.breakEvenUnits, 2)}
              unit={t.unitsSuffix}
              language={language}
              unitClassName="text-[0.42em] font-medium text-white/70"
            />
          ) : (
            '—'
          )}
        </p>
      </section>

      {!liveResultsEval.isViable && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--semantic-loss)]/35 bg-[var(--semantic-loss-soft)] px-3.5 py-2.5 text-[12px] text-[var(--semantic-loss)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="font-semibold leading-snug">{be.warnSellingPrice}</p>
        </div>
      )}

      {liveResultsEval.analysisTab === 'sales_evaluation' &&
        !liveResultsEval.hasScenarioVolume && (
          <div className="flex items-start gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            <span>{t.missingVolumeHint}</span>
          </div>
        )}

      {/* Unified Summary Breakdown Card */}
      <section className="rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <dl className="divide-y divide-[var(--border-hairline)] text-[13px]">
          <div className="flex items-center justify-between gap-2 py-2.5">
            <dt className="text-[var(--text-secondary)]">{be.breakEvenUnits}</dt>
            <dd dir="ltr" className="font-num font-semibold text-[var(--semantic-breakeven)]">
              {liveResultsEval.breakEvenUnits !== null ? (
                <UnitValue
                  value={formatNumber(liveResultsEval.breakEvenUnits, 2)}
                  unit={t.unitsSuffix}
                  language={language}
                  unitClassName="text-[0.78em] font-medium text-[var(--text-muted)]"
                />
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <dt className="text-[var(--text-secondary)]">{be.breakEvenSales}</dt>
            <dd dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
              {liveResultsEval.breakEvenRevenue !== null
                ? formatCurrency(liveResultsEval.breakEvenRevenue, activeCurrency)
                : '—'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <dt className="text-[var(--text-secondary)]">
              {be.contributionMarginLabel}
            </dt>
            <dd
              dir="ltr"
              className={`font-num font-semibold ${
                liveResultsEval.isViable
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--semantic-loss)]'
              }`}
            >
              {formatCurrency(liveResultsEval.contributionMargin, activeCurrency, {
                forceDecimals: true,
              })}
            </dd>
          </div>

          {liveResultsEval.targetProfitUnits !== null && (
            <>
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-[var(--text-secondary)]">
                  {be.targetVolumeResult}
                </dt>
                <dd dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                  <UnitValue
                    value={formatNumber(liveResultsEval.targetProfitUnits, 2)}
                    unit={t.unitsSuffix}
                    language={language}
                    unitClassName="text-[0.78em] font-medium text-[var(--text-muted)]"
                  />
                </dd>
              </div>
              {liveResultsEval.targetProfitSales !== null && (
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <dt className="text-[var(--text-secondary)]">
                    {be.targetSalesResult}
                  </dt>
                  <dd dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                    {formatCurrency(liveResultsEval.targetProfitSales, activeCurrency)}
                  </dd>
                </div>
              )}
            </>
          )}

          {liveResultsEval.monthsToBreakEven !== null && (
            <div className="flex items-center justify-between gap-2 py-2.5">
              <dt className="text-[var(--text-secondary)]">
                {be.monthsToBreakEven}
              </dt>
              <dd dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                {formatNumber(liveResultsEval.monthsToBreakEven, 1)}
              </dd>
            </div>
          )}

          {(liveResultsEval.hasScenarioVolume ||
            liveResultsEval.analysisTab === 'sales_evaluation') && (
            <>
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-[var(--text-secondary)]">
                  {be.results.totalRevenue}
                </dt>
                <dd dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                  {formatCurrency(liveResultsEval.totalRevenue, activeCurrency)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-[var(--text-secondary)]">
                  {be.results.totalVariableCost}
                </dt>
                <dd dir="ltr" className="font-num font-medium text-[var(--text-primary)]">
                  {formatCurrency(liveResultsEval.totalVariableCost, activeCurrency)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-[var(--text-secondary)]">
                  {be.results.totalCost}
                </dt>
                <dd dir="ltr" className="font-num font-semibold text-[var(--text-primary)]">
                  {formatCurrency(liveResultsEval.totalCosts, activeCurrency)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2.5">
                <dt className="font-medium text-[var(--text-primary)]">
                  {profitOrLossLabel}
                </dt>
                <dd dir="ltr" className={`font-num font-bold ${statusColor}`}>
                  {formatCurrency(liveResultsEval.netProfit, activeCurrency, {
                    accountingNegative: true,
                  })}
                </dd>
              </div>
            </>
          )}
        </dl>
      </section>

      {/* Margin of Safety KPI & Smart BEP > Expected Sales Warning */}
      {liveResultsEval.marginOfSafetyUnits !== null && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <span className="text-[12.5px] font-semibold text-[var(--text-secondary)]">
              {t.mosLabel}
            </span>
            <div dir="ltr" className="font-num flex items-center gap-2 text-[13.5px] font-bold">
              <span
                className={
                  liveResultsEval.marginOfSafetyUnits < -0.004
                    ? 'text-[var(--semantic-loss)]'
                    : 'text-[var(--semantic-profit)]'
                }
              >
                <UnitValue
                  value={formatNumber(liveResultsEval.marginOfSafetyUnits, 2)}
                  unit={t.unitsSuffix}
                  language={language}
                  unitClassName="text-[0.78em] font-medium opacity-75"
                />
              </span>
              {liveResultsEval.marginOfSafetyRatio !== null && (
                <span className="rounded-lg bg-[var(--bg-input)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--text-primary)]">
                  {formatNumber(liveResultsEval.marginOfSafetyRatio * 100, 1)}%
                </span>
              )}
            </div>
          </div>

          {liveResultsEval.marginOfSafetyUnits < -0.004 && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--semantic-loss)]/35 bg-[var(--semantic-loss-soft)] px-3.5 py-2.5 text-[12px] text-[var(--semantic-loss)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="font-semibold leading-snug">{t.warnBepAboveExpected}</p>
            </div>
          )}
        </div>
      )}

      {isStale && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-[12px] font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{na.valuesChangedNotice}</span>
        </div>
      )}

      {/* Unified CVP Chart */}
      <section className="rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-4 text-[12px] font-medium text-[var(--text-secondary)]">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--chart-t5-revenue)]" />
              <span>{be.chartLines.revenue}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--chart-t5-cost)]" />
              <span>{be.chartLines.cost}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-0.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
              </span>
              <span>{be.chartLines.profit}</span>
            </span>
          </div>

          {scrubUnits !== null && scrubProfit !== null && (
            <span dir="ltr" className="font-num inline-flex items-baseline gap-1 text-[11px] font-semibold text-[var(--text-primary)]">
              <UnitValue
                value={formatNumber(scrubUnits, 0)}
                unit={t.unitsSuffix}
                language={language}
                unitClassName="text-[0.85em] font-medium text-[var(--text-muted)]"
              />
              <span>·</span>
              <span
                className={
                  scrubProfit < -0.004
                    ? 'text-[#EF4444]'
                    : scrubProfit > 0.004
                      ? 'text-[#22C55E]'
                      : 'text-[var(--text-primary)]'
                }
              >
                {formatCurrency(scrubProfit, activeCurrency, {
                  accountingNegative: true,
                })}
              </span>
            </span>
          )}
        </div>

        {!evaluated.isViable ? (
          <div className="mt-4 flex flex-col items-center rounded-xl bg-[var(--semantic-loss-soft)] p-5 text-center">
            <AlertTriangle className="h-5 w-5 text-[var(--semantic-loss)]" />
            <p className="mt-1.5 text-[13px] font-semibold text-[var(--semantic-loss)]">
              {t.nonViableTitle}
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              {be.warnSellingPrice}
            </p>
          </div>
        ) : (
          <>
            <div
              dir="ltr"
              className="mt-3 aspect-[620/300] min-h-[clamp(11.25rem,42vw,14rem)] w-full overflow-hidden"
            >
              <svg
                ref={svgRef}
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label={be.chartTitle}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  handlePointer(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (e.buttons > 0 || e.pointerType === 'mouse') {
                    handlePointer(e.clientX);
                  }
                }}
                onPointerUp={() => setScrubUnits(null)}
                onPointerLeave={() => setScrubUnits(null)}
                className="h-full w-full touch-none select-none"
              >
                {(() => {
                  const zeroY = toY(0);
                  return (
                    <defs>
                      <clipPath id={clipAboveId}>
                        <rect
                          x={padLeft}
                          y={padTop}
                          width={plotW}
                          height={Math.max(0, zeroY - padTop)}
                        />
                      </clipPath>
                      <clipPath id={clipBelowId}>
                        <rect
                          x={padLeft}
                          y={zeroY}
                          width={plotW}
                          height={Math.max(0, padTop + plotH - zeroY)}
                        />
                      </clipPath>
                    </defs>
                  );
                })()}

                {domain.yTicks.map((tick) => {
                  const y = toY(tick);
                  const isZero = tick === 0;
                  return (
                    <g key={tick}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={padLeft + plotW}
                        y2={y}
                        stroke={isZero ? 'var(--text-primary)' : 'var(--chart-grid)'}
                        strokeOpacity={isZero ? 0.42 : 1}
                        strokeWidth={isZero ? 1.2 : 1}
                      />
                      <text
                        x={svgIsRtl ? padLeft + plotW + 8 : padLeft - 8}
                        y={y + 3.5}
                        textAnchor={svgIsRtl ? 'start' : 'end'}
                        className={
                          isZero
                            ? 'font-num fill-[var(--text-primary)] text-[10.5px] font-bold'
                            : 'font-num fill-[var(--text-muted)] text-[10.5px]'
                        }
                      >
                        {formatAxisShort(tick)}
                      </text>
                    </g>
                  );
                })}

                {domain.xTicks.map((tick, idx) => {
                  const x = toX(tick);
                  return (
                    <text
                      key={`${tick}-${idx}`}
                      x={x}
                      y={padTop + plotH + 20}
                      textAnchor="middle"
                      className="font-num fill-[var(--text-muted)] text-[10.5px]"
                    >
                      {formatAxisShort(tick)}
                    </text>
                  );
                })}

                <text
                  x={padLeft + plotW / 2}
                  y={height - 5}
                  textAnchor="middle"
                  className="fill-[var(--text-muted)] text-[10.5px] font-semibold"
                >
                  {be.xAxisVolume}
                </text>

                {/* Profit (>0 Green) & Loss (<0 Red) Area Fills split at zeroY */}
                {(() => {
                  const zeroY = toY(0);
                  const px1 = toX(domain.minUnits);
                  const px2 = toX(domain.maxUnits);
                  const py1 = toY(
                    domain.minUnits * evaluated.sellingPrice -
                      (evaluated.effectiveFixedCosts +
                        domain.minUnits * evaluated.effectiveVariableCost),
                  );
                  const py2 = toY(
                    domain.maxUnits * evaluated.sellingPrice -
                      (evaluated.effectiveFixedCosts +
                        domain.maxUnits * evaluated.effectiveVariableCost),
                  );
                  const polyPts = `${px1},${py1} ${px2},${py2} ${px2},${zeroY} ${px1},${zeroY}`;
                  return (
                    <>
                      <motion.polygon
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.28 }}
                        points={polyPts}
                        fill="#22C55E"
                        fillOpacity={0.18}
                        clipPath={`url(#${clipAboveId})`}
                      />
                      <motion.polygon
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.28 }}
                        points={polyPts}
                        fill="#EF4444"
                        fillOpacity={0.18}
                        clipPath={`url(#${clipBelowId})`}
                      />
                    </>
                  );
                })()}

                {/* Line 1: Total Cost (Neutral Amber) */}
                <motion.line
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.25 }}
                  x1={toX(domain.minUnits)}
                  y1={toY(
                    evaluated.effectiveFixedCosts +
                      domain.minUnits * evaluated.effectiveVariableCost,
                  )}
                  x2={toX(domain.maxUnits)}
                  y2={toY(
                    evaluated.effectiveFixedCosts +
                      domain.maxUnits * evaluated.effectiveVariableCost,
                  )}
                  stroke="var(--chart-t5-cost)"
                  strokeWidth={2.6}
                  strokeLinecap="round"
                />

                {/* Line 2: Revenue (Neutral Blue) */}
                <motion.line
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.3 }}
                  x1={toX(domain.minUnits)}
                  y1={toY(domain.minUnits * evaluated.sellingPrice)}
                  x2={toX(domain.maxUnits)}
                  y2={toY(domain.maxUnits * evaluated.sellingPrice)}
                  stroke="var(--chart-t5-revenue)"
                  strokeWidth={2.8}
                  strokeLinecap="round"
                />

                {/* Line 3: Profit (#22C55E above zero, #EF4444 below zero) */}
                {(() => {
                  const px1 = toX(domain.minUnits);
                  const px2 = toX(domain.maxUnits);
                  const py1 = toY(
                    domain.minUnits * evaluated.sellingPrice -
                      (evaluated.effectiveFixedCosts +
                        domain.minUnits * evaluated.effectiveVariableCost),
                  );
                  const py2 = toY(
                    domain.maxUnits * evaluated.sellingPrice -
                      (evaluated.effectiveFixedCosts +
                        domain.maxUnits * evaluated.effectiveVariableCost),
                  );
                  return (
                    <>
                      <motion.line
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.32 }}
                        x1={px1}
                        y1={py1}
                        x2={px2}
                        y2={py2}
                        stroke="#22C55E"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        clipPath={`url(#${clipAboveId})`}
                      />
                      <motion.line
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.32 }}
                        x1={px1}
                        y1={py1}
                        x2={px2}
                        y2={py2}
                        stroke="#EF4444"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        clipPath={`url(#${clipBelowId})`}
                      />
                    </>
                  );
                })()}

                {/* Break-Even Point Highlight Marker */}
                {bepUnits !== null &&
                  bepSales !== null &&
                  bepUnits >= domain.minUnits &&
                  bepUnits <= domain.maxUnits && (() => {
                    const bx = toX(bepUnits);
                    const by = toY(bepSales);
                    const isWholeBep =
                      Math.abs(bepUnits - Math.round(bepUnits)) < 0.01;
                    const label = `${c.bepShort} (${formatNumber(bepUnits, isWholeBep ? 0 : 2)})`;
                    const boxW = Math.min(188, Math.max(98, label.length * 7.4 + 14));
                    const boxX = Math.max(
                      padLeft,
                      Math.min(padLeft + plotW - boxW, bx - boxW / 2),
                    );
                    const boxY = Math.max(4, by - 32);
                    return (
                      <g>
                        <line
                          x1={bx}
                          y1={by}
                          x2={bx}
                          y2={padTop + plotH}
                          className="stroke-[#0B0B0E] dark:stroke-white"
                          strokeOpacity={0.62}
                          strokeWidth={1.35}
                          strokeDasharray="4 4"
                        />
                        <circle
                          cx={bx}
                          cy={by}
                          r={6}
                          fill="#0B0B0E"
                          stroke="#FFFFFF"
                          strokeWidth={2}
                        />
                        <rect
                          x={boxX}
                          y={boxY}
                          width={boxW}
                          height={22}
                          rx={8}
                          fill="#0B0B0E"
                          stroke="rgba(255,255,255,0.22)"
                          strokeWidth={1}
                        />
                        <text
                          x={boxX + boxW / 2}
                          y={boxY + 14.5}
                          textAnchor="middle"
                          className="font-num fill-white text-[10px] font-medium"
                        >
                          {label}
                        </text>
                      </g>
                    );
                  })()}

                {/* Touch Scrub */}
                {scrubUnits !== null &&
                  scrubRev !== null &&
                  scrubTotalCost !== null && (
                    <g pointerEvents="none">
                      <line
                        x1={toX(scrubUnits)}
                        y1={padTop}
                        x2={toX(scrubUnits)}
                        y2={padTop + plotH}
                        stroke="var(--text-primary)"
                        strokeOpacity={0.45}
                        strokeWidth={1}
                      />
                      <circle
                        cx={toX(scrubUnits)}
                        cy={toY(scrubRev)}
                        r={4}
                        fill="var(--chart-t5-revenue)"
                      />
                      <circle
                        cx={toX(scrubUnits)}
                        cy={toY(scrubTotalCost)}
                        r={4}
                        fill="var(--chart-t5-cost)"
                      />
                      {scrubProfit !== null && (
                        <circle
                          cx={toX(scrubUnits)}
                          cy={toY(scrubProfit)}
                          r={4.2}
                          fill={scrubProfit < -0.004 ? '#EF4444' : '#22C55E'}
                          stroke="#FFFFFF"
                          strokeWidth={1.25}
                        />
                      )}
                    </g>
                  )}
              </svg>
            </div>
            <p className="mt-1.5 text-center text-[11px] text-[var(--text-muted)]">
              {t.scrubHint}
            </p>
          </>
        )}
      </section>

      {/* Navigation Buttons */}
      {!readOnly && (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[46px] rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[clamp(0.75rem,3vw,0.875rem)] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-input)] sm:min-h-[48px]"
            >
              {t.editInputsBtn}
            </button>
            <button
              type="button"
              onClick={onOpenTable}
              className="liquid-glass-btn flex min-h-[46px] items-center justify-center gap-1.5 rounded-[var(--bp-card-radius-sm)] px-2.5 text-[clamp(0.75rem,3vw,0.875rem)] font-semibold text-white sm:min-h-[48px] sm:gap-2"
            >
              <Table2 className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="truncate">{t.viewTableBtn}</span>
            </button>
          </div>

          {onDuplicatePeriod && (
            <button
              type="button"
              onClick={onDuplicatePeriod}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Copy className="h-4 w-4" />
              <span>{t.duplicatePeriodBtn}</span>
            </button>
          )}
        </>
      )}
    </div>
  );
}
