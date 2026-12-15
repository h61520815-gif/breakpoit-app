import { AlertTriangle, ArrowLeft, Table2 } from 'lucide-react';
import { useState } from 'react';
import { EvaluatedAnalysis, SavedAnalysis } from '../../engines/analysisTypes';
import { COPY, getBreakEvenLabels } from '../../i18n/translations';
import {
  CurrencyCode,
  Language,
  formatNumber,
} from '../../utils/formatters';
import { WorkspaceTabId, WorkspaceTabs } from '../WorkspaceTabs';

interface TableScreenProps {
  language: Language;
  currency: CurrencyCode;
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  hasCalculated?: boolean;
  isStale?: boolean;
  readOnly?: boolean;
  isLoading?: boolean;
  onChangeDraft?: (updater: (prev: SavedAnalysis) => SavedAnalysis) => void;
  onSelectWorkspaceTab?: (tab: WorkspaceTabId) => void;
  onBack: () => void;
}

export function TableScreen({
  language,
  analysis,
  evaluated,
  hasCalculated = true,
  isStale = false,
  readOnly = false,
  isLoading = false,
  onChangeDraft,
  onSelectWorkspaceTab,
  onBack,
}: TableScreenProps) {
  const t = COPY[language].table;
  const na = COPY[language].newAnalysis;
  const c = COPY[language].common;
  const be = getBreakEvenLabels(language);
  const [horizontalView, setHorizontalView] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );

  if (isLoading) {
    return (
      <div className="space-y-3">
        <div className="h-12 animate-pulse rounded-2xl bg-[var(--bg-input)]" />
        <div className="h-72 animate-pulse rounded-[20px] bg-[var(--bg-input)]" />
        <p className="text-center text-[12px] text-[var(--text-muted)]">
          {c.loading}
        </p>
      </div>
    );
  }

  const emptyOrNonViable =
    !hasCalculated ||
    !evaluated.hasChartInputs ||
    !evaluated.isViable ||
    evaluated.tableRows.length === 0;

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
              {t.title}
            </h1>

            <div className="w-[44px]" />
          </header>

          {onSelectWorkspaceTab && (
            <WorkspaceTabs
              language={language}
              activeTab="table"
              onSelectTab={onSelectWorkspaceTab}
            />
          )}
        </>
      )}

      {/* Layout Switcher: Vertical Table (12x4) vs 4x12 Horizontal Matrix */}
      {hasCalculated && evaluated.hasChartInputs && evaluated.isViable && (
        <div className="grid grid-cols-2 gap-1.5 rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-input)] p-1">
          <button
            type="button"
            onClick={() => setHorizontalView(false)}
            className={`min-h-[40px] truncate rounded-[clamp(0.875rem,2vw,1.125rem)] px-2 text-[clamp(0.6875rem,2.7vw,0.75rem)] font-semibold whitespace-nowrap transition-colors ${
              !horizontalView
                ? 'liquid-glass-chip text-white'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {t.viewVertical}
          </button>
          <button
            type="button"
            onClick={() => setHorizontalView(true)}
            className={`min-h-[40px] truncate rounded-[clamp(0.875rem,2vw,1.125rem)] px-2 text-[clamp(0.6875rem,2.7vw,0.75rem)] font-semibold whitespace-nowrap transition-colors ${
              horizontalView
                ? 'liquid-glass-chip text-white'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {t.viewMatrix}
          </button>
        </div>
      )}

      {/* Start = | Step = (12-point sensitivity schedule) */}
      {!readOnly && onChangeDraft && hasCalculated && !emptyOrNonViable && (
        <section dir="ltr" className="grid grid-cols-2 gap-2.5 text-left">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5">
            <label
              htmlFor="tbl-start"
              dir="ltr"
              className="block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {be.startLabel}
            </label>
            <input
              id="tbl-start"
              type="number"
              inputMode="numeric"
              min="0"
              dir="ltr"
              value={analysis.tableStart ?? ''}
              placeholder="0"
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (raw === '') {
                  onChangeDraft((prev) => ({ ...prev, tableStart: null }));
                  return;
                }
                const n = Number(raw);
                if (Number.isFinite(n) && n >= 0) {
                  onChangeDraft((prev) => ({ ...prev, tableStart: n }));
                }
              }}
              className="font-num min-h-[44px] w-full bg-transparent text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5">
            <label
              htmlFor="tbl-step"
              dir="ltr"
              className="block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {be.stepLabel}
            </label>
            <input
              id="tbl-step"
              type="number"
              inputMode="numeric"
              min="1"
              dir="ltr"
              value={analysis.tableStep ?? ''}
              placeholder={String(evaluated.effectiveTableStep)}
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (raw === '') {
                  onChangeDraft((prev) => ({ ...prev, tableStep: null }));
                  return;
                }
                const n = Number(raw);
                if (Number.isFinite(n) && n > 0) {
                  onChangeDraft((prev) => ({ ...prev, tableStep: n }));
                }
              }}
              className="font-num min-h-[44px] w-full bg-transparent text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </section>
      )}

      {isStale && !emptyOrNonViable && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-[12px] font-medium text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{na.valuesChangedNotice}</span>
        </div>
      )}

      {/* Explicit Empty / Non-Viable Error State */}
      {emptyOrNonViable ? (
        <section className="flex flex-col items-center rounded-[var(--bp-card-radius-sm)] border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[clamp(1.25rem,4vw,2rem)] text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-input)] text-[var(--text-primary)]">
            {!hasCalculated || !evaluated.hasChartInputs ? (
              <Table2 className="h-6 w-6" />
            ) : (
              <AlertTriangle className="h-6 w-6 text-[var(--semantic-loss)]" />
            )}
          </span>
          <h2 className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">
            {!hasCalculated
              ? na.chartPlaceholder
              : !evaluated.hasChartInputs
                ? t.emptyTitle
                : t.nonViableTitle}
          </h2>
          {hasCalculated && (
            <p className="mt-1.5 max-w-xs text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {!evaluated.hasChartInputs ? t.emptyDesc : t.nonViableDesc}
            </p>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={
                onSelectWorkspaceTab
                  ? () => onSelectWorkspaceTab('analysis')
                  : onBack
              }
              className="liquid-glass-btn mt-5 min-h-[44px] rounded-[20px] px-5 text-[13px] font-semibold text-white"
            >
              {t.openInputs}
            </button>
          )}
        </section>
      ) : horizontalView && evaluated.t5HorizontalColumns.length > 0 ? (
        /* Horizontal 4x12 Table */
        <section className="overflow-hidden rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-[12px]">
              <tbody className="divide-y divide-[var(--border-hairline)]">
                <tr className="h-10 bg-[var(--bg-input)] font-semibold">
                  <th className="sticky start-0 z-10 border-e border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-start whitespace-nowrap text-[var(--text-primary)]">
                    <span>{be.tableCols.volume}</span>
                    <span className="ms-1 text-[0.82em] font-normal text-[var(--text-muted)]">
                      ({c.units})
                    </span>
                  </th>
                  {evaluated.t5HorizontalColumns.map((col) => (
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
                  {evaluated.t5HorizontalColumns.map((col) => (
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
                  {evaluated.t5HorizontalColumns.map((col) => (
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
                  {evaluated.t5HorizontalColumns.map((col) => (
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
        </section>
      ) : (
        /* Vertical Table: Volume | Revenue | Cost | Profit (12 rows) */
        <section className="overflow-hidden rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <div className="max-h-[min(62dvh,35rem)] overflow-auto">
            <table className="w-full min-w-[340px] border-collapse text-[12px] sm:text-[13px]">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-hairline)] bg-[var(--bg-input)]">
                <tr className="h-11 text-[var(--text-secondary)]">
                  <th className="px-3 text-start font-medium whitespace-nowrap">
                    <span>{be.tableCols.volume}</span>
                    <span className="ms-1 text-[0.82em] font-normal text-[var(--text-muted)]">
                      ({c.units})
                    </span>
                  </th>
                  <th className="px-3 text-end font-medium whitespace-nowrap">
                    {be.tableCols.revenue}
                  </th>
                  <th className="px-3 text-end font-medium whitespace-nowrap">
                    {be.tableCols.cost}
                  </th>
                  <th className="px-3 text-end font-medium whitespace-nowrap">
                    {be.tableCols.profit}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {evaluated.tableRows.map((row) => {
                  const profitColor =
                    row.profit < -0.004
                      ? 'text-[var(--semantic-loss)]'
                      : row.profit > 0.004
                        ? 'text-[var(--semantic-profit)]'
                        : 'text-[var(--semantic-breakeven)]';

                  return (
                    <tr
                      key={row.index}
                      className={`h-[42px] transition-colors ${
                        row.isBreakEvenRow
                          ? 'bg-[#B6E21E]/28 font-semibold dark:bg-[#B6E21E]/22'
                          : 'hover:bg-[var(--bg-input)]/60'
                      }`}
                    >
                      <td className="px-3 text-start whitespace-nowrap">
                        <span dir="ltr" className="font-num text-[var(--text-primary)]">
                          {formatNumber(row.units, 0)}
                        </span>
                        {row.isBreakEvenRow && (
                          <span className="ms-1.5 text-[10px] font-bold text-[#0B0B0B] dark:text-[#B6E21E]">
                            · {t.bepBadge}
                          </span>
                        )}
                      </td>
                      <td dir="ltr" className="font-num px-3 text-end whitespace-nowrap text-[var(--text-primary)]">
                        {formatNumber(row.totalRevenue, 0)}
                      </td>
                      <td dir="ltr" className="font-num px-3 text-end whitespace-nowrap text-[var(--text-secondary)]">
                        {formatNumber(row.totalCosts, 0)}
                      </td>
                      <td
                        dir="ltr"
                        className={`font-num px-3 text-end font-semibold whitespace-nowrap ${profitColor}`}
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
        </section>
      )}
    </div>
  );
}
