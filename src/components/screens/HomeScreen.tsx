import {
  ArrowUpRight,
  BarChart3,
  Bell,
  ChevronRight,
  Coins,
  FileSpreadsheet,
  GitCompareArrows,
  History,
  Plus,
  Scale,
  Sparkles,
  Table2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useState } from 'react';
import {
  ActiveScreen,
  EvaluatedAnalysis,
  SavedAnalysis,
} from '../../engines/analysisTypes';
import { evaluateAnalysis } from '../../engines/evaluateAnalysis';
import { COPY, getBreakEvenLabels } from '../../i18n/translations';
import {
  CurrencyCode,
  Language,
  formatCurrency,
  formatNumber,
} from '../../utils/formatters';
import { BreakPointLogo } from '../BreakPointLogo';
import { PWAInstallButton } from '../PWAInstallControls';
import { UnitValue } from '../UnitValue';

interface HomeScreenProps {
  language: Language;
  currency: CurrencyCode;
  userName: string;
  isFirstLogin: boolean;
  authEmail: string | null;
  activeAnalysis: SavedAnalysis;
  evaluatedActive: EvaluatedAnalysis;
  history: SavedAnalysis[];
  totalSavedCount?: number;
  onNavigate: (screen: ActiveScreen) => void;
  onOpenExistingChart: (item: SavedAnalysis) => void;
  onOpenAi: () => void;
}

export function HomeScreen({
  language,
  currency,
  userName,
  isFirstLogin,
  authEmail,
  activeAnalysis,
  evaluatedActive,
  history,
  totalSavedCount,
  onNavigate,
  onOpenExistingChart,
  onOpenAi,
}: HomeScreenProps) {
  const effectiveSavedCount = totalSavedCount ?? history.length;
  const t = COPY[language].home;
  const c = COPY[language].common;
  const p = COPY[language].pillars;
  const [bellOpen, setBellOpen] = useState(false);
  const displayName = userName.trim() || c.defaultName;
  const activeCurrency = activeAnalysis.currency || currency;

  const isRequiredUnitsOnly =
    evaluatedActive.analysisTab === 'required_units' &&
    !evaluatedActive.hasScenarioVolume;
  const isLoss = evaluatedActive.netProfit < -0.004;
  const isPositiveProfit = evaluatedActive.netProfit > 0.004;
  const isBreakEven =
    Math.abs(evaluatedActive.netProfit) <= 0.004 &&
    evaluatedActive.hasScenarioVolume;

  const statusText = !evaluatedActive.isViable
    ? COPY[language].results.nonViableTitle
    : isRequiredUnitsOnly
      ? COPY[language].analyses.filterRequiredUnits
      : isLoss
        ? c.statusLoss
        : isBreakEven
          ? c.statusBreakEven
          : c.statusProfit;

  const profitOrLossLabel = isLoss
    ? language === 'ar'
      ? 'الخسارة'
      : language === 'de'
        ? 'Verlust'
        : 'Loss'
    : language === 'ar'
      ? 'الربح'
      : language === 'de'
        ? 'Gewinn'
        : 'Profit';
  const be = getBreakEvenLabels(language);

  return (
    <div className="w-full max-w-full space-y-[var(--bp-section-gap)]">
      {/* Mobile Top Bar */}
      <div className="relative flex items-center justify-between gap-2 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <BreakPointLogo
            size={36}
            className="h-9 w-9 shrink-0 min-[431px]:h-[34px] min-[431px]:w-[34px]"
          />
          <div className="min-w-0">
            <span className="block truncate text-[clamp(0.9375rem,4.2vw,1rem)] leading-tight font-bold tracking-tight text-[var(--text-primary)] max-[431px]:text-[clamp(0.9375rem,4.4vw,1rem)]">
              {COPY[language].brand}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <PWAInstallButton language={language} variant="mobile" />
          <button
            type="button"
            onClick={onOpenAi}
            aria-label={t.aiTitle}
            className="flex min-h-[40px] items-center justify-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-input)] active:scale-[0.97] max-[431px]:h-9 max-[431px]:min-h-[36px] max-[431px]:w-9 max-[431px]:min-w-[36px] max-[431px]:p-0 sm:min-h-[44px] sm:gap-1.5 sm:px-3 sm:text-[12px]"
          >
            <Sparkles className="h-4 w-4 text-[#84A80C] dark:text-[#B6E21E] min-[431px]:h-3.5 min-[431px]:w-3.5" />
            <span className="max-[431px]:sr-only">{COPY[language].nav.ai}</span>
          </button>

          <button
            type="button"
            onClick={() => setBellOpen((prev) => !prev)}
            aria-label={t.notificationsTitle}
            aria-expanded={bellOpen}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-input)] active:scale-[0.96] max-[431px]:h-9 max-[431px]:min-h-[36px] max-[431px]:w-9 max-[431px]:min-w-[36px] sm:min-h-[44px] sm:min-w-[44px]"
          >
            <Bell className="h-[18px] w-[18px]" strokeWidth={1.85} />
          </button>
        </div>

        {bellOpen && (
          <div className="liquid-glass absolute end-0 top-11 z-30 w-[min(18rem,calc(100vw-2rem))] rounded-[var(--bp-card-radius-sm)] p-[var(--bp-card-pad)] sm:top-13">
            <p className="text-[13px] font-semibold text-white">
              {t.notificationsTitle}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-white/85">
              {authEmail ? t.notificationsSynced : t.notificationsLocal}
            </p>
          </div>
        )}
      </div>

      {/* Greeting Header */}
      <header className="flex flex-wrap items-end justify-between gap-2 max-[431px]:gap-1.5 sm:gap-4">
        <div className="min-w-0 max-w-full space-y-0.5 sm:space-y-1">
          <h1 className="text-[clamp(1.375rem,5.5vw,2rem)] leading-tight font-bold tracking-tight text-[var(--text-primary)] max-[431px]:text-[clamp(1.375rem,5.8vw,1.5rem)]">
            {isFirstLogin ? t.welcomeFirst : t.welcomeBack} {displayName}
          </h1>
          <p className="text-[clamp(0.75rem,2.8vw,0.875rem)] text-[var(--text-secondary)] max-[431px]:text-[clamp(0.75rem,3.2vw,0.8125rem)]">
            {t.subtitle}
          </p>
        </div>

        <p className="max-w-full break-words text-[clamp(0.6875rem,2.4vw,0.75rem)] font-medium text-[var(--text-muted)] max-[431px]:w-full max-[431px]:text-[clamp(0.6875rem,3vw,0.75rem)] max-[431px]:leading-snug">
          {authEmail ? `${c.syncedAccount} · ${authEmail}` : c.localGuest}
          {' · '}
          <span className="font-num">
            {effectiveSavedCount} {t.savedCountLabel}
          </span>
        </p>
      </header>

      {/* Hero + Summary Stat Cards (Responsive Bento Grid on Laptops+) */}
      <div className="grid grid-cols-1 gap-[var(--bp-section-gap)] lg:grid-cols-12 lg:items-stretch">
        {/* Primary Focal Card: Active Analysis Live Snapshot OR Clean Onboarding CTA */}
        <section className="home-glass-card flex flex-col justify-between rounded-[var(--bp-card-radius)] p-[var(--bp-hero-pad)] text-white max-[431px]:rounded-[20px] max-[431px]:p-[14px] lg:col-span-7">
          {evaluatedActive.hasChartInputs ? (() => {
            const periodLabel =
              activeAnalysis.periodCustomLabel ||
              activeAnalysis.periodName ||
              activeAnalysis.periodDate;
            const totalRevenueLabel =
              language === 'ar'
                ? 'إجمالي الإيراد'
                : language === 'de'
                  ? 'Gesamtumsatz'
                  : 'Total Revenue';
            const breakEvenTileLabel =
              language === 'ar'
                ? 'نقطة التعادل'
                : language === 'de'
                  ? 'Break-Even-Punkt'
                  : 'Break-Even Point';
            const analysisBtnLabel =
              language === 'ar'
                ? 'التحليل'
                : language === 'de'
                  ? 'Analyse'
                  : 'Analysis';
            const showChartBtnLabel =
              language === 'ar'
                ? 'عرض الرسم البياني'
                : language === 'de'
                  ? 'Diagramm zeigen'
                  : 'Show chart';
            const tableBtnLabel =
              language === 'ar'
                ? 'الجدول'
                : language === 'de'
                  ? 'Tabelle'
                  : 'Table';

            const statusBadgeClass = !evaluatedActive.isViable || isLoss
              ? 'border-[#FF6B63]/35 bg-[#FF6B63]/15 text-[#FF6B63]'
              : isBreakEven
                ? 'border-white/20 bg-white/[0.06] text-white'
                : 'border-[#B6E21E]/35 bg-[#B6E21E]/12 text-[#B6E21E]';

            const rawCardTitle = (activeAnalysis.title || c.untitledAnalysis).trim();
            const cardTitle = rawCardTitle || c.untitledAnalysis;
            const tileTextDir = language === 'ar' ? 'rtl' : 'ltr';

            const leftTileLabel = isRequiredUnitsOnly
              ? evaluatedActive.targetProfitUnits !== null
                ? be.targetVolumeResult
                : be.contributionMarginLabel
              : profitOrLossLabel;
            const leftTileIsLoss = !isRequiredUnitsOnly && isLoss;
            const leftTileIsProfit = !isRequiredUnitsOnly && isPositiveProfit;
            const leftTileIsTargetUnits =
              isRequiredUnitsOnly && evaluatedActive.targetProfitUnits !== null;
            const leftTileValue = isRequiredUnitsOnly
              ? evaluatedActive.targetProfitUnits !== null
                ? formatNumber(evaluatedActive.targetProfitUnits, 2)
                : formatCurrency(evaluatedActive.contributionMargin, activeCurrency)
              : formatCurrency(evaluatedActive.netProfit, activeCurrency, {
                  accountingNegative: true,
                });

            const rightTileLabel = isRequiredUnitsOnly
              ? be.breakEvenSales
              : totalRevenueLabel;
            const rightTileValue = isRequiredUnitsOnly
              ? evaluatedActive.breakEvenRevenue !== null
                ? formatCurrency(evaluatedActive.breakEvenRevenue, activeCurrency)
                : '—'
              : formatCurrency(evaluatedActive.totalRevenue, activeCurrency);

            return (
              <div className="relative z-10 flex h-full flex-col justify-between gap-3 sm:gap-4">
                {/* 1. Header: Title + Period · Currency + Status Chip */}
                <div className="flex items-start justify-between gap-2 sm:gap-2.5">
                  <div className="min-w-0">
                    <h2 className="truncate text-[clamp(1rem,3.8vw,1.25rem)] leading-snug font-bold tracking-tight text-white max-[431px]:text-[clamp(0.9375rem,4vw,1rem)]">
                      {cardTitle}
                    </h2>
                    <p className="mt-0.5 truncate text-start text-[11.5px] font-medium text-white/70 max-[431px]:text-[clamp(0.6875rem,3vw,0.75rem)] sm:text-[12px]">
                      <span dir="ltr" className="font-num">
                        {[periodLabel, activeCurrency].filter(Boolean).join(' · ')}
                      </span>
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold max-[431px]:px-2 max-[431px]:py-0.5 max-[431px]:text-[10.5px] sm:text-[12px] ${statusBadgeClass}`}
                  >
                    {!evaluatedActive.isViable || isLoss ? (
                      <TrendingDown className="h-3.5 w-3.5 shrink-0 max-[431px]:h-3 max-[431px]:w-3" />
                    ) : (
                      <TrendingUp className="h-3.5 w-3.5 shrink-0 max-[431px]:h-3 max-[431px]:w-3" />
                    )}
                    <span>{statusText}</span>
                  </span>
                </div>

                {/* 2. Three Piano-Black Metric Tiles (Fixed LTR visual order) */}
                <div dir="ltr" className="grid grid-cols-3 gap-2 sm:gap-2.5">
                  {/* LEFT: Profit / Loss (or Target Units / Contribution Margin when Required Units has no units) */}
                  <div
                    dir={tileTextDir}
                    className="home-glass-tile flex min-w-0 flex-col justify-between p-[10px] max-[431px]:rounded-[14px] sm:p-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-1.5 max-[431px]:gap-1 sm:gap-2">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border max-[431px]:h-[18px] max-[431px]:w-[18px] sm:h-7 sm:w-7 sm:rounded-lg ${
                          leftTileIsLoss
                            ? 'border-[#FF6B63]/25 bg-[#1B1214] text-[#FF6B63]'
                            : 'border-white/10 bg-[#17171C] text-[#B6E21E]'
                        }`}
                      >
                        {leftTileIsLoss ? (
                          <TrendingDown className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                        ) : (
                          <TrendingUp className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                        )}
                      </span>
                      <p
                        className={`min-w-0 flex-1 truncate text-start text-[clamp(0.625rem,2.7vw,0.6875rem)] leading-tight font-medium sm:text-[12px] ${
                          leftTileIsLoss ? 'text-[#FF6B63]' : 'text-white/70'
                        }`}
                      >
                        {leftTileLabel}
                      </p>
                    </div>
                    <p
                      className={`mt-2 w-full truncate text-start text-[clamp(0.9375rem,4.1vw,1.0625rem)] leading-tight font-bold tracking-tight sm:mt-2.5 sm:text-[clamp(1.125rem,1.9vw,1.375rem)] ${
                        leftTileIsLoss
                          ? 'text-[#FF6B63]'
                          : leftTileIsProfit
                            ? 'text-[#22C55E]'
                            : 'text-white'
                      }`}
                    >
                      {leftTileIsTargetUnits ? (
                        <UnitValue
                          value={leftTileValue}
                          unit={c.units}
                          language={language}
                          unitClassName="text-[0.62em] font-medium text-white/70"
                        />
                      ) : (
                        <span dir="ltr" className="font-num">
                          {leftTileValue}
                        </span>
                      )}
                    </p>
                  </div>

                  {/* MIDDLE: Break-Even Point */}
                  <div
                    dir={tileTextDir}
                    className="home-glass-tile flex min-w-0 flex-col justify-between p-[10px] max-[431px]:rounded-[14px] sm:p-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-1.5 max-[431px]:gap-1 sm:gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#17171C] text-[#B6E21E] max-[431px]:h-[18px] max-[431px]:w-[18px] sm:h-7 sm:w-7 sm:rounded-lg">
                        <Scale className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      </span>
                      <p className="min-w-0 flex-1 truncate text-start text-[clamp(0.625rem,2.7vw,0.6875rem)] leading-tight font-medium text-white/70 sm:text-[12px]">
                        {breakEvenTileLabel}
                      </p>
                    </div>
                    <p className="mt-2 w-full truncate text-start text-[clamp(0.9375rem,4.1vw,1.0625rem)] leading-tight font-bold tracking-tight text-white sm:mt-2.5 sm:text-[clamp(1.125rem,1.9vw,1.375rem)]">
                      {evaluatedActive.breakEvenUnits !== null ? (
                        <UnitValue
                          value={formatNumber(evaluatedActive.breakEvenUnits, 2)}
                          unit={c.units}
                          language={language}
                          unitClassName="text-[0.62em] font-medium text-white/70"
                        />
                      ) : (
                        '—'
                      )}
                    </p>
                  </div>

                  {/* RIGHT: Total Revenue (or Break-Even Sales when Required Units has no units) */}
                  <div
                    dir={tileTextDir}
                    className="home-glass-tile flex min-w-0 flex-col justify-between p-[10px] max-[431px]:rounded-[14px] sm:p-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-1.5 max-[431px]:gap-1 sm:gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#17171C] text-[#B6E21E] max-[431px]:h-[18px] max-[431px]:w-[18px] sm:h-7 sm:w-7 sm:rounded-lg">
                        <Coins className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                      </span>
                      <p className="min-w-0 flex-1 truncate text-start text-[clamp(0.625rem,2.7vw,0.6875rem)] leading-tight font-medium text-white/70 sm:text-[12px]">
                        {rightTileLabel}
                      </p>
                    </div>
                    <p className="mt-2 w-full truncate text-start text-[clamp(0.9375rem,4.1vw,1.0625rem)] leading-tight font-bold tracking-tight text-white sm:mt-2.5 sm:text-[clamp(1.125rem,1.9vw,1.375rem)]">
                      <span dir="ltr" className="font-num">
                        {rightTileValue}
                      </span>
                    </p>
                  </div>
                </div>

                {/* 3. Action Buttons Row */}
                <div className="grid grid-cols-3 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('new_analysis')}
                    className="home-dark-btn flex h-10 min-h-[40px] min-w-0 items-center justify-center rounded-[clamp(0.75rem,2vw,1rem)] px-2 text-[11.5px] font-semibold max-[431px]:h-[38px] max-[431px]:min-h-[38px] max-[431px]:rounded-[12px] max-[431px]:text-[clamp(0.75rem,3.1vw,0.8125rem)] sm:h-[42px] sm:px-3 sm:text-[12.5px]"
                  >
                    <span className="truncate">{analysisBtnLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('results')}
                    className="home-lime-btn flex h-10 min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-[clamp(0.75rem,2vw,1rem)] px-2 text-[11.5px] font-semibold max-[431px]:h-[38px] max-[431px]:min-h-[38px] max-[431px]:rounded-[12px] max-[431px]:text-[clamp(0.75rem,3.1vw,0.8125rem)] sm:h-[42px] sm:gap-1.5 sm:px-3 sm:text-[12.5px]"
                  >
                    <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{showChartBtnLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('table')}
                    className="home-dark-btn flex h-10 min-h-[40px] min-w-0 items-center justify-center gap-1 rounded-[clamp(0.75rem,2vw,1rem)] px-2 text-[11.5px] font-semibold max-[431px]:h-[38px] max-[431px]:min-h-[38px] max-[431px]:rounded-[12px] max-[431px]:text-[clamp(0.75rem,3.1vw,0.8125rem)] sm:h-[42px] sm:gap-1.5 sm:px-3 sm:text-[12.5px]"
                  >
                    <Table2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{tableBtnLabel}</span>
                  </button>
                </div>
              </div>
            );
          })() : (
            <div className="relative z-10 flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-5">
              <div className="min-w-0 space-y-1 sm:space-y-1.5">
                <p className="text-[clamp(0.6875rem,2.4vw,0.75rem)] font-medium text-white/80">
                  {COPY[language].brand}
                </p>
                <h2 className="text-[length:var(--bp-hero-title)] font-bold tracking-tight text-white max-[431px]:text-[16px]">
                  {t.activeCardEmptyTitle}
                </h2>
                <p className="max-w-md text-[clamp(0.75rem,2.7vw,0.8125rem)] leading-relaxed text-white/85 max-[431px]:text-[12px]">
                  {t.activeCardEmptyDesc}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('new_analysis')}
                className="lime-sheen-btn flex min-h-[var(--bp-hero-btn-h)] shrink-0 items-center justify-center gap-2 rounded-[clamp(0.875rem,2.4vw,1.25rem)] bg-[#B6E21E] px-4 text-[13px] font-semibold whitespace-nowrap text-[#0B0B0B] max-[431px]:h-[38px] max-[431px]:min-h-[38px] max-[431px]:rounded-[12px] sm:min-h-[46px] sm:px-5 sm:text-[13.5px]"
              >
                <Plus className="h-4 w-4" strokeWidth={2.4} />
                <span>{t.newAnalysisTitle}</span>
              </button>
            </div>
          )}
        </section>

        {/* 4 Summary Stat Cards (2-col phone, 4-col tablet, 2x2 side bento on laptop+) */}
        <section className="grid grid-cols-2 gap-[var(--bp-stat-gap)] md:grid-cols-4 lg:col-span-5 lg:grid-cols-2 lg:gap-3">
          <div className="flex min-w-0 flex-col justify-between rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-stat-pad)]">
            <p className="truncate text-[clamp(0.6875rem,2.9vw,0.75rem)] font-medium text-[var(--text-muted)] min-[431px]:text-[0.72rem]">
              {t.statTotalAnalyses}
            </p>
            <p className="font-num mt-1 truncate text-[clamp(1.125rem,4.8vw,1.25rem)] leading-tight font-bold tracking-tight text-[var(--text-primary)] min-[431px]:text-[clamp(1.125rem,4.5vw,1.375rem)]">
              {formatNumber(effectiveSavedCount, 0)}
            </p>
          </div>

          <div className="flex min-w-0 flex-col justify-between rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-stat-pad)]">
            <p className="truncate text-[clamp(0.6875rem,2.9vw,0.75rem)] font-medium text-[var(--text-muted)] min-[431px]:text-[0.72rem]">
              {evaluatedActive.hasChartInputs ? profitOrLossLabel : t.statProfit}
            </p>
            <p
              dir="ltr"
              className={`font-num mt-1 truncate text-[clamp(1.125rem,4.8vw,1.25rem)] leading-tight font-bold tracking-tight min-[431px]:text-[clamp(1.0625rem,4.2vw,1.25rem)] ${
                !evaluatedActive.hasChartInputs
                  ? 'text-[var(--text-primary)]'
                  : isLoss
                    ? 'text-[var(--semantic-loss)]'
                    : isPositiveProfit
                      ? 'text-[var(--semantic-profit)]'
                      : 'text-[var(--semantic-breakeven)]'
              }`}
            >
              {evaluatedActive.hasChartInputs
                ? formatCurrency(evaluatedActive.netProfit, activeCurrency, {
                    accountingNegative: true,
                  })
                : '—'}
            </p>
          </div>

          <div className="flex min-w-0 flex-col justify-between rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-stat-pad)]">
            <p className="truncate text-[clamp(0.6875rem,2.9vw,0.75rem)] font-medium text-[var(--text-muted)] min-[431px]:text-[0.72rem]">
              {t.statBreakEven}
            </p>
            <p className="font-num mt-1 truncate text-[clamp(1.125rem,4.8vw,1.25rem)] leading-tight font-bold tracking-tight text-[var(--text-primary)] min-[431px]:text-[clamp(1.125rem,4.5vw,1.375rem)]">
              {evaluatedActive.breakEvenUnits !== null ? (
                <UnitValue
                  value={formatNumber(evaluatedActive.breakEvenUnits, 2)}
                  unit={c.units}
                  language={language}
                  unitClassName="text-[0.62em] font-medium text-[var(--text-muted)]"
                />
              ) : (
                '—'
              )}
            </p>
          </div>

          <div className="flex min-w-0 flex-col justify-between rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-stat-pad)]">
            <p className="truncate text-[clamp(0.6875rem,2.9vw,0.75rem)] font-medium text-[var(--text-muted)] min-[431px]:text-[0.72rem]">
              {t.statLastAnalysis}
            </p>
            <p className="mt-1 truncate text-[clamp(0.875rem,3.6vw,0.9375rem)] leading-snug font-semibold tracking-tight text-[var(--text-primary)]">
              {history[0]
                ? history[0].title || history[0].periodName || c.untitledAnalysis
                : '—'}
            </p>
          </div>
        </section>
      </div>

      {/* Three Core Pillars: Analysis / Management / Intelligence */}
      <div className="grid grid-cols-1 gap-[var(--bp-section-gap)] md:grid-cols-2 lg:grid-cols-3">
        {/* Pillar 1: Analysis */}
        <section className="space-y-2.5">
          <div>
            <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
              {p.analysisTitle}
            </h3>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              {p.analysisSub}
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => onNavigate('new_analysis')}
              className="flex min-h-[64px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start transition-colors hover:border-[var(--border-strong)] active:scale-[0.99] max-[431px]:min-h-[60px] max-[431px]:gap-3 max-[431px]:p-3"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B6E21E] text-[#0B0B0B]">
                <Plus className="h-5 w-5" strokeWidth={2.4} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
                  {t.newAnalysisTitle}
                </p>
                <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                  {t.newAnalysisDesc}
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] rtl:scale-x-[-1]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('results')}
              className="flex min-h-[64px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start transition-colors hover:border-[var(--border-strong)] active:scale-[0.99] max-[431px]:min-h-[60px] max-[431px]:gap-3 max-[431px]:p-3"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)]">
                <BarChart3 className="h-[18px] w-[18px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
                  {t.chartsTablesTitle}
                </p>
                <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                  {t.chartsTablesDesc}
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] rtl:scale-x-[-1]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('scenarios')}
              className="flex min-h-[64px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start transition-colors hover:border-[var(--border-strong)] active:scale-[0.99] max-[431px]:min-h-[60px] max-[431px]:gap-3 max-[431px]:p-3"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)]">
                <GitCompareArrows className="h-[18px] w-[18px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
                  {t.scenariosTitle}
                </p>
                <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                  {t.scenariosDesc}
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] rtl:scale-x-[-1]" />
            </button>
          </div>
        </section>

        {/* Pillar 2: Management */}
        <section className="space-y-2.5">
          <div>
            <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
              {p.managementTitle}
            </h3>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              {p.managementSub}
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => onNavigate('analyses')}
              className="flex min-h-[64px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start transition-colors hover:border-[var(--border-strong)] active:scale-[0.99] max-[431px]:min-h-[60px] max-[431px]:gap-3 max-[431px]:p-3"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)]">
                <History className="h-[18px] w-[18px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
                  {t.historyTitle}
                </p>
                <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                  {t.historyDesc} ({effectiveSavedCount})
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] rtl:scale-x-[-1]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="flex min-h-[64px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start transition-colors hover:border-[var(--border-strong)] active:scale-[0.99] max-[431px]:min-h-[60px] max-[431px]:gap-3 max-[431px]:p-3"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)]">
                <FileSpreadsheet className="h-[18px] w-[18px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
                  {t.reportsTitle}
                </p>
                <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                  {t.reportsDesc}
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] rtl:scale-x-[-1]" />
            </button>
          </div>
        </section>

        {/* Pillar 3: Intelligence */}
        <section className="space-y-2.5 md:col-span-2 lg:col-span-1">
          <div>
            <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
              {p.intelligenceTitle}
            </h3>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              {p.intelligenceSub}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenAi}
            className="flex min-h-[124px] w-full flex-col justify-between rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] text-start transition-colors hover:border-[#B6E21E] active:scale-[0.99] max-[431px]:min-h-[112px] max-[431px]:p-3 sm:min-h-[136px]"
          >
            <div className="flex w-full items-center justify-between">
              <span className="liquid-glass flex h-10 w-10 items-center justify-center rounded-xl text-[#B6E21E]">
                <Sparkles className="h-5 w-5" />
              </span>
              <ArrowUpRight className="h-4 w-4 text-[var(--text-muted)] rtl:scale-x-[-1]" />
            </div>

            <div className="mt-3 min-w-0">
              <p className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                {t.aiTitle}
              </p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-secondary)] sm:text-[12.5px]">
                {t.aiDesc}
              </p>
            </div>
          </button>
        </section>
      </div>

      {/* Recent Saved Analyses Table */}
      {history.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
              {t.recentTitle}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('analyses')}
              className="text-[12.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t.viewAll}
            </button>
          </div>

          <div className="overflow-hidden rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px] sm:text-[12.5px]">
                <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-input)]">
                  <tr className="h-10 text-[var(--text-secondary)]">
                    <th className="px-3 text-start font-medium sm:px-4">{t.recentColName}</th>
                    <th className="px-2.5 text-start font-medium sm:px-3">{t.recentColModel}</th>
                    <th className="px-2.5 text-start font-medium sm:px-3">{t.recentColPeriod}</th>
                    <th className="px-2.5 text-end font-medium whitespace-nowrap sm:px-3">
                      <span>{t.recentColBep}</span>
                      <span className="ms-1 text-[0.82em] font-normal text-[var(--text-muted)]">
                        ({c.unitsShort})
                      </span>
                    </th>
                    <th className="px-3 text-end font-medium sm:px-4">{t.recentColProfit}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {history.slice(0, 5).map((item) => {
                    const ev = evaluateAnalysis(item);
                    const cur = item.currency || currency;
                    const loss = ev.netProfit < -0.004;
                    const positive = ev.netProfit > 0.004;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => onOpenExistingChart(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenExistingChart(item);
                          }
                        }}
                        tabIndex={0}
                        role="button"
                        className="h-12 cursor-pointer transition-colors hover:bg-[var(--bg-input)]/70 focus:bg-[var(--bg-input)]/70 focus:outline-none"
                      >
                        <td className="max-w-[180px] truncate px-4 font-semibold text-[var(--text-primary)]">
                          {item.title || c.untitledAnalysis}
                        </td>
                        <td className="px-3 whitespace-nowrap text-[var(--text-secondary)]">
                          {ev.analysisTab === 'sales_evaluation'
                            ? COPY[language].analyses.filterSalesEvaluation
                            : COPY[language].analyses.filterRequiredUnits}
                        </td>
                        <td className="px-3 whitespace-nowrap text-[var(--text-secondary)]">
                          {item.periodCustomLabel || item.periodName || item.periodDate}
                        </td>
                        <td className="font-num px-3 text-end whitespace-nowrap font-semibold text-[var(--text-primary)]">
                          {ev.breakEvenUnits !== null ? (
                            <UnitValue
                              value={formatNumber(ev.breakEvenUnits, 2)}
                              unit={c.unitsShort}
                              language={language}
                              unitClassName="text-[0.78em] font-medium text-[var(--text-muted)]"
                            />
                          ) : (
                            '—'
                          )}
                        </td>
                        <td
                          dir="ltr"
                          className={`font-num px-4 text-end whitespace-nowrap font-bold ${
                            !ev.hasScenarioVolume && ev.analysisTab === 'required_units'
                              ? 'text-[var(--text-primary)]'
                              : loss
                                ? 'text-[var(--semantic-loss)]'
                                : positive
                                  ? 'text-[var(--semantic-profit)]'
                                  : 'text-[var(--semantic-breakeven)]'
                          }`}
                        >
                          {!ev.hasScenarioVolume && ev.analysisTab === 'required_units'
                            ? ev.breakEvenRevenue !== null
                              ? formatCurrency(ev.breakEvenRevenue, cur)
                              : '—'
                            : formatCurrency(ev.netProfit, cur, {
                                accountingNegative: true,
                              })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
