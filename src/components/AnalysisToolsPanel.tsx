import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Lightbulb,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  MosGaugeResult,
  SmartAdvisorResult,
  WhatIfSimulationInputs,
  computeMosGauge,
  computeSmartAdvisor,
  computeWhatIfSimulation,
  getDecimalCeiling,
  resolveSharedUnitsQ,
} from '../engines/analysisTools';
import { EvaluatedAnalysis, SavedAnalysis } from '../engines/analysisTypes';
import { COPY } from '../i18n/translations';
import {
  CURRENCY_CONFIG,
  CurrencyCode,
  Language,
  formatNumber,
} from '../utils/formatters';
import { UnitValue } from './UnitValue';

interface AnalysisToolsPanelProps {
  language: Language;
  currency: CurrencyCode;
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  onInlineUnitsChange: (units: number | null) => void;
  deltas?: WhatIfSimulationInputs;
  onChangeDeltas?: (
    updater:
      | WhatIfSimulationInputs
      | ((prev: WhatIfSimulationInputs) => WhatIfSimulationInputs),
  ) => void;
}

function formatMoneyPrecise(
  value: number,
  currency: CurrencyCode,
  options?: { accountingNegative?: boolean; signed?: boolean },
): string {
  if (!Number.isFinite(value)) return '—';
  const cfg = CURRENCY_CONFIG[currency];
  const abs = Math.abs(value);
  const formatted = formatNumber(abs, 2);
  if (value < -0.004) {
    return options?.accountingNegative
      ? `(${cfg.symbol}${formatted})`
      : `-${cfg.symbol}${formatted}`;
  }
  if (options?.signed && value > 0.004) {
    return `+${cfg.symbol}${formatted}`;
  }
  return `${cfg.symbol}${formatted}`;
}

function formatArabicShortfall(amount: number, currency: CurrencyCode): string {
  const num = formatNumber(Math.abs(amount), 2);
  if (currency === 'EGP') return `${num} جنيه`;
  return `${num} ${CURRENCY_CONFIG[currency].code}`;
}

function formatShortfallValue(
  amount: number,
  currency: CurrencyCode,
  language: Language,
): string {
  if (language === 'ar') {
    return formatArabicShortfall(amount, currency);
  }
  return formatMoneyPrecise(amount, currency);
}

function formatPctDeltaLabel(pct: number): string {
  if (pct > 0) return `+${pct}%`;
  return `${pct}%`;
}

function MosGaugeCard({
  language,
  currency,
  gauge,
  title,
  allowInlineQ,
  qInputValue,
  onInlineUnitsChange,
}: {
  language: Language;
  currency: CurrencyCode;
  gauge: MosGaugeResult;
  title: string;
  allowInlineQ?: boolean;
  qInputValue?: number | null;
  onInlineUnitsChange?: (units: number | null) => void;
}) {
  const t = COPY[language].analysisTools;
  const c = COPY[language].common;
  const [inlineFocused, setInlineFocused] = useState(false);

  if (!gauge.visible) {
    return null;
  }

  const showInlineField =
    allowInlineQ && (!gauge.hasQ || inlineFocused);

  const zoneMeta =
    gauge.zone === 'safe'
      ? {
          label: t.gaugeZoneSafe,
          badgeClass:
            'border-[#22C55E]/40 bg-[#22C55E]/15 text-[#15803D] dark:text-[#4ADE80]',
          barColor: '#22C55E',
          Icon: CheckCircle2,
        }
      : gauge.zone === 'caution'
        ? {
            label: t.gaugeZoneCaution,
            badgeClass:
              'border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#B45309] dark:text-[#FBBF24]',
            barColor: '#F59E0B',
            Icon: AlertTriangle,
          }
        : {
            label: t.gaugeZoneDanger,
            badgeClass:
              'border-[#EF4444]/40 bg-[#EF4444]/15 text-[#B91C1C] dark:text-[#FCA5A5]',
            barColor: '#EF4444',
            Icon: ShieldAlert,
          };

  const ZoneIcon = zoneMeta.Icon;

  const explanationText = (() => {
    if (!gauge.hasQ) return null;
    if (gauge.isQZero) {
      const vStr = formatShortfallValue(
        gauge.shortfallAmount ?? 0,
        currency,
        language,
      );
      return t.gaugeQZeroMsg.replace('{V}', vStr);
    }
    if (gauge.mosPct !== null && gauge.mosPct >= 0) {
      return t.gaugePositiveMsg.replace('{X}', formatNumber(gauge.mosPct, 1));
    }
    const vStr = formatShortfallValue(
      gauge.shortfallAmount ?? 0,
      currency,
      language,
    );
    return t.gaugeNegativeMsg.replace('{V}', vStr);
  })();

  const handleInlineChange = (raw: string) => {
    if (!onInlineUnitsChange) return;
    const trimmed = raw.trim();
    if (trimmed === '') {
      onInlineUnitsChange(null);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return;
    onInlineUnitsChange(num);
  };

  return (
    <section className="space-y-3 rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-[var(--text-secondary)]" />
          <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
            {title}
          </h3>
        </div>

        {gauge.hasQ && gauge.zone && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-bold ${zoneMeta.badgeClass}`}
          >
            <ZoneIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{zoneMeta.label}</span>
          </span>
        )}
      </div>

      {!gauge.hasQ ? (
        <div className="space-y-2.5 rounded-xl bg-[var(--bg-input)]/55 p-3.5">
          <p className="text-[12.5px] font-medium leading-relaxed text-[var(--text-secondary)]">
            {t.gaugeEmptyPrompt}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span
              dir="ltr"
              className="font-num text-[clamp(1.375rem,3.5vw,1.75rem)] font-bold tracking-tight text-[var(--text-primary)]"
            >
              {gauge.mosPct !== null ? `${formatNumber(gauge.mosPct, 1)}%` : '—'}
            </span>
            {gauge.expectedSales !== null && gauge.breakEvenSales !== null && (
              <span
                dir="ltr"
                className="font-num text-[11.5px] font-medium text-[var(--text-muted)]"
              >
                {formatMoneyPrecise(gauge.expectedSales, currency)} /{' '}
                {formatMoneyPrecise(gauge.breakEvenSales, currency)}
              </span>
            )}
          </div>

          {/* Read-Only 3-Zone Visual Bar: Danger (<15%), Caution (15%-30%), Safe (>30%) */}
          <div className="pointer-events-none select-none space-y-1.5">
            <div
              dir="ltr"
              className="relative h-3.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-input)]"
            >
              <div className="absolute inset-0 flex">
                <div className="h-full w-[15%] bg-[#EF4444]/22 dark:bg-[#EF4444]/26" />
                <div className="h-full w-[15%] bg-[#F59E0B]/24 dark:bg-[#F59E0B]/28" />
                <div className="h-full w-[70%] bg-[#22C55E]/18 dark:bg-[#22C55E]/22" />
              </div>

              <div
                className="relative z-10 h-full rounded-l-full transition-all duration-300"
                style={{
                  width: `${gauge.barPct}%`,
                  backgroundColor: zoneMeta.barColor,
                }}
              />

              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 z-20 w-[1.5px] bg-white/85 dark:bg-[#0B0B0E]/85"
                style={{ left: '15%' }}
              />
              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 z-20 w-[1.5px] bg-white/85 dark:bg-[#0B0B0E]/85"
                style={{ left: '30%' }}
              />
            </div>

            <div dir="ltr" className="relative h-2.5 w-full">
              <span
                aria-hidden="true"
                className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm transition-all duration-300 dark:border-[#0B0B0E]"
                style={{
                  left: `${Math.max(1.5, Math.min(98.5, gauge.barPct))}%`,
                  backgroundColor: zoneMeta.barColor,
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#B91C1C] dark:text-[#FCA5A5]">
                <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
                <span>{t.gaugeZoneDanger}</span>
                <span dir="ltr" className="font-num opacity-80">
                  (&lt; 15%)
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#B45309] dark:text-[#FBBF24]">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                <span>{t.gaugeZoneCaution}</span>
                <span dir="ltr" className="font-num opacity-80">
                  (15%–30%)
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#15803D] dark:text-[#4ADE80]">
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                <span>{t.gaugeZoneSafe}</span>
                <span dir="ltr" className="font-num opacity-80">
                  (&gt; 30%)
                </span>
              </span>
            </div>
          </div>

          {explanationText && (
            <p className="text-[12.5px] font-medium leading-relaxed text-[var(--text-secondary)]">
              {explanationText}
            </p>
          )}
        </div>
      )}

      {/* Persistent Inline Q Input when Q is empty or being edited */}
      {showInlineField && onInlineUnitsChange && (
        <div className="bp-no-print flex flex-wrap items-center gap-2 pt-0.5">
          <div
            dir="ltr"
            className="flex min-h-[40px] min-w-[10.5rem] flex-1 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-white px-2.5 focus-within:border-[#0B0B0B] dark:bg-[#1C1C20] dark:focus-within:border-white/50"
          >
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              dir="ltr"
              value={qInputValue ?? ''}
              onFocus={() => setInlineFocused(true)}
              onBlur={() => setInlineFocused(false)}
              onChange={(e) => handleInlineChange(e.target.value)}
              placeholder={t.gaugeInlinePlaceholder}
              aria-label={t.gaugeInlinePlaceholder}
              className="font-num min-h-[38px] w-full min-w-0 bg-transparent text-right text-[15px] font-semibold text-[var(--text-primary)] focus:outline-none"
            />
            <span className="shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
              {c.units}
            </span>
          </div>
        </div>
      )}

      <p className="text-[11px] font-medium text-[var(--text-muted)]">
        {t.gaugeThresholdCaption}
      </p>
    </section>
  );
}

function SmartAdvisorCard({
  language,
  currency,
  advisor,
}: {
  language: Language;
  currency: CurrencyCode;
  advisor: SmartAdvisorResult;
}) {
  const t = COPY[language].analysisTools;
  const c = COPY[language].common;
  const be = COPY[language].newAnalysis;

  return (
    <section className="space-y-3 rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-4 w-4 text-[#84A80C] dark:text-[#B6E21E]" />
          <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
            {t.advisorTitle}
          </h3>
        </div>
        <span className="text-[11px] font-medium text-[var(--text-muted)]">
          {t.advisorOfflineHint}
        </span>
      </div>

      {/* Case 1: R <= VC */}
      {advisor.status === 'non_viable' && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[var(--semantic-loss)]/40 bg-[var(--semantic-loss-soft)] px-3.5 py-3 text-[12.5px] text-[var(--semantic-loss)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-bold">{t.advisorNonViableTitle}</p>
            <p className="leading-relaxed text-[var(--text-primary)]">
              {t.advisorNonViableDesc}
            </p>
          </div>
        </div>
      )}

      {/* Case 2: Q is empty -> show ONLY CM and CM ratio and ask for Q */}
      {advisor.status === 'no_q' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[var(--bg-input)]/55 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                {COPY[language].newAnalysis.cmRatioLabel}
              </p>
              <p
                dir="ltr"
                className="font-num mt-0.5 text-[15px] font-bold text-[var(--text-primary)]"
              >
                {advisor.cmRatioPct !== null
                  ? `${formatNumber(advisor.cmRatioPct, 1)}%`
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--bg-input)]/55 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                {COPY[language].results.mosLabel ? COPY[language].analysisTools.simulatorRowCm : 'CM'}
              </p>
              <p
                dir="ltr"
                className="font-num mt-0.5 text-[15px] font-bold text-[var(--text-primary)]"
              >
                {formatMoneyPrecise(advisor.cm, currency)}
              </p>
            </div>
          </div>
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            {t.advisorNoQPrompt}
          </p>
        </div>
      )}

      {/* Case 3 & 4: Loss (Q < BEP), including Q === 0 guarded */}
      {(advisor.status === 'loss' || advisor.status === 'loss_zero_q') && (
        <div className="space-y-2.5">
          {/* Card 1: Suggested Selling Price */}
          <div className="rounded-xl bg-[var(--bg-input)]/55 p-3.5">
            <p className="text-[11.5px] font-semibold text-[var(--text-muted)]">
              {t.advisorLossPriceTitle}
            </p>
            {advisor.status === 'loss_zero_q' ? (
              <p className="mt-1 text-[12.5px] font-medium leading-relaxed text-[var(--semantic-loss)]">
                {t.advisorZeroQPriceMsg}
              </p>
            ) : (
              <>
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                  <span
                    dir="ltr"
                    className="font-num text-[17px] font-bold text-[var(--text-primary)]"
                  >
                    {advisor.suggestedPrice !== null
                      ? formatMoneyPrecise(advisor.suggestedPrice, currency)
                      : '—'}
                  </span>
                  {advisor.priceIncreaseAmount !== null &&
                    advisor.priceIncreasePct !== null && (
                      <span
                        dir="ltr"
                        className="font-num text-[12px] font-semibold text-[#B45309] dark:text-[#FBBF24]"
                      >
                        {t.advisorLossPriceMeta
                          .replace(
                            '{delta}',
                            formatMoneyPrecise(
                              advisor.priceIncreaseAmount,
                              currency,
                            ),
                          )
                          .replace(
                            '{pct}',
                            formatNumber(advisor.priceIncreasePct, 1),
                          )}
                      </span>
                    )}
                </div>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                  {t.advisorLossPriceObjective}
                </p>
              </>
            )}
          </div>

          {/* Card 2: Required Fixed Cost Reduction */}
          <div className="rounded-xl bg-[var(--bg-input)]/55 p-3.5">
            <p className="text-[11.5px] font-semibold text-[var(--text-muted)]">
              {t.advisorLossFcTitle}
            </p>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
              <span
                dir="ltr"
                className="font-num text-[17px] font-bold text-[var(--text-primary)]"
              >
                {advisor.fixedCostReduction !== null
                  ? formatMoneyPrecise(advisor.fixedCostReduction, currency)
                  : '—'}
              </span>
              {advisor.fixedCostReductionPct !== null &&
                advisor.newFixedCosts !== null && (
                  <span
                    dir="ltr"
                    className="font-num text-[12px] font-semibold text-[var(--text-secondary)]"
                  >
                    {t.advisorLossFcMeta
                      .replace(
                        '{pct}',
                        formatNumber(advisor.fixedCostReductionPct, 1),
                      )
                      .replace(
                        '{newFc}',
                        formatMoneyPrecise(advisor.newFixedCosts, currency),
                      )}
                  </span>
                )}
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
              {t.advisorLossFcObjective}
            </p>
          </div>

          {/* Card 3: Units Needed to Break Even */}
          <div className="rounded-xl bg-[var(--bg-input)]/55 p-3.5">
            <p className="text-[11.5px] font-semibold text-[var(--text-muted)]">
              {t.advisorLossUnitsTitle}
            </p>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
              <span
                dir="ltr"
                className="font-num text-[17px] font-bold text-[var(--text-primary)]"
              >
                {advisor.breakEvenUnits !== null ? (
                  <UnitValue
                    value={formatNumber(advisor.breakEvenUnits, 2)}
                    unit={c.units}
                    language={language}
                    unitClassName="text-[0.72em] font-medium text-[var(--text-muted)]"
                  />
                ) : (
                  '—'
                )}
              </span>
              {advisor.additionalUnitsNeeded !== null && (
                <span
                  dir="ltr"
                  className="font-num text-[12px] font-semibold text-[var(--semantic-loss)]"
                >
                  {t.advisorLossUnitsMeta.replace(
                    '{extra}',
                    formatNumber(advisor.additionalUnitsNeeded, 2),
                  )}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
              {t.advisorLossUnitsObjective}
            </p>
          </div>
        </div>
      )}

      {/* Case 5 & 6: Exactly at Break-Even OR Profit */}
      {(advisor.status === 'breakeven_exact' || advisor.status === 'profit') && (
        <div className="space-y-3">
          {advisor.status === 'breakeven_exact' && (
            <div className="rounded-xl border border-[#B6E21E]/60 bg-[#F2FCE2] px-3.5 py-2.5 text-[12.5px] font-bold text-[#0B0B0B] dark:border-[#B6E21E]/35 dark:bg-[#B6E21E]/14 dark:text-[#B6E21E]">
              {t.advisorExactBepTitle}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl bg-[var(--bg-input)]/55 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                {t.simulatorRowCm}
              </p>
              <p
                dir="ltr"
                className="font-num mt-0.5 text-[15px] font-bold text-[var(--text-primary)]"
              >
                {formatMoneyPrecise(advisor.cm, currency)}
              </p>
            </div>

            <div className="rounded-xl bg-[var(--bg-input)]/55 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                {be.cmRatioLabel}
              </p>
              <p
                dir="ltr"
                className="font-num mt-0.5 text-[15px] font-bold text-[var(--text-primary)]"
              >
                {advisor.cmRatioPct !== null
                  ? `${formatNumber(advisor.cmRatioPct, 1)}%`
                  : '—'}
              </p>
            </div>

            <div className="rounded-xl bg-[var(--bg-input)]/55 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                {t.advisorExtra100Label}
              </p>
              <p
                dir="ltr"
                className="font-num mt-0.5 text-[15px] font-bold text-[var(--semantic-profit)]"
              >
                {advisor.profitPerExtra100Units !== null
                  ? formatMoneyPrecise(advisor.profitPerExtra100Units, currency, {
                      signed: true,
                    })
                  : '—'}
              </p>
            </div>
          </div>

          <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
            {t.advisorExtra100Assumption}
          </p>
        </div>
      )}
    </section>
  );
}

interface CompactSimRowProps {
  id: string;
  label: string;
  simValue: number;
  origValue: number;
  maxBound: number;
  isOverridden: boolean;
  isRtl: boolean;
  currency: CurrencyCode;
  onChangeValue: (nextValue: number | null) => void;
}

function CompactSimRow({
  id,
  label,
  simValue,
  origValue,
  maxBound,
  isOverridden,
  isRtl,
  currency,
  onChangeValue,
}: CompactSimRowProps) {
  const minValue = 0;
  const maxValue = Number.isFinite(maxBound) && maxBound > 0 ? maxBound : 0;
  const isDisabled = maxValue <= 0 || !Number.isFinite(simValue);

  const clampedSim = !isDisabled
    ? Math.max(minValue, Math.min(maxValue, simValue))
    : 0;
  const handlePct =
    !isDisabled && maxValue > 0 ? (clampedSim / maxValue) * 100 : 0;
  const origPct =
    !isDisabled && maxValue > 0
      ? Math.max(0, Math.min(100, (origValue / maxValue) * 100))
      : 0;

  const dragStep =
    maxValue <= 10 ? 0.5 : maxValue <= 100 ? 1 : maxValue / 100;

  const handleRangeChange = (raw: number) => {
    if (isDisabled || !Number.isFinite(raw)) return;
    const snapped = Math.max(
      minValue,
      Math.min(maxValue, Math.round(raw / dragStep) * dragStep),
    );
    if (Math.abs(snapped - origValue) < dragStep * 0.4) {
      onChangeValue(null);
      return;
    }
    onChangeValue(Number(snapped.toFixed(2)));
  };

  const pctDelta =
    !isOverridden || Math.abs(simValue - origValue) < 0.0001
      ? 0
      : origValue > 0
        ? Math.round(((simValue - origValue) / origValue) * 100)
        : null;

  const sliderDir = isRtl ? 'rtl' : 'ltr';

  return (
    <div className="py-1.5">
      <div className="grid grid-cols-[104px_1fr_114px] items-center gap-2 sm:grid-cols-[156px_1fr_140px] sm:gap-3">
        <label
          htmlFor={id}
          className="text-start text-[12px] font-semibold leading-tight text-[var(--text-primary)] sm:text-[12.5px]"
        >
          {label}
        </label>

        <div className="space-y-0.5">
          <div dir={sliderDir} className="relative flex h-6 w-full items-center">
            <div className="pointer-events-none absolute inset-x-[8px] top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-[#E5E7EB] dark:bg-white/15">
              <div
                className="absolute inset-y-0 start-0 rounded-full bg-[#97BC18] transition-[width] duration-75 dark:bg-[#9CC41B]"
                style={{ width: `${handlePct}%` }}
              />
              {isOverridden && Math.abs(handlePct - origPct) > 1.5 && (
                <span
                  aria-hidden="true"
                  className={`absolute top-0 bottom-0 w-[1.5px] bg-[#0B0B0B]/40 dark:bg-white/50 ${
                    isRtl ? 'translate-x-1/2' : '-translate-x-1/2'
                  }`}
                  style={isRtl ? { right: `${origPct}%` } : { left: `${origPct}%` }}
                />
              )}
            </div>

            <div className="pointer-events-none absolute inset-x-[8px] top-1/2 h-4 -translate-y-1/2">
              <span
                aria-hidden="true"
                className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-white shadow-sm dark:border-[#0B0B0E] ${
                  isRtl
                    ? 'translate-x-1/2 transition-[right] duration-75'
                    : '-translate-x-1/2 transition-[left] duration-75'
                } ${
                  isDisabled
                    ? 'bg-[var(--text-muted)]/50'
                    : 'bg-[#0B0B0B] dark:bg-[#B6E21E]'
                }`}
                style={isRtl ? { right: `${handlePct}%` } : { left: `${handlePct}%` }}
              />
            </div>

            <input
              id={id}
              type="range"
              min={minValue}
              max={maxValue}
              step="any"
              dir={sliderDir}
              value={clampedSim}
              disabled={isDisabled}
              aria-valuemin={minValue}
              aria-valuemax={maxValue}
              aria-valuenow={clampedSim}
              onChange={(e) => handleRangeChange(Number(e.target.value))}
              className="bp-sim-range bp-no-print relative z-10 h-6 w-full cursor-pointer disabled:cursor-not-allowed"
            />
          </div>

          <div
            dir={sliderDir}
            className="flex items-center justify-between px-1 text-[10px] font-medium text-[var(--text-muted)]"
          >
            <span dir="ltr" className="font-num">
              {formatMoneyPrecise(minValue, currency)}
            </span>
            <span dir="ltr" className="font-num">
              {!isDisabled ? formatMoneyPrecise(maxValue, currency) : '—'}
            </span>
          </div>
        </div>

        <span
          dir="ltr"
          className="font-num whitespace-nowrap text-end text-[11.5px] font-bold text-[var(--text-primary)] sm:text-[12.5px]"
        >
          {Number.isFinite(simValue)
            ? pctDelta !== null
              ? `${formatMoneyPrecise(simValue, currency)} (${formatPctDeltaLabel(pctDelta)})`
              : formatMoneyPrecise(simValue, currency)
            : '—'}
        </span>
      </div>
    </div>
  );
}

const ZERO_DELTAS: WhatIfSimulationInputs = {
  sellingPrice: null,
  variableCost: null,
  fixedCosts: null,
};

export function AnalysisToolsPanel({
  language,
  currency,
  analysis,
  evaluated,
  onInlineUnitsChange,
  deltas: controlledDeltas,
  onChangeDeltas,
}: AnalysisToolsPanelProps) {
  const t = COPY[language].analysisTools;
  const c = COPY[language].common;

  const qValue = resolveSharedUnitsQ(analysis);

  const mainGauge = computeMosGauge({
    fixedCosts: evaluated.effectiveFixedCosts,
    sellingPrice: evaluated.sellingPrice,
    variableCost: evaluated.effectiveVariableCost,
    qValue,
  });

  const mainAdvisor = computeSmartAdvisor({
    fixedCosts: evaluated.effectiveFixedCosts,
    sellingPrice: evaluated.sellingPrice,
    variableCost: evaluated.effectiveVariableCost,
    qValue,
  });

  const [internalDeltas, setInternalDeltas] =
    useState<WhatIfSimulationInputs>(ZERO_DELTAS);

  const deltas = controlledDeltas ?? internalDeltas;
  const updateDeltas = (
    updater:
      | WhatIfSimulationInputs
      | ((prev: WhatIfSimulationInputs) => WhatIfSimulationInputs),
  ) => {
    if (onChangeDeltas) {
      onChangeDeltas(updater);
    } else {
      setInternalDeltas(updater);
    }
  };

  useEffect(() => {
    if (onChangeDeltas) return;
    setInternalDeltas(ZERO_DELTAS);
  }, [
    onChangeDeltas,
    analysis.id,
    analysis.updatedAt,
    evaluated.sellingPrice,
    evaluated.effectiveVariableCost,
    evaluated.effectiveFixedCosts,
    qValue,
    currency,
  ]);

  const simulation = useMemo(
    () =>
      computeWhatIfSimulation({
        analysis,
        evaluated,
        deltas,
      }),
    [analysis, evaluated, deltas],
  );

  const origM = simulation.original;
  const simM = simulation.simulated;

  const unitMaxBound = getDecimalCeiling(
    Math.max(origM.sellingPrice, origM.variableCost, 0),
    10,
  );
  const fixedMaxBound = getDecimalCeiling(origM.fixedCosts, 1000);

  const profitTextColor =
    simM.profitLoss === null
      ? 'text-[var(--text-muted)]'
      : simM.profitLoss > 0.004
        ? 'text-[#15803D] dark:text-[#4ADE80]'
        : simM.profitLoss < -0.004
          ? 'text-[var(--semantic-loss)]'
          : 'text-[var(--text-primary)]';

  return (
    <div className="space-y-4">
      {/* 1. READ-ONLY MARGIN OF SAFETY GAUGE */}
      <MosGaugeCard
        language={language}
        currency={currency}
        gauge={mainGauge}
        title={t.gaugeTitle}
        allowInlineQ
        qInputValue={qValue}
        onInlineUnitsChange={onInlineUnitsChange}
      />

      {/* 2. SMART MANAGEMENT ADVISOR */}
      <SmartAdvisorCard
        language={language}
        currency={currency}
        advisor={mainAdvisor}
      />

      {/* 3. COMPACT WHAT-IF INSTANT SIMULATOR */}
      <section
        className={`bp-print-block space-y-3 rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] ${
          !simulation.isActive ? 'bp-no-print' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="space-y-0.5">
            <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
              {t.simulatorTitle}
            </h3>
            <p className="text-[11.5px] font-medium text-[var(--text-muted)]">
              {t.simulatorSubtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => updateDeltas(ZERO_DELTAS)}
            disabled={!simulation.isActive}
            className="bp-no-print inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)]/70 px-2.5 py-1 text-[11px] font-bold text-[var(--text-primary)] transition hover:border-[#0B0B0B] disabled:cursor-not-allowed disabled:opacity-45 dark:hover:border-white/50"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{t.simulatorResetBtn}</span>
          </button>
        </div>

        {/* 3 Compact Inline Slider Rows */}
        <div className="divide-y divide-[var(--border-hairline)]/55">
          <CompactSimRow
            id="sim-slider-price"
            label={t.simulatorPriceLabel}
            simValue={simM.sellingPrice}
            origValue={origM.sellingPrice}
            maxBound={unitMaxBound}
            isOverridden={deltas.sellingPrice !== null}
            isRtl={language === 'ar'}
            currency={currency}
            onChangeValue={(next) =>
              updateDeltas((prev) => ({ ...prev, sellingPrice: next }))
            }
          />
          <CompactSimRow
            id="sim-slider-vc"
            label={t.simulatorVarLabel}
            simValue={simM.variableCost}
            origValue={origM.variableCost}
            maxBound={unitMaxBound}
            isOverridden={deltas.variableCost !== null}
            isRtl={language === 'ar'}
            currency={currency}
            onChangeValue={(next) =>
              updateDeltas((prev) => ({ ...prev, variableCost: next }))
            }
          />
          <CompactSimRow
            id="sim-slider-fc"
            label={t.simulatorFixedLabel}
            simValue={simM.fixedCosts}
            origValue={origM.fixedCosts}
            maxBound={fixedMaxBound}
            isOverridden={deltas.fixedCosts !== null}
            isRtl={language === 'ar'}
            currency={currency}
            onChangeValue={(next) =>
              updateDeltas((prev) => ({ ...prev, fixedCosts: next }))
            }
          />
        </div>

        {!simM.isViable && (
          <div className="flex items-start gap-2 rounded-xl border border-[var(--semantic-loss)]/40 bg-[var(--semantic-loss-soft)] px-3 py-2 text-[11.5px] font-medium text-[var(--semantic-loss)]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <p className="leading-relaxed text-[var(--text-primary)]">
              {t.simulatorNonViableWarning
                .replace('{R}', formatMoneyPrecise(simM.sellingPrice, currency))
                .replace('{VC}', formatMoneyPrecise(simM.variableCost, currency))}
            </p>
          </div>
        )}

        {/* Compact Bottom 2-Result Summary Row */}
        <div className="grid grid-cols-2 items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)]/45 px-3.5 py-2.5">
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-[11.5px] font-semibold text-[var(--text-muted)]">
              {t.simulatorProjectedBepLabel}:
            </span>
            <span
              dir="ltr"
              className="font-num text-[14px] font-bold text-[var(--text-primary)]"
            >
              {simM.breakEvenUnits !== null ? (
                <UnitValue
                  value={formatNumber(simM.breakEvenUnits, 2)}
                  unit={c.units}
                  language={language}
                  unitClassName="text-[0.78em] font-medium text-[var(--text-muted)]"
                />
              ) : (
                '—'
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline justify-end gap-x-1.5 gap-y-0.5">
            <span className="text-[11.5px] font-semibold text-[var(--text-muted)]">
              {t.simulatorProjectedProfitLabel}:
            </span>
            <span
              dir="ltr"
              className={`font-num text-[14px] font-bold ${profitTextColor}`}
            >
              {simM.profitLoss !== null
                ? formatMoneyPrecise(simM.profitLoss, currency, {
                    accountingNegative: true,
                  })
                : '—'}
            </span>
          </div>
        </div>

        {!simulation.hasQ && (
          <p className="text-[11px] font-medium text-[var(--text-muted)]">
            {t.simulatorNeedQHint}
          </p>
        )}
      </section>
    </div>
  );
}
