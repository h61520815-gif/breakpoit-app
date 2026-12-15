import {
  ArrowLeft,
  Check,
  Copy,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Search,
  Share2,
  TableProperties,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  SavedAnalysis,
  SavedMultiProductAnalysis,
  SavedScenarioSet,
} from '../../engines/analysisTypes';
import { evaluateAnalysis } from '../../engines/evaluateAnalysis';
import { evaluateMultiProductBasket } from '../../engines/multiProductBreakeven';
import { compareScenarioPlans } from '../../engines/scenarioComparison';
import { COPY } from '../../i18n/translations';
import {
  buildBasketJsonBackup,
  buildComparisonJsonBackup,
  buildScenarioSetJsonBackup,
  buildSingleJsonBackup,
  downloadJsonBackupFile,
} from '../../utils/backupJson';
import {
  exportAnalysisToExcel,
  exportBasketToExcel,
  exportComparisonToExcel,
  exportComparisonToPdf,
  exportReportPdf,
  exportScenarioSetToExcel,
} from '../../utils/excelAndPdf';
import {
  CurrencyCode,
  Language,
  downloadCsvFile,
  formatCurrency,
  formatNumber,
} from '../../utils/formatters';
import {
  ReportOrientation,
  ReportSourceRef,
  buildReportDocumentModel,
} from '../../utils/reportModel';
import { buildViewOnlyShareUrl } from '../../utils/shareLink';
import { ReportPrintPreviewModal } from '../ReportPrintPreviewModal';

interface ReportsScreenProps {
  language: Language;
  currency: CurrencyCode;
  userName?: string;
  analysis: SavedAnalysis;
  history: SavedAnalysis[];
  multiProductAnalyses?: SavedMultiProductAnalysis[];
  scenarioSets?: SavedScenarioSet[];
  onOpenImportModal: () => void;
  onShareViewOnly: (analysis: SavedAnalysis) => Promise<void> | void;
  onBack: () => void;
}

type SourceCategory = 'all' | 'single' | 'basket' | 'scenarios';
type HistoryPeriodFilter = 'all' | 'today' | 'week' | 'month';

type SelectableReportEntry =
  | {
      key: string;
      kind: 'single';
      title: string;
      dateText: string;
      sortTs: number;
      currency: CurrencyCode;
      item: SavedAnalysis;
    }
  | {
      key: string;
      kind: 'basket';
      title: string;
      dateText: string;
      sortTs: number;
      currency: CurrencyCode;
      item: SavedMultiProductAnalysis;
    }
  | {
      key: string;
      kind: 'scenarios';
      title: string;
      dateText: string;
      sortTs: number;
      currency: CurrencyCode;
      item: SavedScenarioSet;
    };

function parseTimestamp(updatedAt?: string, createdAt?: string): number {
  const raw = updatedAt || createdAt || '';
  const ts = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(ts) ? ts : 0;
}

function formatShortDate(
  explicit: string | undefined,
  fallbackIso: string,
  language: Language,
): string {
  const clean = explicit?.trim();
  if (clean) return clean;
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

export function ReportsScreen({
  language,
  currency,
  userName,
  analysis,
  history,
  multiProductAnalyses = [],
  scenarioSets = [],
  onOpenImportModal,
  onShareViewOnly,
  onBack,
}: ReportsScreenProps) {
  const t = COPY[language].reports;
  const c = COPY[language].common;
  const sc = COPY[language].scenarios;
  const mpCopy = COPY[language].multiProduct;

  const [categoryFilter, setCategoryFilter] = useState<SourceCategory>('all');
  const [sourceSearch, setSourceSearch] = useState('');
  const [historyFilter, setHistoryFilter] =
    useState<HistoryPeriodFilter>('all');

  const initialKey = useMemo(() => {
    const activeInHistory = history.find((h) => h.id === analysis.id);
    if (activeInHistory && evaluateAnalysis(activeInHistory).hasCoreInputs) {
      return `single:${activeInHistory.id}`;
    }
    if (history.length > 0 && evaluateAnalysis(history[0]).hasCoreInputs) {
      return `single:${history[0].id}`;
    }
    if (evaluateAnalysis(analysis).hasCoreInputs) {
      return `single:${analysis.id}`;
    }
    if (multiProductAnalyses.length > 0) {
      return `basket:${multiProductAnalyses[0].id}`;
    }
    if (scenarioSets.length > 0) {
      return `scenarios:${scenarioSets[0].id}`;
    }
    return null;
  }, [analysis, history, multiProductAnalyses, scenarioSets]);

  const [selectedKey, setSelectedKey] = useState<string | null>(initialKey);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [orientation, setOrientation] = useState<ReportOrientation>('portrait');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);

  const allEntries = useMemo<SelectableReportEntry[]>(() => {
    const list: SelectableReportEntry[] = [];
    const seenIds = new Set<string>();

    for (const item of history) {
      seenIds.add(item.id);
      const iso = item.updatedAt || item.createdAt || '';
      list.push({
        key: `single:${item.id}`,
        kind: 'single',
        title: item.title.trim() || item.periodName.trim() || c.untitledAnalysis,
        dateText: formatShortDate(item.periodDate, iso, language),
        sortTs: parseTimestamp(item.updatedAt, item.createdAt),
        currency: item.currency || currency,
        item,
      });
    }

    // Include active unsaved draft if it already has core inputs
    if (!seenIds.has(analysis.id) && evaluateAnalysis(analysis).hasCoreInputs) {
      const iso = analysis.updatedAt || analysis.createdAt || '';
      list.push({
        key: `single:${analysis.id}`,
        kind: 'single',
        title:
          analysis.title.trim() ||
          analysis.periodName.trim() ||
          c.untitledAnalysis,
        dateText: formatShortDate(analysis.periodDate, iso, language),
        sortTs: parseTimestamp(analysis.updatedAt, analysis.createdAt),
        currency: analysis.currency || currency,
        item: analysis,
      });
    }

    for (const item of multiProductAnalyses) {
      const iso = item.updatedAt || item.createdAt || '';
      list.push({
        key: `basket:${item.id}`,
        kind: 'basket',
        title: item.name.trim() || mpCopy.defaultBasketName,
        dateText: formatShortDate(item.date, iso, language),
        sortTs: parseTimestamp(item.updatedAt, item.createdAt),
        currency: item.currency || currency,
        item,
      });
    }

    for (const item of scenarioSets) {
      const iso = item.updatedAt || item.createdAt || '';
      const nameA = item.planA.name.trim() || sc.planALabel;
      const nameB = item.planB.name.trim() || sc.planBLabel;
      list.push({
        key: `scenarios:${item.id}`,
        kind: 'scenarios',
        title: item.title.trim() || `${nameA} vs ${nameB}`,
        dateText: formatShortDate(undefined, iso, language),
        sortTs: parseTimestamp(item.updatedAt, item.createdAt),
        currency: item.currency || currency,
        item,
      });
    }

    return list.sort((a, b) => b.sortTs - a.sortTs);
  }, [
    history,
    analysis,
    multiProductAnalyses,
    scenarioSets,
    currency,
    language,
    c.untitledAnalysis,
    mpCopy.defaultBasketName,
    sc.planALabel,
    sc.planBLabel,
  ]);

  const filteredHistoryForComparison = useMemo(() => {
    if (historyFilter === 'all') return history;
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();

    return history.filter((item) => {
      const raw = item.updatedAt || item.createdAt || '';
      const ts = raw ? Date.parse(raw) : NaN;
      if (Number.isNaN(ts)) return false;
      const diffMs = now.getTime() - ts;
      if (historyFilter === 'today') {
        return ts >= startOfToday || diffMs <= 86_400_000;
      }
      if (historyFilter === 'week') return diffMs <= 7 * 86_400_000;
      return diffMs <= 30 * 86_400_000;
    });
  }, [history, historyFilter]);

  const historyFilterLabel =
    historyFilter === 'today'
      ? t.sourceHistoryFilterToday
      : historyFilter === 'week'
        ? t.sourceHistoryFilterWeek
        : historyFilter === 'month'
          ? t.sourceHistoryFilterMonth
          : t.sourceHistoryFilterAll;

  // Keep selectedKey valid if item deleted externally
  useEffect(() => {
    if (!selectedKey) return;
    if (selectedKey === 'comparison:filtered') {
      if (filteredHistoryForComparison.length === 0) setSelectedKey(null);
      return;
    }
    if (!allEntries.some((e) => e.key === selectedKey)) {
      setSelectedKey(allEntries[0]?.key ?? null);
    }
  }, [selectedKey, allEntries, filteredHistoryForComparison.length]);

  const filteredEntries = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (categoryFilter !== 'all' && entry.kind !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.dateText.toLowerCase().includes(q)
      );
    });
  }, [allEntries, categoryFilter, sourceSearch]);

  const selectedEntry = useMemo(
    () => allEntries.find((e) => e.key === selectedKey) ?? null,
    [allEntries, selectedKey],
  );

  const selectedSourceRef = useMemo<ReportSourceRef | null>(() => {
    if (!selectedKey) return null;
    if (selectedKey === 'comparison:filtered') {
      if (filteredHistoryForComparison.length === 0) return null;
      return {
        kind: 'comparison',
        id: 'period-comparison',
        items: filteredHistoryForComparison,
        filterLabel: historyFilterLabel,
      };
    }
    if (!selectedEntry) return null;
    if (selectedEntry.kind === 'single') {
      return {
        kind: 'single',
        id: selectedEntry.item.id,
        item: selectedEntry.item,
      };
    }
    if (selectedEntry.kind === 'basket') {
      return {
        kind: 'basket',
        id: selectedEntry.item.id,
        item: selectedEntry.item,
      };
    }
    return {
      kind: 'scenarios',
      id: selectedEntry.item.id,
      item: selectedEntry.item,
    };
  }, [
    selectedKey,
    selectedEntry,
    filteredHistoryForComparison,
    historyFilterLabel,
  ]);

  const canExportSelected = useMemo(() => {
    if (!selectedSourceRef) return false;
    if (selectedSourceRef.kind === 'single') {
      return evaluateAnalysis(selectedSourceRef.item).hasCoreInputs;
    }
    return true;
  }, [selectedSourceRef]);

  const reportModel = useMemo(() => {
    if (!selectedSourceRef || !canExportSelected) return null;
    return buildReportDocumentModel({
      source: selectedSourceRef,
      language,
      defaultCurrency: currency,
      userName,
      orientation,
    });
  }, [selectedSourceRef, canExportSelected, language, currency, userName, orientation]);

  const selectedSummaryStrip = useMemo(() => {
    if (!selectedSourceRef) return null;
    if (selectedSourceRef.kind === 'single') {
      const ev = evaluateAnalysis(selectedSourceRef.item);
      const cur = selectedSourceRef.item.currency || currency;
      const title =
        selectedSourceRef.item.title.trim() ||
        selectedSourceRef.item.periodName.trim() ||
        c.untitledAnalysis;
      const valueText = ev.hasScenarioVolume
        ? formatCurrency(ev.netProfit, cur, { accountingNegative: true })
        : ev.breakEvenRevenue !== null
          ? formatCurrency(ev.breakEvenRevenue, cur)
          : '—';
      const tone = ev.hasScenarioVolume
        ? ev.netProfit < -0.004
          ? 'loss'
          : ev.netProfit > 0.004
            ? 'profit'
            : 'neutral'
        : 'neutral';
      return { badge: t.sourceSingleBadge, title, valueText, tone };
    }
    if (selectedSourceRef.kind === 'basket') {
      const item = selectedSourceRef.item;
      const cur = item.currency || currency;
      const outcome = evaluateMultiProductBasket(item.fixedCosts, item.products);
      const res = outcome.status === 'valid' ? outcome.results : item.results;
      return {
        badge: t.sourceBasketBadge,
        title: item.name.trim() || mpCopy.defaultBasketName,
        valueText: res
          ? formatCurrency(res.totalBreakEvenSales, cur)
          : `${item.products.length} ${mpCopy.productsCountTag}`,
        tone: 'neutral' as const,
      };
    }
    if (selectedSourceRef.kind === 'scenarios') {
      const item = selectedSourceRef.item;
      const cur = item.currency || currency;
      const nameA = item.planA.name.trim() || sc.planALabel;
      const nameB = item.planB.name.trim() || sc.planBLabel;
      const cmp = compareScenarioPlans(item.planA, item.planB, cur, language);
      const winnerLabel =
        cmp.winner === 'A'
          ? nameA
          : cmp.winner === 'B'
            ? nameB
            : cmp.winner === 'tie'
              ? COPY[language].analyses.tieLabel
              : '—';
      return {
        badge: t.sourceScenariosBadge,
        title: item.title.trim() || `${nameA} vs ${nameB}`,
        valueText: winnerLabel,
        tone: cmp.winner === 'A' || cmp.winner === 'B' ? ('profit' as const) : ('neutral' as const),
      };
    }
    return {
      badge: t.sourceComparisonTitle,
      title: `${t.sourceComparisonOption} (${selectedSourceRef.items.length})`,
      valueText: historyFilterLabel,
      tone: 'neutral' as const,
    };
  }, [
    selectedSourceRef,
    currency,
    c.untitledAnalysis,
    t.sourceSingleBadge,
    t.sourceBasketBadge,
    t.sourceScenariosBadge,
    t.sourceComparisonTitle,
    t.sourceComparisonOption,
    mpCopy.defaultBasketName,
    mpCopy.productsCountTag,
    sc.planALabel,
    sc.planBLabel,
    language,
    historyFilterLabel,
  ]);

  const handleOpenPrint = () => {
    if (!reportModel) {
      setSelectionNotice(t.selectPrompt);
      return;
    }
    setSelectionNotice(null);
    setOrientation('portrait');
    setPrintPreviewOpen(true);
  };

  const handleSavePdf = async () => {
    if (!reportModel) {
      setSelectionNotice(t.selectPrompt);
      return;
    }
    setSelectionNotice(null);
    setPdfBusy(true);
    try {
      await exportReportPdf(reportModel);
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportExcel = () => {
    if (!selectedSourceRef || !canExportSelected) {
      setSelectionNotice(t.selectPrompt);
      return;
    }
    setSelectionNotice(null);
    if (selectedSourceRef.kind === 'single') {
      const ev = evaluateAnalysis(selectedSourceRef.item);
      exportAnalysisToExcel(
        selectedSourceRef.item,
        ev,
        selectedSourceRef.item.currency || currency,
        language,
      );
    } else if (selectedSourceRef.kind === 'basket') {
      exportBasketToExcel(selectedSourceRef.item, language);
    } else if (selectedSourceRef.kind === 'scenarios') {
      exportScenarioSetToExcel(selectedSourceRef.item, language);
    } else {
      exportComparisonToExcel(selectedSourceRef.items, currency, language);
    }
  };

  const handleExportCsv = () => {
    if (!selectedSourceRef || !canExportSelected) {
      setSelectionNotice(t.selectPrompt);
      return;
    }
    setSelectionNotice(null);

    if (selectedSourceRef.kind === 'single') {
      const item = selectedSourceRef.item;
      const ev = evaluateAnalysis(item);
      if (!ev.hasCoreInputs || !ev.isViable) return;
      const header = ['Volume', 'Revenue', 'Cost', 'Profit'].join(',');
      const lines = ev.tableRows.map((r) =>
        [r.units, r.totalRevenue, r.totalCosts, r.profit].join(','),
      );
      const slug = (item.title || item.periodName || 'breakpoint')
        .toLowerCase()
        .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-');
      downloadCsvFile(`${slug}.csv`, `${header}\n${lines.join('\n')}`);
      return;
    }

    if (selectedSourceRef.kind === 'basket') {
      const item = selectedSourceRef.item;
      const outcome = evaluateMultiProductBasket(item.fixedCosts, item.products);
      const res = outcome.status === 'valid' ? outcome.results : item.results;
      if (!res) return;
      const header = [
        'Product',
        'Selling Price',
        'Variable Cost',
        'Unit CM',
        'Mix %',
        'BEP Units',
        'BEP Sales',
      ].join(',');
      const lines = res.products.map((p) =>
        [
          `"${p.name.replace(/"/g, '""')}"`,
          p.sellingPrice,
          p.variableCost,
          p.unitCm,
          p.mixPct,
          Number(p.bepUnits.toFixed(2)),
          Number(p.bepSales.toFixed(2)),
        ].join(','),
      );
      lines.push(
        [
          'Total',
          '',
          '',
          '',
          res.totalMixPct,
          Number(res.bepTotalUnits.toFixed(2)),
          Number(res.totalBreakEvenSales.toFixed(2)),
        ].join(','),
      );
      const slug = (item.name || 'breakpoint-basket')
        .toLowerCase()
        .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-');
      downloadCsvFile(`${slug}.csv`, `${header}\n${lines.join('\n')}`);
      return;
    }

    if (selectedSourceRef.kind === 'scenarios') {
      const item = selectedSourceRef.item;
      const cmp = compareScenarioPlans(
        item.planA,
        item.planB,
        item.currency || currency,
        language,
      );
      const header = ['Metric', 'Plan A', 'Plan B', 'Difference B - A', 'Winner'].join(
        ',',
      );
      const lines = cmp.rows.map((r) =>
        [
          `"${r.key}"`,
          `"${r.planAText.replace(/"/g, '""')}"`,
          `"${r.planBText.replace(/"/g, '""')}"`,
          `"${r.diffText.replace(/"/g, '""')}"`,
          r.winner || '',
        ].join(','),
      );
      const slug = (item.title || 'breakpoint-scenarios')
        .toLowerCase()
        .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-');
      downloadCsvFile(`${slug}.csv`, `${header}\n${lines.join('\n')}`);
      return;
    }

    // Filtered History comparison CSV
    const header = [
      'Analysis',
      'Currency',
      'Break-Even Units',
      'Total Revenue',
      'Total Cost',
      'Profit / Loss',
    ].join(',');
    const lines = selectedSourceRef.items.map((item) => {
      const ev = evaluateAnalysis(item);
      return [
        `"${(item.title || item.periodName || 'Untitled').replace(/"/g, '""')}"`,
        item.currency || currency,
        ev.breakEvenUnits !== null ? formatNumber(ev.breakEvenUnits, 2) : '',
        ev.totalRevenue,
        ev.totalCosts,
        ev.netProfit,
      ].join(',');
    });
    downloadCsvFile(
      'breakpoint-period-comparison.csv',
      `${header}\n${lines.join('\n')}`,
    );
  };

  const singleSelectedItem =
    selectedSourceRef?.kind === 'single' ? selectedSourceRef.item : null;

  const optionStates = useMemo(() => {
    if (!selectedSourceRef) {
      return {
        pdf: { disabled: true, reason: t.reasonSelectItem },
        print: { disabled: true, reason: t.reasonSelectItem },
        excel: { disabled: true, reason: t.reasonSelectItem },
        csv: { disabled: true, reason: t.reasonSelectItem },
        share: { disabled: true, reason: t.reasonSelectItem },
        comparisonPdf: { disabled: true, reason: t.reasonSelectItem },
        json: { disabled: true, reason: t.reasonSelectItem },
      };
    }

    if (selectedSourceRef.kind === 'single') {
      const ev = evaluateAnalysis(selectedSourceRef.item);
      if (!ev.hasCoreInputs) {
        return {
          pdf: { disabled: true, reason: t.reasonIncompleteSingle },
          print: { disabled: true, reason: t.reasonIncompleteSingle },
          excel: { disabled: true, reason: t.reasonIncompleteSingle },
          csv: { disabled: true, reason: t.reasonIncompleteSingle },
          share: { disabled: false, reason: null },
          comparisonPdf: { disabled: true, reason: t.reasonComparisonOnly },
          json: { disabled: false, reason: null },
        };
      }
      return {
        pdf: { disabled: false, reason: null },
        print: { disabled: false, reason: null },
        excel: { disabled: false, reason: null },
        csv: {
          disabled: !ev.isViable,
          reason: ev.isViable ? null : t.reasonNonViableCsv,
        },
        share: { disabled: false, reason: null },
        comparisonPdf: { disabled: true, reason: t.reasonComparisonOnly },
        json: { disabled: false, reason: null },
      };
    }

    if (selectedSourceRef.kind === 'basket') {
      const outcome = evaluateMultiProductBasket(
        selectedSourceRef.item.fixedCosts,
        selectedSourceRef.item.products,
      );
      const hasBasketCsv =
        outcome.status === 'valid' || Boolean(selectedSourceRef.item.results);
      return {
        pdf: { disabled: false, reason: null },
        print: { disabled: false, reason: null },
        excel: { disabled: false, reason: null },
        csv: {
          disabled: !hasBasketCsv,
          reason: hasBasketCsv ? null : t.reasonIncompleteBasketCsv,
        },
        share: { disabled: true, reason: t.reasonShareSingleOnly },
        comparisonPdf: { disabled: true, reason: t.reasonComparisonOnly },
        json: { disabled: false, reason: null },
      };
    }

    // Scenario comparison or Filtered History comparison
    return {
      pdf: { disabled: false, reason: null },
      print: { disabled: false, reason: null },
      excel: { disabled: false, reason: null },
      csv: { disabled: false, reason: null },
      share: { disabled: true, reason: t.reasonShareSingleOnly },
      comparisonPdf: { disabled: false, reason: null },
      json: { disabled: false, reason: null },
    };
  }, [selectedSourceRef, t]);

  const handleComparisonPdf = async () => {
    if (!selectedSourceRef || optionStates.comparisonPdf.disabled) return;
    setSelectionNotice(null);
    setPdfBusy(true);
    try {
      if (selectedSourceRef.kind === 'comparison') {
        await exportComparisonToPdf(
          selectedSourceRef.items,
          currency,
          language,
          userName,
        );
      } else if (selectedSourceRef.kind === 'scenarios') {
        const model = buildReportDocumentModel({
          source: selectedSourceRef,
          language,
          defaultCurrency: currency,
          userName,
          orientation: 'landscape',
        });
        await exportReportPdf(model);
      }
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportJson = () => {
    if (!selectedSourceRef || optionStates.json.disabled) return;
    setSelectionNotice(null);
    if (selectedSourceRef.kind === 'single') {
      const item = selectedSourceRef.item;
      downloadJsonBackupFile(
        item.title || item.periodName || 'breakpoint-analysis',
        buildSingleJsonBackup(item),
      );
    } else if (selectedSourceRef.kind === 'basket') {
      const item = selectedSourceRef.item;
      downloadJsonBackupFile(
        item.name || 'breakpoint-basket',
        buildBasketJsonBackup(item),
      );
    } else if (selectedSourceRef.kind === 'scenarios') {
      const item = selectedSourceRef.item;
      downloadJsonBackupFile(
        item.title || 'breakpoint-scenarios',
        buildScenarioSetJsonBackup(item),
      );
    } else {
      downloadJsonBackupFile(
        'breakpoint-period-comparison',
        buildComparisonJsonBackup(selectedSourceRef.items, currency),
      );
    }
  };

  const handleCreateShareLink = async () => {
    if (!singleSelectedItem) return;
    const url = buildViewOnlyShareUrl(singleSelectedItem);
    setShareUrl(url);
    await onShareViewOnly(singleSelectedItem);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2400);
  };

  const renderBadge = (kind: SelectableReportEntry['kind']) => {
    if (kind === 'single') {
      return (
        <span className="inline-flex shrink-0 items-center rounded-lg border border-[#B6E21E]/55 bg-[#B6E21E]/20 px-2 py-0.5 text-[10.5px] font-bold text-[#365314] dark:border-[#B6E21E]/40 dark:bg-[#B6E21E]/15 dark:text-[#B6E21E]">
          {t.sourceSingleBadge}
        </span>
      );
    }
    if (kind === 'basket') {
      return (
        <span className="inline-flex shrink-0 items-center rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300">
          {t.sourceBasketBadge}
        </span>
      );
    }
    return (
      <span className="inline-flex shrink-0 items-center rounded-lg border border-sky-500/35 bg-sky-500/12 px-2 py-0.5 text-[10.5px] font-bold text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300">
        {t.sourceScenariosBadge}
      </span>
    );
  };

  return (
    <div className="w-full max-w-full space-y-[var(--bp-section-gap)]">
      <ReportPrintPreviewModal
        open={printPreviewOpen}
        model={reportModel}
        orientation={orientation}
        onChangeOrientation={setOrientation}
        onClose={() => setPrintPreviewOpen(false)}
      />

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

      <p className="text-[13px] text-[var(--text-secondary)]">{t.subtitle}</p>

      {/* Selected Report Summary Strip */}
      <section className="liquid-glass rounded-[var(--bp-card-radius)] p-[var(--bp-hero-pad)] text-white">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium text-white/80">
            {t.activeLabel}
          </p>
          {selectedKey && (
            <button
              type="button"
              onClick={() => {
                setSelectedKey(null);
                setShareUrl(null);
              }}
              className="text-[11px] font-medium text-white/75 underline hover:text-white"
            >
              {t.sourceClearSelection}
            </button>
          )}
        </div>
        {selectedSummaryStrip ? (
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold text-[#B6E21E]">
                {selectedSummaryStrip.badge}
              </p>
              <p className="min-w-0 truncate text-[15px] font-semibold text-white">
                {selectedSummaryStrip.title}
              </p>
            </div>
            <p
              dir="ltr"
              className={`font-num shrink-0 text-[15px] font-bold ${
                selectedSummaryStrip.tone === 'loss'
                  ? 'text-[#FF6B63]'
                  : selectedSummaryStrip.tone === 'profit'
                    ? 'text-[#22C55E]'
                    : 'text-white'
              }`}
            >
              {selectedSummaryStrip.valueText}
            </p>
          </div>
        ) : (
          <p className="mt-1 text-[13px] font-medium text-[#B6E21E]">
            {t.selectPrompt}
          </p>
        )}
      </section>

      {/* Report Source Picker */}
      <section className="space-y-3 rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
            {t.sourceSectionTitle}
          </h2>
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={sourceSearch}
              onChange={(e) => setSourceSearch(e.target.value)}
              placeholder={t.sourceSearchPlaceholder}
              className="min-h-[38px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] ps-8 pe-2.5 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex w-full max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(
            [
              { id: 'all', label: t.sourceAllBadge },
              { id: 'single', label: t.sourceSingleBadge },
              { id: 'basket', label: t.sourceBasketBadge },
              { id: 'scenarios', label: t.sourceScenariosBadge },
            ] as const
          ).map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`min-h-[34px] shrink-0 rounded-lg px-2.5 text-[11.5px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'liquid-glass-chip text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Saved Items List */}
        {filteredEntries.length === 0 && history.length < 2 ? (
          <p className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)] p-3 text-center text-[12.5px] text-[var(--text-secondary)]">
            {t.sourceEmpty}
          </p>
        ) : (
          <div className="max-h-[260px] space-y-1.5 overflow-y-auto pe-1">
            {filteredEntries.map((entry) => {
              const active = selectedKey === entry.key;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => {
                    setSelectedKey(active ? null : entry.key);
                    setShareUrl(null);
                    setSelectionNotice(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-start transition-colors ${
                    active
                      ? 'border-[#0B0B0B] bg-[var(--accent-lime-soft)] dark:border-[#B6E21E]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-input)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {renderBadge(entry.kind)}
                    <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                      {entry.title}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {entry.dateText && (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {entry.dateText}
                      </span>
                    )}
                    {active && (
                      <Check className="h-4 w-4 text-[#0B0B0B] dark:text-[#B6E21E]" />
                    )}
                  </div>
                </button>
              );
            })}

            {/* Option to select the current filtered History comparison list */}
            {history.length >= 2 && (
              <div className="space-y-1.5 border-t border-[var(--border-hairline)] pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKey(
                        selectedKey === 'comparison:filtered'
                          ? null
                          : 'comparison:filtered',
                      );
                      setShareUrl(null);
                      setSelectionNotice(null);
                    }}
                    className={`flex flex-1 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start transition-colors ${
                      selectedKey === 'comparison:filtered'
                        ? 'border-[#0B0B0B] bg-[var(--accent-lime-soft)] dark:border-[#B6E21E]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-input)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex shrink-0 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--text-primary)]">
                        {t.sourceComparisonTitle}
                      </span>
                      <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {t.sourceComparisonOption} (
                        {filteredHistoryForComparison.length})
                      </span>
                    </div>
                    {selectedKey === 'comparison:filtered' && (
                      <Check className="h-4 w-4 shrink-0 text-[#0B0B0B] dark:text-[#B6E21E]" />
                    )}
                  </button>
                </div>

                {selectedKey === 'comparison:filtered' && (
                  <div className="flex flex-wrap items-center gap-1 ps-1">
                    {(
                      [
                        { id: 'all', label: t.sourceHistoryFilterAll },
                        { id: 'today', label: t.sourceHistoryFilterToday },
                        { id: 'week', label: t.sourceHistoryFilterWeek },
                        { id: 'month', label: t.sourceHistoryFilterMonth },
                      ] as const
                    ).map((hf) => (
                      <button
                        key={hf.id}
                        type="button"
                        onClick={() => setHistoryFilter(hf.id)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          historyFilter === hf.id
                            ? 'bg-[#0B0B0B] text-[#B6E21E] dark:bg-[#B6E21E] dark:text-[#0B0B0B]'
                            : 'bg-[var(--bg-input)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {hf.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {selectionNotice && (
          <p className="text-[12px] font-medium text-[var(--semantic-loss)]">
            {selectionNotice}
          </p>
        )}
      </section>

      {/* All 7 Export / Print / Share Options in Consistent Order */}
      <div className="grid grid-cols-1 gap-[var(--bp-stat-gap)] md:grid-cols-2">
        {/* 1. PDF report */}
        <button
          type="button"
          disabled={optionStates.pdf.disabled || pdfBusy}
          onClick={() => void handleSavePdf()}
          className="flex min-h-[76px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 max-[431px]:min-h-[64px] max-[431px]:gap-3 max-[431px]:p-3"
        >
          <span className="liquid-glass flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white max-[431px]:h-10 max-[431px]:w-10">
            {pdfBusy ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <FileText className="h-5 w-5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
              {pdfBusy ? t.generatingPdf : t.exportPdf}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {t.exportPdfDesc}
            </p>
            {optionStates.pdf.reason && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
                {optionStates.pdf.reason}
              </p>
            )}
          </div>
        </button>

        {/* 2. Print */}
        <button
          type="button"
          disabled={optionStates.print.disabled}
          onClick={handleOpenPrint}
          className="flex min-h-[76px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 max-[431px]:min-h-[64px] max-[431px]:gap-3 max-[431px]:p-3"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B0B0B] text-[#B6E21E] max-[431px]:h-10 max-[431px]:w-10">
            <Printer className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
              {t.printAction}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {t.printDesc}
            </p>
            {optionStates.print.reason && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
                {optionStates.print.reason}
              </p>
            )}
          </div>
        </button>

        {/* 3. Excel (.xlsx) */}
        <button
          type="button"
          disabled={optionStates.excel.disabled}
          onClick={handleExportExcel}
          className="flex min-h-[76px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 max-[431px]:min-h-[64px] max-[431px]:gap-3 max-[431px]:p-3"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#B6E21E] text-[#0B0B0B] max-[431px]:h-10 max-[431px]:w-10">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
              {t.exportExcel}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {t.exportExcelDesc}
            </p>
            {optionStates.excel.reason && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
                {optionStates.excel.reason}
              </p>
            )}
          </div>
        </button>

        {/* 4. CSV table */}
        <button
          type="button"
          disabled={optionStates.csv.disabled}
          onClick={handleExportCsv}
          className="flex min-h-[76px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 max-[431px]:min-h-[64px] max-[431px]:gap-3 max-[431px]:p-3"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)] max-[431px]:h-10 max-[431px]:w-10">
            <TableProperties className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
              {t.exportCsv}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {t.exportCsvDesc}
            </p>
            {optionStates.csv.reason && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
                {optionStates.csv.reason}
              </p>
            )}
          </div>
        </button>

        {/* 5. View-only share link */}
        <button
          type="button"
          disabled={optionStates.share.disabled}
          onClick={() => void handleCreateShareLink()}
          className="flex min-h-[76px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 max-[431px]:min-h-[64px] max-[431px]:gap-3 max-[431px]:p-3"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)] max-[431px]:h-10 max-[431px]:w-10">
            {copied ? (
              <Check className="h-5 w-5 text-[var(--semantic-profit)]" />
            ) : (
              <Share2 className="h-5 w-5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
              {t.shareViewOnlyTitle}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {t.shareViewOnlyDesc}
            </p>
            {optionStates.share.reason && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
                {optionStates.share.reason}
              </p>
            )}
          </div>
        </button>

        {/* 6. Comparison PDF (scenarios) */}
        <button
          type="button"
          disabled={optionStates.comparisonPdf.disabled || pdfBusy}
          onClick={() => void handleComparisonPdf()}
          className="flex min-h-[76px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 max-[431px]:min-h-[64px] max-[431px]:gap-3 max-[431px]:p-3"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)] max-[431px]:h-10 max-[431px]:w-10">
            <FileText className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
              {t.exportComparisonPdfTitle}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {t.exportComparisonPdfDesc}
            </p>
            {optionStates.comparisonPdf.reason && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
                {optionStates.comparisonPdf.reason}
              </p>
            )}
          </div>
        </button>

        {/* 7. JSON backup */}
        <button
          type="button"
          disabled={optionStates.json.disabled}
          onClick={handleExportJson}
          className="flex min-h-[76px] w-full items-center gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-start shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 max-[431px]:min-h-[64px] max-[431px]:gap-3 max-[431px]:p-3 md:col-span-2"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)] max-[431px]:h-10 max-[431px]:w-10">
            <FileArchive className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
              {t.exportJsonTitle}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
              {t.exportJsonDesc}
            </p>
            {optionStates.json.reason && (
              <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--text-muted)]">
                {optionStates.json.reason}
              </p>
            )}
          </div>
        </button>
      </div>

      {shareUrl && (
        <section className="space-y-2 rounded-[18px] border border-[#B6E21E]/60 bg-[var(--accent-lime-soft)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--text-primary)]">
              {copied ? c.linkCopied : c.shareViewOnly}
            </span>
            <button
              type="button"
              onClick={() => void handleCreateShareLink()}
              className="liquid-glass-btn flex items-center gap-1 rounded-[16px] px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              <Copy className="h-3 w-3" />
              <span>{c.copyLink}</span>
            </button>
          </div>
          <input
            type="text"
            readOnly
            value={shareUrl}
            onFocus={(e) => e.target.select()}
            className="font-num min-h-[44px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-[16px] text-[var(--text-secondary)] focus:outline-none"
          />
        </section>
      )}

      <button
        type="button"
        onClick={onOpenImportModal}
        className="flex min-h-[72px] w-full items-center gap-3.5 rounded-[18px] border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 py-3 text-start hover:bg-[var(--bg-surface)] active:scale-[0.99] max-[431px]:min-h-[60px] max-[431px]:gap-3 max-[431px]:p-3"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] max-[431px]:h-10 max-[431px]:w-10">
          <Upload className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] max-[431px]:text-[clamp(0.875rem,3.6vw,0.9375rem)]">
            {t.importExcel}
          </p>
          <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
            {t.importExcelDesc}
          </p>
        </div>
      </button>
    </div>
  );
}
