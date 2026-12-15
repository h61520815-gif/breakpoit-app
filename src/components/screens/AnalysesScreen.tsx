import {
  ArrowLeft,
  Award,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SavedAnalysis,
  SavedMultiProductAnalysis,
  SavedScenarioSet,
} from '../../engines/analysisTypes';
import { evaluateAnalysis, normalizePeriodType } from '../../engines/evaluateAnalysis';
import {
  evaluateMultiProductBasket,
  formatMultiProductCurrency,
  formatMultiProductDecimal,
  formatWholeUnitsCount,
} from '../../engines/multiProductBreakeven';
import {
  compareScenarioPlans,
  formatExactCurrency,
} from '../../engines/scenarioComparison';
import { COPY } from '../../i18n/translations';
import {
  CurrencyCode,
  Language,
  formatCurrency,
  formatNumber,
} from '../../utils/formatters';
import { UnitValue } from '../UnitValue';

export type HistoryTypeTab = 'all' | 'single' | 'basket' | 'scenarios';
type TimeFilter = 'all' | 'today' | 'week' | 'month';

interface AnalysesScreenProps {
  language: Language;
  currency: CurrencyCode;
  history: SavedAnalysis[];
  multiProductAnalyses?: SavedMultiProductAnalysis[];
  scenarioSets?: SavedScenarioSet[];
  activeId: string | null;
  searchQuery?: string;
  resetTrigger?: number;
  onChangeSearchQuery?: (q: string) => void;
  onOpenResults: (item: SavedAnalysis) => void;
  onOpenTable: (item: SavedAnalysis) => void;
  onEditItem: (item: SavedAnalysis) => void;
  onRenameSingleItem?: (item: SavedAnalysis, nextName: string) => void;
  onDuplicateItem: (item: SavedAnalysis) => void;
  onShareItem: (item: SavedAnalysis) => Promise<void> | void;
  onDeleteItem: (id: string) => void;
  onOpenMultiProductItem?: (item: SavedMultiProductAnalysis) => void;
  onRenameMultiProductItem?: (
    item: SavedMultiProductAnalysis,
    nextName: string,
  ) => void;
  onDuplicateMultiProductItem?: (item: SavedMultiProductAnalysis) => void;
  onDeleteMultiProductItem?: (id: string) => void;
  onCreateMultiProduct?: () => void;
  onOpenScenarioSet?: (item: SavedScenarioSet) => void;
  onRenameScenarioSet?: (item: SavedScenarioSet, nextName: string) => void;
  onDuplicateScenarioSet?: (item: SavedScenarioSet) => void;
  onDeleteScenarioSet?: (id: string) => void;
  onCreateScenarioSet?: () => void;
  onCreateNew: () => void;
  onLoadSampleToHistory: () => void;
  onBack: () => void;
}

type UnifiedHistoryItem =
  | {
      kind: 'single';
      key: string;
      sortTs: number;
      rawDateIso: string;
      item: SavedAnalysis;
    }
  | {
      kind: 'basket';
      key: string;
      sortTs: number;
      rawDateIso: string;
      item: SavedMultiProductAnalysis;
    }
  | {
      kind: 'scenarios';
      key: string;
      sortTs: number;
      rawDateIso: string;
      item: SavedScenarioSet;
    };

function parseSortTs(updatedAt?: string, createdAt?: string): number {
  const raw = updatedAt || createdAt || '';
  const ts = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(ts) ? ts : 0;
}

function formatDisplayDate(
  explicitDate: string | undefined,
  fallbackIso: string,
  language: Language,
): string {
  const cleanExplicit = explicitDate?.trim();
  if (cleanExplicit) return cleanExplicit;
  const ts = fallbackIso ? Date.parse(fallbackIso) : NaN;
  if (!Number.isFinite(ts)) return '';
  try {
    const locale =
      language === 'ar' ? 'ar-EG' : language === 'de' ? 'de-DE' : 'en-US';
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(ts));
  } catch {
    return fallbackIso.slice(0, 10);
  }
}

const HISTORY_PAGE_SIZE = 40;

export function AnalysesScreen({
  language,
  currency,
  history,
  multiProductAnalyses = [],
  scenarioSets = [],
  activeId,
  searchQuery = '',
  resetTrigger = 0,
  onChangeSearchQuery,
  onOpenResults,
  onOpenTable,
  onEditItem,
  onRenameSingleItem,
  onDuplicateItem,
  onShareItem,
  onDeleteItem,
  onOpenMultiProductItem,
  onRenameMultiProductItem,
  onDuplicateMultiProductItem,
  onDeleteMultiProductItem,
  onCreateMultiProduct,
  onOpenScenarioSet,
  onRenameScenarioSet,
  onDuplicateScenarioSet,
  onDeleteScenarioSet,
  onCreateScenarioSet,
  onCreateNew,
  onLoadSampleToHistory,
  onBack,
}: AnalysesScreenProps) {
  const t = COPY[language].analyses;
  const ptCopy = COPY[language].newAnalysis;
  const scenariosCopy = COPY[language].scenarios;
  const c = COPY[language].common;

  const [typeTab, setTypeTab] = useState<HistoryTypeTab>('all');
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [visibleCount, setVisibleCount] = useState(HISTORY_PAGE_SIZE);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTypeTab('all');
    setTimeFilter('all');
    setVisibleCount(HISTORY_PAGE_SIZE);
  }, [resetTrigger]);

  useEffect(() => {
    setVisibleCount(HISTORY_PAGE_SIZE);
  }, [typeTab, timeFilter, searchQuery]);

  const periodLabel = (p: SavedAnalysis['periodType'], custom?: string) => {
    const norm = normalizePeriodType(p);
    if (norm === 'daily') return ptCopy.periodDaily;
    if (norm === 'monthly') return ptCopy.periodMonthly;
    if (norm === 'quarterly') return ptCopy.periodQuarterly;
    if (norm === 'yearly') return ptCopy.periodYearly;
    return custom?.trim() || ptCopy.periodCustom;
  };

  const singleCount = history.length;
  const basketCount = multiProductAnalyses.length;
  const scenariosCount = scenarioSets.length;
  const allCount = singleCount + basketCount + scenariosCount;

  const activeTabRawCount =
    typeTab === 'all'
      ? allCount
      : typeTab === 'single'
        ? singleCount
        : typeTab === 'basket'
          ? basketCount
          : scenariosCount;

  const unifiedAll = useMemo<UnifiedHistoryItem[]>(() => {
    const items: UnifiedHistoryItem[] = [];
    for (const item of history) {
      const iso = item.updatedAt || item.createdAt || '';
      items.push({
        kind: 'single',
        key: `single:${item.id}`,
        sortTs: parseSortTs(item.updatedAt, item.createdAt),
        rawDateIso: iso,
        item,
      });
    }
    for (const item of multiProductAnalyses) {
      const iso = item.updatedAt || item.createdAt || '';
      items.push({
        kind: 'basket',
        key: `basket:${item.id}`,
        sortTs: parseSortTs(item.updatedAt, item.createdAt),
        rawDateIso: iso,
        item,
      });
    }
    for (const item of scenarioSets) {
      const iso = item.updatedAt || item.createdAt || '';
      items.push({
        kind: 'scenarios',
        key: `scenarios:${item.id}`,
        sortTs: parseSortTs(item.updatedAt, item.createdAt),
        rawDateIso: iso,
        item,
      });
    }
    return items.sort((a, b) => b.sortTs - a.sortTs);
  }, [history, multiProductAnalyses, scenarioSets]);

  const filtered = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();
    const q = searchQuery.trim().toLowerCase();

    return unifiedAll.filter((entry) => {
      if (typeTab !== 'all' && entry.kind !== typeTab) return false;

      if (timeFilter !== 'all') {
        const ts = entry.rawDateIso ? Date.parse(entry.rawDateIso) : NaN;
        if (Number.isNaN(ts)) return false;
        const diffMs = now.getTime() - ts;
        if (timeFilter === 'today' && ts < startOfToday && diffMs > 86_400_000) {
          return false;
        }
        if (timeFilter === 'week' && diffMs > 7 * 86_400_000) {
          return false;
        }
        if (timeFilter === 'month' && diffMs > 30 * 86_400_000) {
          return false;
        }
      }

      if (q) {
        let hayParts: (string | undefined)[] = [];
        if (entry.kind === 'single') {
          const ev = evaluateAnalysis(entry.item);
          hayParts = [
            entry.item.title,
            entry.item.periodName,
            entry.item.periodCustomLabel,
            entry.item.periodDate,
            ev.analysisTab,
            t.filterSingleProduct,
            ev.analysisTab === 'sales_evaluation'
              ? t.filterSalesEvaluation
              : t.filterRequiredUnits,
            entry.item.currency,
          ];
        } else if (entry.kind === 'basket') {
          hayParts = [
            entry.item.name,
            entry.item.date,
            entry.item.currency,
            t.filterProductBasket,
            ...entry.item.products.map((p) => p.name),
          ];
        } else {
          hayParts = [
            entry.item.title,
            entry.item.planA.name,
            entry.item.planB.name,
            entry.item.currency,
            t.filterScenarios,
          ];
        }
        const hay = hayParts.filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [unifiedAll, typeTab, timeFilter, searchQuery, t]);

  const visibleEntries = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount],
  );
  const hasMoreEntries = visibleEntries.length < filtered.length;

  useEffect(() => {
    if (!hasMoreEntries) return;
    const target = loadMoreRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) =>
            Math.min(filtered.length, prev + HISTORY_PAGE_SIZE),
          );
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMoreEntries, filtered.length]);

  const hasActiveFilters =
    typeTab !== 'all' || timeFilter !== 'all' || searchQuery.trim() !== '';

  const handleResetAllFilters = () => {
    setTypeTab('all');
    setTimeFilter('all');
    onChangeSearchQuery?.('');
  };

  const handleShare = async (item: SavedAnalysis) => {
    await onShareItem(item);
    setCopiedId(item.id);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === item.id ? null : curr));
    }, 2200);
  };

  const handleStartRename = (key: string, currentTitle: string) => {
    setRenamingKey(key);
    setRenameDraft(currentTitle);
  };

  const handleCancelRename = () => {
    setRenamingKey(null);
    setRenameDraft('');
  };

  const handleCommitRename = (entry: UnifiedHistoryItem) => {
    const clean = renameDraft.trim().slice(0, 140);
    if (!clean) {
      handleCancelRename();
      return;
    }
    if (entry.kind === 'single') {
      onRenameSingleItem?.(entry.item, clean);
    } else if (entry.kind === 'basket') {
      onRenameMultiProductItem?.(entry.item, clean);
    } else {
      onRenameScenarioSet?.(entry.item, clean);
    }
    setRenamingKey(null);
    setRenameDraft('');
  };

  const handleCreateForActiveTab = () => {
    if (typeTab === 'basket' && onCreateMultiProduct) {
      onCreateMultiProduct();
    } else if (typeTab === 'scenarios' && onCreateScenarioSet) {
      onCreateScenarioSet();
    } else {
      onCreateNew();
    }
  };

  const typeTabs: { id: HistoryTypeTab; label: string; count: number }[] = [
    { id: 'all', label: t.filterAll, count: allCount },
    { id: 'single', label: t.filterSingleProduct, count: singleCount },
    { id: 'basket', label: t.filterProductBasket, count: basketCount },
    { id: 'scenarios', label: t.filterScenarios, count: scenariosCount },
  ];

  const timeTabs: { id: TimeFilter; label: string }[] = [
    { id: 'all', label: t.filterTimeAll },
    { id: 'today', label: t.filterToday },
    { id: 'week', label: t.filterWeek },
    { id: 'month', label: t.filterMonth },
  ];

  const emptyStateCopy = (() => {
    if (activeTabRawCount > 0) {
      return {
        title: t.noMatchTitle,
        desc: t.noMatchDesc,
        cta: t.resetFiltersBtn,
        onCta: handleResetAllFilters,
        showDemo: false,
      };
    }
    if (typeTab === 'single') {
      return {
        title: t.emptySingleTitle,
        desc: t.emptySingleDesc,
        cta: t.createFirst,
        onCta: onCreateNew,
        showDemo: true,
      };
    }
    if (typeTab === 'basket') {
      return {
        title: t.emptyBasketTitle,
        desc: t.emptyBasketDesc,
        cta: t.createBasketFirst,
        onCta: () => onCreateMultiProduct?.(),
        showDemo: false,
      };
    }
    if (typeTab === 'scenarios') {
      return {
        title: t.emptyScenariosTitle,
        desc: t.emptyScenariosDesc,
        cta: t.createScenarioFirst,
        onCta: () => onCreateScenarioSet?.(),
        showDemo: false,
      };
    }
    return {
      title: t.emptyTitle,
      desc: t.empty,
      cta: t.createFirst,
      onCta: onCreateNew,
      showDemo: true,
    };
  })();

  const renderBadge = (kind: UnifiedHistoryItem['kind']) => {
    if (kind === 'single') {
      return (
        <span className="inline-flex items-center rounded-lg border border-[#B6E21E]/55 bg-[#B6E21E]/20 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-[#365314] dark:border-[#B6E21E]/40 dark:bg-[#B6E21E]/15 dark:text-[#B6E21E]">
          {t.filterSingleProduct}
        </span>
      );
    }
    if (kind === 'basket') {
      return (
        <span className="inline-flex items-center rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300">
          {t.filterProductBasket}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-lg border border-sky-500/35 bg-sky-500/12 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300">
        {t.filterScenarios}
      </span>
    );
  };

  return (
    <div className="w-full max-w-full space-y-[var(--bp-section-gap)]">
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

        <button
          type="button"
          onClick={handleCreateForActiveTab}
          aria-label={
            typeTab === 'basket'
              ? t.createBasketFirst
              : typeTab === 'scenarios'
                ? t.createScenarioFirst
                : t.createFirst
          }
          className="lime-sheen-btn flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#B6E21E] text-[#0B0B0B]"
        >
          <Plus className="h-5 w-5" strokeWidth={2.3} />
        </button>
      </header>

      <div className="space-y-2.5">
        <p className="text-[13px] text-[var(--text-secondary)]">{t.subtitle}</p>

        {/* Row 1: 4 Type Tabs with Live Counts (horizontally scrollable inside own container on phones; clean row on laptops) */}
        <div
          role="tablist"
          aria-label={t.title}
          className="flex w-full max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-input)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-wrap lg:overflow-visible"
        >
          {typeTabs.map((tab) => {
            const active = typeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTypeTab(tab.id)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[14px] px-3 text-[12px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'liquid-glass-chip text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  dir="ltr"
                  className={`font-num inline-flex min-w-[20px] items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                    active
                      ? 'bg-[#B6E21E] text-[#0B0B0B]'
                      : 'bg-black/8 text-[var(--text-muted)] dark:bg-white/10'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 2: Time Filters (unchanged) + Search Box */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex w-full max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-input)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:w-auto lg:flex-wrap lg:overflow-visible">
            {timeTabs.map((tb) => {
              const active = timeFilter === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setTimeFilter(tb.id)}
                  className={`min-h-[38px] shrink-0 rounded-[14px] px-3 text-[12px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'liquid-glass-chip text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tb.label}
                </button>
              );
            })}
          </div>

          {onChangeSearchQuery && (
            <div className="relative flex-1 lg:max-w-xs">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onChangeSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="min-h-[44px] w-full rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] ps-9 pe-3 text-[16px] text-[var(--text-primary)] placeholder:text-[13px] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </div>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-[14px] border border-[#B6E21E]/55 bg-[#B6E21E]/15 px-3.5 text-[12px] font-semibold whitespace-nowrap text-[#365314] transition-colors hover:bg-[#B6E21E]/25 dark:border-[#B6E21E]/40 dark:bg-[#B6E21E]/15 dark:text-[#B6E21E]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t.resetFiltersBtn}</span>
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[var(--bp-card-radius)] border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[clamp(1.25rem,4vw,2rem)] text-center">
          <p className="text-[15px] font-semibold text-[var(--text-primary)]">
            {emptyStateCopy.title}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] text-[var(--text-secondary)]">
            {emptyStateCopy.desc}
          </p>
          <div className="mt-5 flex flex-col items-center gap-2.5 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={emptyStateCopy.onCta}
              className="liquid-glass-btn min-h-[44px] w-full rounded-[20px] px-5 text-[13px] font-semibold text-white sm:w-auto"
            >
              {emptyStateCopy.cta}
            </button>
            {emptyStateCopy.showDemo && (
              <button
                type="button"
                onClick={onLoadSampleToHistory}
                className="min-h-[42px] w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 text-[12px] font-medium text-[var(--text-primary)] sm:w-auto"
              >
                {t.loadDemo}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
        <div className="grid grid-cols-1 gap-[var(--bp-stat-gap)] md:grid-cols-2">
          {visibleEntries.map((entry) => {
            const isRenaming = renamingKey === entry.key;

            if (entry.kind === 'single') {
              const item = entry.item;
              const ev = evaluateAnalysis(item);
              const itemCurrency = item.currency || currency;
              const isSelected = item.id === activeId;
              const isRequiredOnlyNoUnits =
                ev.analysisTab === 'required_units' && !ev.hasScenarioVolume;
              const isLoss = ev.netProfit < -0.004;
              const isPositive = ev.netProfit > 0.004;
              const fallbackDate = (
                item.periodDate ||
                item.updatedAt ||
                item.createdAt ||
                ''
              ).slice(0, 10);
              const displayTitle =
                item.title ||
                item.periodName ||
                `${c.untitledAnalysis} ${fallbackDate}`.trim();
              const displayDate = formatDisplayDate(
                item.periodDate,
                item.updatedAt || item.createdAt,
                language,
              );

              const profitColor = isRequiredOnlyNoUnits
                ? 'text-[var(--text-primary)]'
                : isLoss
                  ? 'text-[var(--semantic-loss)]'
                  : isPositive
                    ? 'text-[var(--semantic-profit)]'
                    : 'text-[var(--semantic-breakeven)]';

              return (
                <article
                  key={entry.key}
                  className={`flex flex-col justify-between rounded-[var(--bp-card-radius-sm)] border bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors ${
                    isSelected
                      ? 'border-[#0B0B0B] dark:border-[#B6E21E]'
                      : 'border-[var(--border-hairline)]'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {renderBadge('single')}
                      <span className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--text-secondary)]">
                        {ev.analysisTab === 'sales_evaluation'
                          ? t.filterSalesEvaluation
                          : t.filterRequiredUnits}
                      </span>
                    </div>

                    {isRenaming ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          maxLength={140}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCommitRename(entry);
                            if (e.key === 'Escape') handleCancelRename();
                          }}
                          placeholder={t.renamePlaceholder}
                          className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-[var(--accent-lime)] bg-[var(--bg-input)] px-2.5 text-[14px] font-semibold text-[var(--text-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCommitRename(entry)}
                          aria-label={t.rename}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B6E21E] text-[#0B0B0B]"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelRename}
                          aria-label={c.close}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-secondary)]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => onEditItem(item)}
                          className="min-w-0 flex-1 text-start"
                        >
                          <p className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                            {displayTitle}
                          </p>
                          <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                            {displayDate} ·{' '}
                            {periodLabel(item.periodType, item.periodCustomLabel)} ·{' '}
                            {itemCurrency}
                          </p>
                          <p className="mt-1.5 text-[12px] text-[var(--text-secondary)]">
                            {t.bepLabel}:{' '}
                            <span className="font-num font-semibold text-[var(--text-primary)]">
                              {ev.breakEvenUnits !== null ? (
                                <UnitValue
                                  value={formatNumber(ev.breakEvenUnits, 2)}
                                  unit={c.unitsShort}
                                  language={language}
                                  unitClassName="text-[0.82em] font-medium text-[var(--text-muted)]"
                                />
                              ) : (
                                '—'
                              )}
                            </span>
                          </p>
                        </button>

                        <div className="shrink-0 text-end">
                          <p className="text-[10.5px] font-medium text-[var(--text-muted)]">
                            {isRequiredOnlyNoUnits
                              ? t.bepLabel
                              : isLoss
                                ? t.lossLabel
                                : t.profitLabel}
                          </p>
                          <p
                            dir="ltr"
                            className={`font-num text-[15px] font-bold ${profitColor}`}
                          >
                            {isRequiredOnlyNoUnits
                              ? ev.breakEvenRevenue !== null
                                ? formatCurrency(ev.breakEvenRevenue, itemCurrency)
                                : '—'
                              : formatCurrency(ev.netProfit, itemCurrency, {
                                  accountingNegative: true,
                                })}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-hairline)] pt-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenResults(item)}
                        className="liquid-glass-btn min-h-[36px] rounded-[16px] px-3 text-[12px] font-semibold text-white"
                      >
                        {t.openResults}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenTable(item)}
                        className="flex min-h-[36px] items-center gap-1 rounded-xl bg-[var(--bg-input)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:opacity-85"
                      >
                        <Table2 className="h-3.5 w-3.5" />
                        <span>{t.openTable}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditItem(item)}
                        aria-label={t.edit}
                        title={t.edit}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {onRenameSingleItem && (
                        <button
                          type="button"
                          onClick={() =>
                            handleStartRename(entry.key, displayTitle)
                          }
                          aria-label={t.rename}
                          title={t.rename}
                          className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDuplicateItem(item)}
                        aria-label={t.duplicate}
                        title={t.duplicate}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleShare(item)}
                        aria-label={t.share}
                        title={t.share}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                      >
                        {copiedId === item.id ? (
                          <Check className="h-3.5 w-3.5 text-[var(--semantic-profit)]" />
                        ) : (
                          <Share2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        aria-label={t.delete}
                        title={t.delete}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-[var(--semantic-loss)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            }

            if (entry.kind === 'basket') {
              const item = entry.item;
              const liveEval =
                item.results ??
                (() => {
                  const ev = evaluateMultiProductBasket(
                    item.fixedCosts,
                    item.products,
                  );
                  return ev.status === 'valid' ? ev.results : null;
                })();
              const displayTitle = item.name || c.untitled;
              const displayDate = formatDisplayDate(
                item.date,
                item.updatedAt || item.createdAt,
                language,
              );

              return (
                <article
                  key={entry.key}
                  className="flex flex-col justify-between rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      {renderBadge('basket')}
                      <span className="font-num text-[11.5px] font-medium text-[var(--text-muted)]">
                        {item.currency}
                      </span>
                    </div>

                    {isRenaming ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          maxLength={140}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCommitRename(entry);
                            if (e.key === 'Escape') handleCancelRename();
                          }}
                          placeholder={t.renamePlaceholder}
                          className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-[var(--accent-lime)] bg-[var(--bg-input)] px-2.5 text-[14px] font-semibold text-[var(--text-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCommitRename(entry)}
                          aria-label={t.rename}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B6E21E] text-[#0B0B0B]"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelRename}
                          aria-label={c.close}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-secondary)]"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenMultiProductItem?.(item)}
                        className="block w-full text-start"
                      >
                        <p className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                          {displayTitle}
                        </p>
                        {displayDate && (
                          <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                            {displayDate}
                          </p>
                        )}

                        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
                          <div>
                            <span className="text-[var(--text-muted)]">
                              {t.productsCountLabel}:{' '}
                            </span>
                            <span
                              dir="ltr"
                              className="font-num font-bold text-[var(--text-primary)]"
                            >
                              {item.products.length}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">
                              {t.wacmLabel}:{' '}
                            </span>
                            <span
                              dir="ltr"
                              className="font-num font-bold text-[var(--text-primary)]"
                            >
                              {liveEval
                                ? formatMultiProductCurrency(
                                    liveEval.wacm,
                                    item.currency,
                                  )
                                : '—'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">
                              {t.totalBepUnitsLabel}:{' '}
                            </span>
                            <span
                              dir="ltr"
                              className="font-num font-bold text-[var(--text-primary)]"
                            >
                              {liveEval ? (
                                <span className="inline-flex flex-wrap items-baseline gap-1">
                                  <span>
                                    {formatMultiProductDecimal(
                                      liveEval.bepTotalUnits,
                                      2,
                                    )}
                                  </span>
                                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                                    (
                                    <UnitValue
                                      value={formatWholeUnitsCount(
                                        liveEval.bepTotalUnitsCeil,
                                      )}
                                      unit={c.unitsShort}
                                      language={language}
                                      unitClassName="text-[0.85em] font-medium text-[var(--text-muted)]"
                                    />
                                    )
                                  </span>
                                </span>
                              ) : (
                                '—'
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">
                              {t.totalBepSalesLabel}:{' '}
                            </span>
                            <span
                              dir="ltr"
                              className="font-num font-bold text-[var(--semantic-profit)]"
                            >
                              {liveEval
                                ? formatMultiProductCurrency(
                                    liveEval.totalBreakEvenSales,
                                    item.currency,
                                  )
                                : '—'}
                            </span>
                          </div>
                        </div>
                      </button>
                    )}
                  </div>

                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-hairline)] pt-3">
                    <button
                      type="button"
                      onClick={() => onOpenMultiProductItem?.(item)}
                      className="liquid-glass-btn flex min-h-[36px] items-center gap-1.5 rounded-[16px] px-3 text-[12px] font-semibold text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{t.openBasket}</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleStartRename(entry.key, displayTitle)
                        }
                        aria-label={t.rename}
                        title={t.rename}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateMultiProductItem?.(item)}
                        aria-label={t.duplicate}
                        title={t.duplicate}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMultiProductItem?.(item.id)}
                        aria-label={t.delete}
                        title={t.delete}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-[var(--semantic-loss)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            }

            // Scenarios & Comparisons card
            const item = entry.item;
            const planAName = item.planA.name.trim() || scenariosCopy.planALabel;
            const planBName = item.planB.name.trim() || scenariosCopy.planBLabel;
            const cmp = compareScenarioPlans(
              item.planA,
              item.planB,
              item.currency,
              language,
            );
            const profitA = cmp.evalA.netProfit;
            const profitB = cmp.evalB.netProfit;
            const hasBothProfits = profitA !== null && profitB !== null;
            const profitDiff = hasBothProfits ? profitB - profitA : null;
            const diffColor =
              profitDiff === null
                ? 'text-[var(--text-muted)]'
                : profitDiff > 0.004
                  ? 'text-[var(--semantic-profit)]'
                  : profitDiff < -0.004
                    ? 'text-[var(--semantic-loss)]'
                    : 'text-[var(--text-primary)]';

            const betterPlanName =
              cmp.winner === 'A'
                ? planAName
                : cmp.winner === 'B'
                  ? planBName
                  : cmp.winner === 'tie'
                    ? t.tieLabel
                    : '—';

            const displayTitle =
              item.title.trim() || `${planAName} vs ${planBName}`;
            const displayDate = formatDisplayDate(
              undefined,
              item.updatedAt || item.createdAt,
              language,
            );

            return (
              <article
                key={entry.key}
                className="flex flex-col justify-between rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    {renderBadge('scenarios')}
                    <span className="font-num text-[11.5px] font-medium text-[var(--text-muted)]">
                      {item.currency}
                    </span>
                  </div>

                  {isRenaming ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        maxLength={140}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCommitRename(entry);
                          if (e.key === 'Escape') handleCancelRename();
                        }}
                        placeholder={t.renamePlaceholder}
                        className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-[var(--accent-lime)] bg-[var(--bg-input)] px-2.5 text-[14px] font-semibold text-[var(--text-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleCommitRename(entry)}
                        aria-label={t.rename}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B6E21E] text-[#0B0B0B]"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelRename}
                        aria-label={c.close}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-secondary)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenScenarioSet?.(item)}
                      className="block w-full text-start"
                    >
                      <p className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                        {displayTitle}
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                        {planAName} vs {planBName}
                        {displayDate ? ` · ${displayDate}` : ''}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <div>
                          <span className="text-[var(--text-muted)]">
                            {t.netProfitDiffLabel}:{' '}
                          </span>
                          <span
                            dir="ltr"
                            className={`font-num font-bold ${diffColor}`}
                          >
                            {profitDiff !== null
                              ? formatExactCurrency(profitDiff, item.currency, {
                                  accountingNegative: true,
                                  signed: true,
                                })
                              : '—'}
                          </span>
                        </div>

                        <div className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                          <Award className="h-3.5 w-3.5 text-[#B6E21E]" />
                          <span className="text-[var(--text-muted)]">
                            {t.betterPlanLabel}:
                          </span>
                          <span>{betterPlanName}</span>
                        </div>
                      </div>
                    </button>
                  )}
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-hairline)] pt-3">
                  <button
                    type="button"
                    onClick={() => onOpenScenarioSet?.(item)}
                    className="liquid-glass-btn flex min-h-[36px] items-center gap-1.5 rounded-[16px] px-3 text-[12px] font-semibold text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>{t.openScenario}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleStartRename(entry.key, displayTitle)}
                      aria-label={t.rename}
                      title={t.rename}
                      className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateScenarioSet?.(item)}
                      aria-label={t.duplicate}
                      title={t.duplicate}
                      className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteScenarioSet?.(item.id)}
                      aria-label={t.delete}
                      title={t.delete}
                      className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-[var(--semantic-loss)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {hasMoreEntries && (
          <div ref={loadMoreRef} className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() =>
                setVisibleCount((prev) =>
                  Math.min(filtered.length, prev + HISTORY_PAGE_SIZE),
                )
              }
              className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-lime)]"
            >
              {t.loadMoreBtn} ({visibleEntries.length}/{filtered.length})
            </button>
          </div>
        )}
        </>
      )}
    </div>
  );
}
