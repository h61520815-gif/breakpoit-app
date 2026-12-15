import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CopyPlus,
  Edit3,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { KeyboardEvent, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  MultiProductAssistantContext,
  MultiProductResultsSnapshot,
  MultiProductRowInput,
  SavedMultiProductAnalysis,
} from '../engines/analysisTypes';
import {
  buildMultiProductInterpretation,
  cloneMultiProductRows,
  createEmptyMultiProductBasket,
  createEmptyMultiProductRow,
  distributeMixRemainder,
  evaluateMultiProductBasket,
  formatMultiProductCurrency,
  formatMultiProductDecimal,
  formatMultiProductPercent,
  formatWholeUnitsCount,
} from '../engines/multiProductBreakeven';
import { COPY } from '../i18n/translations';
import { CURRENCY_CONFIG, CurrencyCode, Language } from '../utils/formatters';
import { BreakPointLogo } from './BreakPointLogo';
import { ImportedBasketFormPayload } from './SpreadsheetImportModal';
import { UnitValue, renderUnitAwareText } from './UnitValue';

export interface CalculatedBasketSnapshot {
  signature: string;
  currency: CurrencyCode;
  fixedCosts: number;
  results: MultiProductResultsSnapshot;
}

export interface BasketFormDraftState {
  basketId: string | null;
  basketName: string;
  basketDate: string;
  basketCurrency: CurrencyCode;
  fixedCosts: number | null;
  fcRaw: string;
  products: MultiProductRowInput[];
  rawFields: Record<string, string>;
  distributeTargetId: string;
  calculatedBasket: CalculatedBasketSnapshot | null;
  basketResultTab: 'analysis' | 'table';
}

export function createInitialBasketFormDraft(
  defaultCurrency: CurrencyCode = 'EGP',
): BasketFormDraftState {
  const empty = createEmptyMultiProductBasket(defaultCurrency);
  return {
    basketId: null,
    basketName: '',
    basketDate: '',
    basketCurrency: defaultCurrency,
    fixedCosts: null,
    fcRaw: '',
    products: empty.products,
    rawFields: {},
    distributeTargetId: '',
    calculatedBasket: null,
    basketResultTab: 'analysis',
  };
}

export function buildBasketDraftFromSaved(
  item: SavedMultiProductAnalysis,
): BasketFormDraftState {
  const clonedRows = cloneMultiProductRows(item.products);
  const nextCurrency = item.currency || 'EGP';
  const nextRaw: Record<string, string> = {};
  for (const row of clonedRows) {
    nextRaw[`${row.id}:sellingPrice`] = numberToInputStr(row.sellingPrice);
    nextRaw[`${row.id}:variableCost`] = numberToInputStr(row.variableCost);
    nextRaw[`${row.id}:mixPct`] = numberToInputStr(row.mixPct);
  }
  const reEval = evaluateMultiProductBasket(item.fixedCosts, clonedRows);
  const calculatedBasket =
    reEval.status === 'valid' && item.fixedCosts !== null
      ? {
          signature: buildBasketInputSignature(
            nextCurrency,
            item.fixedCosts,
            clonedRows,
          ),
          currency: nextCurrency,
          fixedCosts: item.fixedCosts,
          results: reEval.results,
        }
      : null;

  return {
    basketId: item.id,
    basketName: item.name,
    basketDate: item.date || '',
    basketCurrency: nextCurrency,
    fixedCosts: item.fixedCosts,
    fcRaw: numberToInputStr(item.fixedCosts),
    products: clonedRows,
    rawFields: nextRaw,
    distributeTargetId: '',
    calculatedBasket,
    basketResultTab: 'analysis',
  };
}

export function buildBasketDraftFromImport(
  payload: ImportedBasketFormPayload,
): BasketFormDraftState {
  const clonedRows = cloneMultiProductRows(payload.products);
  const nextCurrency = payload.currency || 'EGP';
  const nextRaw: Record<string, string> = {};
  for (const row of clonedRows) {
    nextRaw[`${row.id}:sellingPrice`] = numberToInputStr(row.sellingPrice);
    nextRaw[`${row.id}:variableCost`] = numberToInputStr(row.variableCost);
    nextRaw[`${row.id}:mixPct`] = numberToInputStr(row.mixPct);
  }
  return {
    basketId: null,
    basketName: payload.name || '',
    basketDate: payload.date || '',
    basketCurrency: nextCurrency,
    fixedCosts: payload.fixedCosts ?? null,
    fcRaw: numberToInputStr(payload.fixedCosts ?? null),
    products: clonedRows,
    rawFields: nextRaw,
    distributeTargetId: '',
    calculatedBasket: null,
    basketResultTab: 'analysis',
  };
}

interface MultiProductBreakEvenTabProps {
  language: Language;
  analysisStep?: 'inputs' | 'results';
  savedAnalyses: SavedMultiProductAnalysis[];
  basketDraft: BasketFormDraftState;
  onChangeBasketDraft: (
    updater: (prev: BasketFormDraftState) => BasketFormDraftState,
  ) => void;
  modeTabsSlot?: ReactNode;
  onOpenImportModal?: () => void;
  onCalculateBasketScreen?: () => void;
  onOpenSavedBasketScreen?: () => void;
  onReturnToInputs?: () => void;
  onSaveAnalysis?: (item: SavedMultiProductAnalysis) => void;
  onDeleteAnalysis?: (id: string) => void;
  onSyncAssistantContext?: (ctx: MultiProductAssistantContext | null) => void;
}

function buildBasketInputSignature(
  currency: CurrencyCode,
  fixedCosts: number | null,
  products: MultiProductRowInput[],
): string {
  return JSON.stringify({
    currency,
    fixedCosts: fixedCosts ?? null,
    products: products.map((p) => ({
      name: p.name,
      sellingPrice: p.sellingPrice ?? null,
      variableCost: p.variableCost ?? null,
      mixPct: p.mixPct ?? null,
    })),
  });
}

const CURRENCY_CODES: CurrencyCode[] = [
  'EGP',
  'USD',
  'SAR',
  'AED',
  'EUR',
  'GBP',
];

function parseNumericRaw(raw: string): {
  value: number | null;
  isNegative: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, isNegative: false };
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return { value: null, isNegative: false };
  if (num < 0) return { value: num, isNegative: true };
  return { value: num, isNegative: false };
}

function numberToInputStr(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '';
  return String(val);
}

export function MultiProductBreakEvenTab({
  language,
  analysisStep = 'inputs',
  savedAnalyses,
  basketDraft,
  onChangeBasketDraft,
  modeTabsSlot,
  onOpenImportModal,
  onCalculateBasketScreen,
  onOpenSavedBasketScreen,
  onReturnToInputs,
  onSaveAnalysis,
  onDeleteAnalysis,
  onSyncAssistantContext,
}: MultiProductBreakEvenTabProps) {
  const t = COPY[language].multiProduct;
  const na = COPY[language].newAnalysis;
  const c = COPY[language].common;
  const unitWord = c.unitsShort;

  const {
    basketId,
    basketName,
    basketDate,
    basketCurrency,
    fixedCosts,
    fcRaw,
    products,
    rawFields,
    distributeTargetId,
    calculatedBasket,
    basketResultTab,
  } = basketDraft;

  const [savedFeedback, setSavedFeedback] = useState(false);
  const step1CardRef = useRef<HTMLElement | null>(null);
  const resultsPanelRef = useRef<HTMLDivElement | null>(null);
  const [step1CardWidth, setStep1CardWidth] = useState(0);
  const [resultsPanelWidth, setResultsPanelWidth] = useState(0);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    if (typeof ResizeObserver !== 'undefined') {
      if (step1CardRef.current) {
        const el1 = step1CardRef.current;
        const w1 = el1.getBoundingClientRect().width;
        if (w1 > 0) setStep1CardWidth(w1);
        const ro1 = new ResizeObserver((entries) => {
          const w = entries[0]?.contentRect.width;
          if (typeof w === 'number' && w > 0) setStep1CardWidth(w);
        });
        ro1.observe(el1);
        cleanups.push(() => ro1.disconnect());
      }
      if (resultsPanelRef.current) {
        const el2 = resultsPanelRef.current;
        const w2 = el2.getBoundingClientRect().width;
        if (w2 > 0) setResultsPanelWidth(w2);
        const ro2 = new ResizeObserver((entries) => {
          const w = entries[0]?.contentRect.width;
          if (typeof w === 'number' && w > 0) setResultsPanelWidth(w);
        });
        ro2.observe(el2);
        cleanups.push(() => ro2.disconnect());
      }
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [analysisStep, calculatedBasket]);

  // Saved basket list inline rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const currSymbol = CURRENCY_CONFIG[basketCurrency].symbol.trim();

  // Keep distribute target valid across product additions/deletions
  const effectiveDistributeTargetId = useMemo(() => {
    if (products.some((p) => p.id === distributeTargetId)) {
      return distributeTargetId;
    }
    const emptyMixRow = products.find((p) => p.mixPct === null);
    return emptyMixRow?.id ?? products[products.length - 1]?.id ?? '';
  }, [products, distributeTargetId]);

  const evaluation = useMemo(
    () => evaluateMultiProductBasket(fixedCosts, products),
    [fixedCosts, products],
  );

  const currentSignature = useMemo(
    () => buildBasketInputSignature(basketCurrency, fixedCosts, products),
    [basketCurrency, fixedCosts, products],
  );

  const isBasketStale = Boolean(
    calculatedBasket && calculatedBasket.signature !== currentSignature,
  );

  const syncAssistantRef = useRef(onSyncAssistantContext);
  syncAssistantRef.current = onSyncAssistantContext;
  const lastSyncedSignatureRef = useRef<string>('');

  // Sync calculated results ONLY after Calculate is pressed (never pre-compute uncalculated results)
  useEffect(() => {
    const val = evaluation.validation;
    const reason = !calculatedBasket
      ? t.blockedHint
      : evaluation.status === 'integrity_failed'
        ? t.integrityWarn
        : val.blockingCode === 'ok'
          ? null
          : val.blockingCode === 'non_positive_wacm'
            ? t.wacmZeroWarn
            : val.blockingCode === 'non_positive_cm'
              ? t.errPriceAboveVc
              : val.blockingCode === 'invalid_mix_total'
                ? `${t.mixWarningPrefix} ${Number(val.mixTotalPct.toFixed(2))}%`
                : t.blockedHint;

    const payload: MultiProductAssistantContext = {
      id: basketId,
      name: basketName,
      date: basketDate,
      currency: calculatedBasket ? calculatedBasket.currency : basketCurrency,
      fixedCosts: calculatedBasket ? calculatedBasket.fixedCosts : fixedCosts,
      products: products.map((p, idx) => ({
        name: p.name,
        sellingPrice: p.sellingPrice,
        variableCost: p.variableCost,
        mixPct: p.mixPct,
        unitCm: val.rows[idx]?.unitCm ?? null,
      })),
      mixTotalPct: val.mixTotalPct,
      isValid: Boolean(calculatedBasket),
      validationReason: reason,
      results: calculatedBasket ? calculatedBasket.results : null,
    };

    const sig = JSON.stringify(payload);
    if (sig === lastSyncedSignatureRef.current) return;
    lastSyncedSignatureRef.current = sig;
    syncAssistantRef.current?.(payload);
  }, [
    basketId,
    basketName,
    basketDate,
    basketCurrency,
    fixedCosts,
    products,
    evaluation,
    calculatedBasket,
    t,
  ]);

  useEffect(() => {
    return () => {
      lastSyncedSignatureRef.current = '';
      syncAssistantRef.current?.(null);
    };
  }, []);

  const getFieldKey = (
    rowId: string,
    field: 'sellingPrice' | 'variableCost' | 'mixPct',
  ) => `${rowId}:${field}`;

  const getNumericDisplayValue = (
    row: MultiProductRowInput,
    field: 'sellingPrice' | 'variableCost' | 'mixPct',
  ): string => {
    const key = getFieldKey(row.id, field);
    if (key in rawFields) return rawFields[key];
    return numberToInputStr(row[field]);
  };

  const handleFcChange = (raw: string) => {
    const parsed = parseNumericRaw(raw);
    onChangeBasketDraft((prev) => ({
      ...prev,
      fcRaw: raw,
      fixedCosts: parsed.value,
    }));
  };

  const handleRowNameChange = (rowId: string, value: string) => {
    const clean = value.slice(0, 120);
    onChangeBasketDraft((prev) => ({
      ...prev,
      products: prev.products.map((row) =>
        row.id === rowId ? { ...row, name: clean } : row,
      ),
    }));
  };

  const handleRowNumericChange = (
    rowId: string,
    field: 'sellingPrice' | 'variableCost' | 'mixPct',
    raw: string,
  ) => {
    const key = getFieldKey(rowId, field);
    const parsed = parseNumericRaw(raw);
    onChangeBasketDraft((prev) => ({
      ...prev,
      rawFields: { ...prev.rawFields, [key]: raw },
      products: prev.products.map((row) =>
        row.id === rowId ? { ...row, [field]: parsed.value } : row,
      ),
    }));
  };

  const handleAddProduct = () => {
    const newRow = createEmptyMultiProductRow();
    onChangeBasketDraft((prev) => ({
      ...prev,
      products: [...prev.products, newRow],
    }));
  };

  const handleRemoveProduct = (rowId: string) => {
    if (products.length <= 2) return;
    onChangeBasketDraft((prev) => {
      const nextRaw = { ...prev.rawFields };
      delete nextRaw[getFieldKey(rowId, 'sellingPrice')];
      delete nextRaw[getFieldKey(rowId, 'variableCost')];
      delete nextRaw[getFieldKey(rowId, 'mixPct')];
      return {
        ...prev,
        products: prev.products.filter((row) => row.id !== rowId),
        rawFields: nextRaw,
      };
    });
  };

  const handleDistributeRemainder = () => {
    if (!effectiveDistributeTargetId) return;
    onChangeBasketDraft((prev) => {
      const targetId =
        prev.products.some((p) => p.id === prev.distributeTargetId)
          ? prev.distributeTargetId
          : prev.products.find((p) => p.mixPct === null)?.id ??
            prev.products[prev.products.length - 1]?.id ??
            '';
      if (!targetId) return prev;
      const updated = distributeMixRemainder(prev.products, targetId);
      const targetRow = updated.find((r) => r.id === targetId);
      const nextRaw = { ...prev.rawFields };
      if (targetRow) {
        nextRaw[getFieldKey(targetRow.id, 'mixPct')] = numberToInputStr(
          targetRow.mixPct,
        );
      }
      return {
        ...prev,
        products: updated,
        rawFields: nextRaw,
      };
    });
  };

  const handleClearFields = () => {
    onChangeBasketDraft(() => createInitialBasketFormDraft('EGP'));
  };

  const resolveAutoBasketName = (): string => {
    const clean = basketName.trim();
    if (clean) return clean.slice(0, 140);
    const dateLabel =
      basketDate.trim() || new Date().toISOString().slice(0, 10);
    return `${c.untitledAnalysis} ${dateLabel}`.slice(0, 140);
  };

  const handleSaveBasket = () => {
    const now = new Date().toISOString();
    const existing = basketId
      ? savedAnalyses.find((s) => s.id === basketId)
      : undefined;

    const record: SavedMultiProductAnalysis = {
      id: existing
        ? existing.id
        : `mp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: resolveAutoBasketName(),
      date: basketDate.trim().slice(0, 32),
      currency: basketCurrency,
      fixedCosts:
        fixedCosts !== null && Number.isFinite(fixedCosts) && fixedCosts >= 0
          ? fixedCosts
          : null,
      products: cloneMultiProductRows(products),
      results: evaluation.status === 'valid' ? evaluation.results : null,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    onSaveAnalysis?.(record);
    onChangeBasketDraft((prev) => ({
      ...prev,
      basketId: record.id,
    }));
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2000);
  };

  const handleOpenSaved = (item: SavedMultiProductAnalysis) => {
    const nextDraft = buildBasketDraftFromSaved(item);
    onChangeBasketDraft(() => nextDraft);
    if (nextDraft.calculatedBasket) {
      onOpenSavedBasketScreen?.();
    }
  };

  const handleStartRename = (item: SavedMultiProductAnalysis) => {
    setRenamingId(item.id);
    setRenameDraft(item.name);
  };

  const handleCommitRename = (item: SavedMultiProductAnalysis) => {
    const clean = renameDraft.trim().slice(0, 140);
    if (!clean) return;
    const updated: SavedMultiProductAnalysis = {
      ...item,
      name: clean,
      updatedAt: new Date().toISOString(),
    };
    onSaveAnalysis?.(updated);
    if (basketId === item.id) {
      onChangeBasketDraft((prev) => ({ ...prev, basketName: clean }));
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleDuplicateSaved = (item: SavedMultiProductAnalysis) => {
    const now = new Date().toISOString();
    const copyName = `${item.name || t.defaultBasketName} (${t.copySuffix})`.slice(
      0,
      140,
    );
    const clonedProducts = item.products.map((row, idx) => ({
      ...row,
      id: `mp-row-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 5)}`,
    }));
    const reEval = evaluateMultiProductBasket(item.fixedCosts, clonedProducts);
    const copyRecord: SavedMultiProductAnalysis = {
      id: `mp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: copyName,
      date: item.date,
      currency: item.currency,
      fixedCosts: item.fixedCosts,
      products: clonedProducts,
      results: reEval.status === 'valid' ? reEval.results : null,
      createdAt: now,
      updatedAt: now,
    };
    onSaveAnalysis?.(copyRecord);
  };

  const handleDeleteSaved = (id: string) => {
    onDeleteAnalysis?.(id);
    if (basketId === id) {
      onChangeBasketDraft((prev) => ({ ...prev, basketId: null }));
    }
    if (renamingId === id) {
      setRenamingId(null);
      setRenameDraft('');
    }
  };

  const validation = evaluation.validation;
  const formattedMixTotal = Number(validation.mixTotalPct.toFixed(2));
  const canCalculate = evaluation.status === 'valid' && fixedCosts !== null;

  const handleCalculateBasket = () => {
    if (evaluation.status !== 'valid' || fixedCosts === null) return;
    onChangeBasketDraft((prev) => ({
      ...prev,
      calculatedBasket: {
        signature: currentSignature,
        currency: prev.basketCurrency,
        fixedCosts: prev.fixedCosts ?? fixedCosts,
        results: evaluation.results,
      },
      basketResultTab: 'analysis',
    }));
    onCalculateBasketScreen?.();
  };

  const handleStep1KeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter') return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') {
      e.preventDefault();
      if (canCalculate) {
        handleCalculateBasket();
      }
    }
  };

  const calcCurrency = calculatedBasket?.currency ?? basketCurrency;
  const calcResults = calculatedBasket?.results ?? null;
  const interpretationText =
    calculatedBasket !== null
      ? buildMultiProductInterpretation(
          calculatedBasket.results,
          calculatedBasket.fixedCosts,
          calculatedBasket.currency,
          language,
        )
      : '';

  const isCompactStep1Inputs =
    step1CardWidth > 0 ? step1CardWidth < 560 : false;
  const isCompactResultsCol =
    resultsPanelWidth > 0 ? resultsPanelWidth < 520 : false;

  const renderProductsBreakdownTable = (
    results: MultiProductResultsSnapshot,
    resultsCurrency: CurrencyCode,
  ) => (
    <>
      {/* Detail Breakdown Table (Wide results container) */}
      <div
        className={`${
          resultsPanelWidth > 0
            ? isCompactResultsCol
              ? 'hidden'
              : 'block'
            : 'hidden md:block'
        } overflow-x-auto rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] print:block print:!overflow-visible`}
      >
        <table className="w-full border-collapse text-start">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-input)] text-[11.5px] font-semibold text-[var(--text-secondary)]">
              <th className="px-3 py-3 text-start">{t.detailProduct}</th>
              <th className="px-3 py-3 text-start">{t.detailUnitCm}</th>
              <th className="px-3 py-3 text-start">{t.detailMixPct}</th>
              <th className="px-3 py-3 text-start">{t.detailBepUnits}</th>
              <th className="px-3 py-3 text-start">{t.detailBepSales}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
            {results.products.map((prod) => (
              <tr key={prod.id}>
                <td className="px-3 py-3 font-semibold text-[var(--text-primary)]">
                  {prod.name}
                </td>
                <td className="font-num px-3 py-3 font-medium text-[var(--text-secondary)]">
                  {formatMultiProductCurrency(prod.unitCm, resultsCurrency)}
                </td>
                <td className="font-num px-3 py-3 font-medium text-[var(--text-secondary)]">
                  {formatMultiProductPercent(prod.mixPct)}
                </td>
                <td className="font-num px-3 py-3 font-semibold text-[var(--text-primary)]">
                  <span dir="ltr" className="inline-flex items-baseline gap-1">
                    <span>{formatMultiProductDecimal(prod.bepUnits, 2)}</span>
                    <span className="text-[12px] font-normal text-[var(--text-secondary)]">
                      (
                      <UnitValue
                        value={formatWholeUnitsCount(prod.bepUnitsCeil)}
                        unit={unitWord}
                        language={language}
                      />
                      )
                    </span>
                  </span>
                </td>
                <td className="font-num px-3 py-3 font-semibold text-[var(--text-primary)]">
                  {formatMultiProductCurrency(prod.bepSales, resultsCurrency)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[var(--border-hairline)] bg-[var(--bg-input)] text-[13px] font-bold text-[var(--text-primary)]">
              <td className="px-3 py-3">{t.totalRowLabel}</td>
              <td className="font-num px-3 py-3 text-[var(--text-muted)]">—</td>
              <td className="font-num px-3 py-3">
                {formatMultiProductPercent(results.totalMixPct)}
              </td>
              <td className="font-num px-3 py-3">
                <span dir="ltr" className="inline-flex items-baseline gap-1">
                  <span>
                    {formatMultiProductDecimal(results.bepTotalUnits, 2)}
                  </span>
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    (
                    <UnitValue
                      value={formatWholeUnitsCount(results.bepTotalUnitsCeil)}
                      unit={unitWord}
                      language={language}
                    />
                    )
                  </span>
                </span>
              </td>
              <td className="font-num px-3 py-3 text-[var(--semantic-profit)]">
                {formatMultiProductCurrency(
                  results.totalBreakEvenSales,
                  resultsCurrency,
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Detail Breakdown Cards (Phone / Narrow Results Column) */}
      <div
        className={`space-y-2.5 print:hidden ${
          resultsPanelWidth > 0
            ? isCompactResultsCol
              ? 'block'
              : 'hidden'
            : 'md:hidden'
        }`}
      >
        {results.products.map((prod) => (
          <div
            key={prod.id}
            className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[14px] font-bold text-[var(--text-primary)]">
                {prod.name}
              </span>
              <span className="font-num rounded-lg bg-[var(--bg-input)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--text-secondary)]">
                {formatMultiProductPercent(prod.mixPct)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <div>
                <span className="block text-[11px] text-[var(--text-muted)]">
                  {t.detailUnitCm}
                </span>
                <span className="font-num font-semibold text-[var(--text-primary)]">
                  {formatMultiProductCurrency(prod.unitCm, resultsCurrency)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-[var(--text-muted)]">
                  {t.detailBepSales}
                </span>
                <span className="font-num font-semibold text-[var(--text-primary)]">
                  {formatMultiProductCurrency(prod.bepSales, resultsCurrency)}
                </span>
              </div>
              <div className="col-span-2">
                <span className="block text-[11px] text-[var(--text-muted)]">
                  {t.detailBepUnits}
                </span>
                <span
                  dir="ltr"
                  className="font-num inline-flex items-baseline gap-1 font-bold text-[var(--text-primary)]"
                >
                  <span>{formatMultiProductDecimal(prod.bepUnits, 2)}</span>
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    (
                    <UnitValue
                      value={formatWholeUnitsCount(prod.bepUnitsCeil)}
                      unit={unitWord}
                      language={language}
                    />
                    )
                  </span>
                </span>
              </div>
            </div>
          </div>
        ))}

        {/* Phone Total Card */}
        <div className="rounded-2xl border border-[#B6E21E]/35 bg-[var(--bg-input)] p-3.5">
          <div className="flex items-center justify-between text-[13px] font-bold text-[var(--text-primary)]">
            <span>{t.totalRowLabel}</span>
            <span className="font-num">
              {formatMultiProductPercent(results.totalMixPct)}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-[12px]">
            <div>
              <span className="block text-[11px] text-[var(--text-muted)]">
                {t.detailBepUnits}
              </span>
              <span
                dir="ltr"
                className="font-num inline-flex flex-wrap items-baseline gap-1 font-bold text-[var(--text-primary)]"
              >
                <span>
                  {formatMultiProductDecimal(results.bepTotalUnits, 2)}
                </span>
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  (
                  <UnitValue
                    value={formatWholeUnitsCount(results.bepTotalUnitsCeil)}
                    unit={unitWord}
                    language={language}
                  />
                  )
                </span>
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[var(--text-muted)]">
                {t.detailBepSales}
              </span>
              <span className="font-num font-bold text-[var(--semantic-profit)]">
                {formatMultiProductCurrency(
                  results.totalBreakEvenSales,
                  resultsCurrency,
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );

  if (analysisStep === 'results' && calcResults && calculatedBasket) {
    const printDateText = new Intl.DateTimeFormat(
      language === 'ar' ? 'ar-EG' : language === 'de' ? 'de-DE' : 'en-US',
      { year: 'numeric', month: 'short', day: 'numeric' },
    ).format(new Date());

    return (
      <div ref={resultsPanelRef} className="w-full space-y-4">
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
                  {na.modeProductBasket}
                  {basketName.trim() ? ` · ${basketName.trim()}` : ''}
                </p>
              </div>
            </div>
            <div className="text-end text-[11px] font-medium text-[#374151]">
              {basketDate.trim() && <p>{basketDate.trim()}</p>}
              <p>
                {c.printedAtLabel}: {printDateText}
              </p>
              <p className="font-num font-bold text-[#0B0B0E]">{calcCurrency}</p>
            </div>
          </div>
        </div>

        {/* SCREEN 2 Header: Back Arrow + Title + Print + Save + Edit data */}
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
              {na.resultsSectionTitle}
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

            <button
              type="button"
              onClick={handleSaveBasket}
              className="liquid-glass-chip flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-semibold text-[#B6E21E] transition-opacity hover:opacity-95"
            >
              {savedFeedback ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>{t.savedSuccess}</span>
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {basketId ? t.updateBtn : t.saveBtn}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onReturnToInputs?.()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-lime)]"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{na.editDataBtn}</span>
            </button>
          </div>
        </header>

        {/* Compact Input Summary Line directly under Header */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            {na.modeProductBasket}
          </span>
          <span className="text-[var(--text-muted)]">·</span>
          <span>
            {na.summaryFc}:{' '}
            <strong dir="ltr" className="font-num text-[var(--text-primary)]">
              {formatMultiProductCurrency(
                calculatedBasket.fixedCosts,
                calcCurrency,
              )}
            </strong>
          </span>
          <span className="text-[var(--text-muted)]">·</span>
          <span>
            {na.summaryProducts}:{' '}
            <strong dir="ltr" className="font-num text-[var(--text-primary)]">
              {calcResults.products.length}
            </strong>
          </span>
          {basketName.trim() && (
            <>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="truncate font-medium text-[var(--text-primary)]">
                {basketName.trim()}
              </span>
            </>
          )}
          {basketDate.trim() && (
            <>
              <span className="text-[var(--text-muted)]">·</span>
              <span dir="ltr" className="font-num text-[var(--text-muted)]">
                {basketDate.trim()}
              </span>
            </>
          )}
        </div>

        {/* Stale Notice when inputs changed after calculation */}
        {isBasketStale && (
          <div className="bp-no-print flex items-center gap-2 rounded-xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-3.5 py-2.5 text-[12.5px] font-medium text-[#B45309] dark:text-[#FBBF24]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{na.valuesChangedNotice}</span>
          </div>
        )}

        {/* Basket Step 2 Tabs (Analysis | Table — Chart tab hidden in Basket mode) */}
        <div
          role="tablist"
          aria-label={na.resultsSectionTitle}
          className="bp-no-print grid grid-cols-2 gap-1 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={basketResultTab === 'analysis'}
            onClick={() =>
              onChangeBasketDraft((prev) => ({
                ...prev,
                basketResultTab: 'analysis',
              }))
            }
            className={`min-h-[40px] rounded-[16px] px-3 text-[13px] font-semibold transition-all ${
              basketResultTab === 'analysis'
                ? 'liquid-glass-chip text-[#B6E21E]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {na.tabAnalysis}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={basketResultTab === 'table'}
            onClick={() =>
              onChangeBasketDraft((prev) => ({
                ...prev,
                basketResultTab: 'table',
              }))
            }
            className={`min-h-[40px] rounded-[16px] px-3 text-[13px] font-semibold transition-all ${
              basketResultTab === 'table'
                ? 'liquid-glass-chip text-[#B6E21E]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {na.tabTable}
          </button>
        </div>

        {basketResultTab === 'analysis' ? (
          <div className="space-y-4">
            {/* 1. Black Main Card on Top */}
            <div className="liquid-glass rounded-[var(--bp-card-radius-sm)] border border-[#B6E21E]/25 bg-[#0B0B0E] p-5 text-white shadow-sm">
              <p className="text-[12px] font-semibold text-white/70">
                {t.kpiTotalUnits}
              </p>
              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
                <div
                  dir="ltr"
                  className="font-num flex flex-wrap items-baseline gap-2 text-[clamp(1.75rem,4.5vw,2.35rem)] font-bold tracking-tight text-[#B6E21E]"
                >
                  <span>
                    {formatMultiProductDecimal(calcResults.bepTotalUnits, 2)}
                  </span>
                  <span className="text-[0.55em] font-semibold text-white/85">
                    (
                    <UnitValue
                      value={formatWholeUnitsCount(calcResults.bepTotalUnitsCeil)}
                      unit={unitWord}
                      language={language}
                      unitClassName="text-[0.85em] font-medium text-white/75"
                    />
                    )
                  </span>
                </div>
                <div className="text-end">
                  <span className="block text-[11px] font-medium text-white/65">
                    {t.kpiTotalSales}
                  </span>
                  <span
                    dir="ltr"
                    className="font-num text-[17px] font-bold text-white"
                  >
                    {formatMultiProductCurrency(
                      calcResults.totalBreakEvenSales,
                      calcCurrency,
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Supporting KPI Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <p className="text-[11.5px] font-semibold text-[var(--text-muted)]">
                  {t.kpiWacm}
                </p>
                <p className="font-num mt-1.5 text-[clamp(1.25rem,3vw,1.6rem)] font-bold tracking-tight text-[var(--text-primary)]">
                  {formatMultiProductCurrency(calcResults.wacm, calcCurrency)}
                </p>
              </div>

              <div className="rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <p className="text-[11.5px] font-semibold text-[var(--text-muted)]">
                  {t.kpiTotalSales}
                </p>
                <p className="font-num mt-1.5 text-[clamp(1.25rem,3vw,1.6rem)] font-bold tracking-tight text-[var(--text-primary)]">
                  {formatMultiProductCurrency(
                    calcResults.totalBreakEvenSales,
                    calcCurrency,
                  )}
                </p>
              </div>
            </div>

            {/* 3. Breakdown Table */}
            {renderProductsBreakdownTable(calcResults, calcCurrency)}

            {/* 4. Short Localized Interpretation */}
            <div className="rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <p className="text-[12px] font-bold text-[var(--text-primary)]">
                {t.interpretationHeading}
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {renderUnitAwareText(interpretationText, language)}
              </p>
            </div>
          </div>
        ) : (
          renderProductsBreakdownTable(calcResults, calcCurrency)
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Screen 1: Single-Column Utility Bar + Basket Input Card */}
      <div className="min-w-0 space-y-4">
        {/* Compact Utility Bar Above Step 1 Card */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onOpenImportModal && (
            <button
              type="button"
              onClick={onOpenImportModal}
              className="me-auto flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-input)]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.85} />
              <span>{na.importBtn}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleClearFields}
            className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.clearBtn}</span>
          </button>
          <button
            type="button"
            onClick={handleSaveBasket}
            className="liquid-glass-chip flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold text-[#B6E21E] transition-opacity hover:opacity-95"
          >
            {savedFeedback ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>{t.savedSuccess}</span>
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                <span>{basketId ? t.updateBtn : t.saveBtn}</span>
              </>
            )}
          </button>
        </div>

        {/* STEP 1 — Basket Input Card */}
        <section
          ref={step1CardRef}
          onKeyDown={handleStep1KeyDown}
          className="space-y-4 rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
        >
        {modeTabsSlot}

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Layers
              className="h-4 w-4 shrink-0 text-[var(--accent-lime)]"
              strokeWidth={2}
            />
            <h2 className="text-[15px] font-bold tracking-tight text-[var(--text-primary)]">
              {t.title}
            </h2>
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-muted)]">
            {t.subtitle}
          </p>
        </div>

        {/* Name, Date, Total Fixed Costs & Currency */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2">
            <label
              htmlFor="mp-basket-name"
              className="block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {t.basketNameLabel}
            </label>
            <input
              id="mp-basket-name"
              type="text"
              maxLength={140}
              value={basketName}
              onChange={(e) =>
                onChangeBasketDraft((prev) => ({
                  ...prev,
                  basketName: e.target.value.slice(0, 140),
                }))
              }
              placeholder={t.basketNamePlaceholder}
              className="mt-0.5 min-h-[38px] w-full bg-transparent text-start text-[14px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>

          <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2">
            <label
              htmlFor="mp-basket-date"
              className="block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {t.dateLabel}
            </label>
            <input
              id="mp-basket-date"
              type="date"
              value={basketDate}
              onChange={(e) =>
                onChangeBasketDraft((prev) => ({
                  ...prev,
                  basketDate: e.target.value.slice(0, 32),
                }))
              }
              className="font-num mt-0.5 min-h-[38px] w-full bg-transparent text-[14px] font-medium text-[var(--text-primary)] focus:outline-none"
            />
          </div>

          <div
            className={`rounded-xl border px-3 py-2 sm:col-span-2 ${
              validation.hasNegativeFc
                ? 'border-[var(--semantic-loss)] bg-[var(--semantic-loss-soft)]'
                : 'border-transparent bg-[var(--bg-input)]'
            }`}
          >
            <label
              htmlFor="mp-fixed-costs"
              className="block text-[11px] font-medium text-[var(--text-muted)]"
            >
              {t.fixedCostsLabel} ({currSymbol})
            </label>
            <div className="mt-0.5 flex items-center gap-2">
              <input
                id="mp-fixed-costs"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={fcRaw}
                onChange={(e) => handleFcChange(e.target.value)}
                placeholder={t.fixedCostsPlaceholder}
                className="font-num min-h-[38px] w-full min-w-0 bg-transparent text-[16px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <span className="font-num shrink-0 text-[12px] font-semibold text-[var(--text-muted)]">
                {currSymbol}
              </span>
            </div>
            {validation.hasNegativeFc && (
              <p className="mt-1 text-[11px] font-medium text-[var(--semantic-loss)]">
                {t.errNegative}
              </p>
            )}
          </div>
        </div>

        {/* Currency Selector (EGP default) */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-[var(--text-muted)]">
            {t.currencyLabel}
          </span>
          <div className="grid grid-cols-6 gap-1 rounded-[20px] bg-[var(--bg-input)] p-1">
            {CURRENCY_CODES.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() =>
                  onChangeBasketDraft((prev) => ({
                    ...prev,
                    basketCurrency: code,
                  }))
                }
                className={`font-num min-h-[34px] rounded-[16px] px-0.5 text-[clamp(0.625rem,2.4vw,0.75rem)] font-semibold transition-colors ${
                  basketCurrency === code
                    ? 'liquid-glass-chip text-[#B6E21E]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {code}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Product List Section */}
        <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14.5px] font-bold text-[var(--text-primary)]">
                {t.productsHeading}
              </h3>
              <p className="mt-0.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                {t.mixUnitHelper}
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddProduct}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-[12px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-lime)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent-lime)]" />
              <span>{t.addProduct}</span>
            </button>
          </div>

          {/* Desktop Table (when Step 1 card is wide enough >= 560px) */}
          <div
            className={`${
              step1CardWidth > 0
                ? isCompactStep1Inputs
                  ? 'hidden'
                  : 'block'
                : 'hidden md:block'
            } overflow-x-auto rounded-2xl border border-[var(--border-hairline)]`}
          >
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-input)] text-[11px] font-semibold text-[var(--text-secondary)]">
                  <th className="w-8 px-2 py-2.5 text-center">#</th>
                  <th className="px-2 py-2.5 text-start">{t.colProductName}</th>
                  <th className="w-[104px] px-2 py-2.5 text-start">
                    {t.colSellingPrice} ({currSymbol})
                  </th>
                  <th className="w-[104px] px-2 py-2.5 text-start">
                    {t.colVariableCost} ({currSymbol})
                  </th>
                  <th className="w-[94px] px-2 py-2.5 text-start">
                    <div>{t.colMixPct}</div>
                    <div className="mt-0.5 text-[9.5px] font-normal text-[var(--text-muted)]">
                      {t.mixUnitHelper}
                    </div>
                  </th>
                  <th className="w-[100px] px-2 py-2.5 text-start">
                    {t.colUnitCm} ({currSymbol})
                  </th>
                  <th className="w-10 px-1 py-2.5 text-center" />
                </tr>
              </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[13px]">
              {products.map((row, idx) => {
                const rv = validation.rows[idx];
                const cmValue = rv?.unitCm;
                const hasRowError = Boolean(
                  rv && (rv.hasInvalidMargin || rv.hasNegative),
                );
                return (
                  <tr
                    key={row.id}
                    className={
                      hasRowError
                        ? 'bg-[var(--semantic-loss-soft)]/50'
                        : 'bg-[var(--bg-surface)]'
                    }
                  >
                    <td className="font-num px-3 py-2.5 text-center text-[12px] font-semibold text-[var(--text-muted)]">
                      {idx + 1}
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="text"
                        maxLength={120}
                        value={row.name}
                        onChange={(e) =>
                          handleRowNameChange(row.id, e.target.value)
                        }
                        placeholder={t.productNamePlaceholder}
                        className="min-h-[38px] w-full rounded-xl border border-transparent bg-[var(--bg-input)] px-2.5 text-start text-[13px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={getNumericDisplayValue(row, 'sellingPrice')}
                        onChange={(e) =>
                          handleRowNumericChange(
                            row.id,
                            'sellingPrice',
                            e.target.value,
                          )
                        }
                        placeholder={t.numericPlaceholder}
                        className="font-num min-h-[38px] w-full rounded-xl border border-transparent bg-[var(--bg-input)] px-2.5 text-[13px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={getNumericDisplayValue(row, 'variableCost')}
                        onChange={(e) =>
                          handleRowNumericChange(
                            row.id,
                            'variableCost',
                            e.target.value,
                          )
                        }
                        placeholder={t.numericPlaceholder}
                        className="font-num min-h-[38px] w-full rounded-xl border border-transparent bg-[var(--bg-input)] px-2.5 text-[13px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={getNumericDisplayValue(row, 'mixPct')}
                        onChange={(e) =>
                          handleRowNumericChange(
                            row.id,
                            'mixPct',
                            e.target.value,
                          )
                        }
                        placeholder={t.mixPlaceholder}
                        className="font-num min-h-[38px] w-full rounded-xl border border-transparent bg-[var(--bg-input)] px-2.5 text-[13px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                      />
                    </td>
                    <td className="px-3 py-2 align-middle">
                      <div className="font-num text-[13px] font-bold">
                        {cmValue !== null ? (
                          <span
                            className={
                              cmValue > 0
                                ? 'text-[var(--semantic-profit)]'
                                : 'text-[var(--semantic-loss)]'
                            }
                          >
                            {formatMultiProductCurrency(
                              cmValue,
                              basketCurrency,
                            )}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </div>
                      {rv?.hasInvalidMargin && (
                        <p className="mt-0.5 text-[10.5px] font-semibold text-[var(--semantic-loss)]">
                          {t.errPriceAboveVc}
                        </p>
                      )}
                      {!rv?.hasInvalidMargin && rv?.hasNegative && (
                        <p className="mt-0.5 text-[10.5px] font-semibold text-[var(--semantic-loss)]">
                          {t.errNegative}
                        </p>
                      )}
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button
                        type="button"
                        disabled={products.length <= 2}
                        onClick={() => handleRemoveProduct(row.id)}
                        aria-label={t.removeProduct}
                        title={t.removeProduct}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--semantic-loss-soft)] hover:text-[var(--semantic-loss)] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--text-muted)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Compact Product Cards (Phones & narrow 42% input column < 560px) */}
        <div
          className={`space-y-3 ${
            step1CardWidth > 0
              ? isCompactStep1Inputs
                ? 'block'
                : 'hidden'
              : 'md:hidden'
          }`}
        >
          {products.map((row, idx) => {
            const rv = validation.rows[idx];
            const cmValue = rv?.unitCm;
            const hasRowError = Boolean(
              rv && (rv.hasInvalidMargin || rv.hasNegative),
            );
            return (
              <div
                key={row.id}
                className={`space-y-2.5 rounded-2xl border p-3 ${
                  hasRowError
                    ? 'border-[var(--semantic-loss)] bg-[var(--semantic-loss-soft)]/40'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-input)]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-num text-[11.5px] font-bold text-[var(--text-muted)]">
                    #{idx + 1}
                  </span>
                  {products.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveProduct(row.id)}
                      aria-label={t.removeProduct}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--semantic-loss-soft)] hover:text-[var(--semantic-loss)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                    {t.colProductName}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={row.name}
                    onChange={(e) => handleRowNameChange(row.id, e.target.value)}
                    placeholder={t.productNamePlaceholder}
                    className="min-h-[40px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-start text-[14px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      {t.colSellingPrice}
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={getNumericDisplayValue(row, 'sellingPrice')}
                      onChange={(e) =>
                        handleRowNumericChange(
                          row.id,
                          'sellingPrice',
                          e.target.value,
                        )
                      }
                      placeholder={t.numericPlaceholder}
                      className="font-num min-h-[40px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[14px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      {t.colVariableCost}
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={getNumericDisplayValue(row, 'variableCost')}
                      onChange={(e) =>
                        handleRowNumericChange(
                          row.id,
                          'variableCost',
                          e.target.value,
                        )
                      }
                      placeholder={t.numericPlaceholder}
                      className="font-num min-h-[40px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[14px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      {t.colMixPct}
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      value={getNumericDisplayValue(row, 'mixPct')}
                      onChange={(e) =>
                        handleRowNumericChange(row.id, 'mixPct', e.target.value)
                      }
                      placeholder={t.mixPlaceholder}
                      className="font-num min-h-[40px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[14px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lime)] focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-col justify-end">
                    <span className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                      {t.colUnitCm}
                    </span>
                    <div className="font-num flex min-h-[40px] items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[13px] font-bold">
                      {cmValue !== null ? (
                        <span
                          className={
                            cmValue > 0
                              ? 'text-[var(--semantic-profit)]'
                              : 'text-[var(--semantic-loss)]'
                          }
                        >
                          {formatMultiProductCurrency(cmValue, basketCurrency)}
                        </span>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </div>
                  </div>
                </div>

                {rv?.hasInvalidMargin && (
                  <p className="text-[11.5px] font-semibold text-[var(--semantic-loss)]">
                    {t.errPriceAboveVc}
                  </p>
                )}
                {!rv?.hasInvalidMargin && rv?.hasNegative && (
                  <p className="text-[11.5px] font-semibold text-[var(--semantic-loss)]">
                    {t.errNegative}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Always-visible Live Mix Total + "Distribute remainder" Control */}
        <div
          className={`flex flex-col gap-3 rounded-2xl border p-3.5 sm:flex-row sm:items-center sm:justify-between ${
            validation.mixTotalValid
              ? 'border-[#22C55E]/40 bg-[#22C55E]/10'
              : 'border-[#F59E0B]/50 bg-[#F59E0B]/10'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {validation.mixTotalValid ? (
              <p className="text-[13px] font-bold text-[#16A34A] dark:text-[#4ADE80]">
                {t.mixReadyTag}
              </p>
            ) : (
              <>
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-[13px] font-bold text-[var(--text-primary)]">
                    <span>
                      {t.mixTotalLabel}:{' '}
                      <span className="font-num">{formattedMixTotal}%</span>
                    </span>
                  </div>
                  <p className="text-[12px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                    {t.mixWarningPrefix}{' '}
                    <span className="font-num font-bold">
                      {formattedMixTotal}%
                    </span>
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.distributeTargetLabel}
              value={effectiveDistributeTargetId}
              onChange={(e) =>
                onChangeBasketDraft((prev) => ({
                  ...prev,
                  distributeTargetId: e.target.value,
                }))
              }
              className="min-h-[38px] max-w-[180px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] focus:border-[var(--accent-lime)] focus:outline-none"
            >
              {products.map((row, idx) => (
                <option key={row.id} value={row.id}>
                  {row.name.trim() || `#${idx + 1}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleDistributeRemainder}
              className="liquid-glass-chip min-h-[38px] rounded-xl px-3.5 text-[12px] font-semibold text-[#B6E21E] transition-opacity hover:opacity-95"
            >
              {t.distributeBtn}
            </button>
          </div>
        </div>
        </div>

        {/* Integrity Error or Blocked State Notice inside Step 1 Card */}
        {evaluation.status === 'integrity_failed' && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--semantic-loss)] bg-[var(--semantic-loss-soft)] p-3.5 text-[12.5px] font-medium text-[var(--semantic-loss)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t.integrityWarn}</span>
          </div>
        )}

        {evaluation.status === 'blocked' && (
          <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)]/40 px-3.5 py-2.5 text-center text-[12px] font-medium text-[var(--text-muted)]">
            {validation.blockingCode === 'non_positive_wacm'
              ? t.wacmZeroWarn
              : t.blockedHint}
          </div>
        )}

        {/* Primary CTA Button: Disabled until basket inputs are valid */}
        <button
          type="button"
          disabled={!canCalculate}
          onClick={handleCalculateBasket}
          className="liquid-glass-chip flex min-h-[50px] w-full items-center justify-center rounded-2xl px-6 text-[15px] font-bold tracking-tight text-[#B6E21E] transition-all hover:opacity-95 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
        >
          {na.calculate}
        </button>
        </section>
      </div>

      {/* Standalone Saved Basket Analyses List (Screen 1) */}
      <section className="space-y-3 rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
            {t.savedListTitle}
          </h3>
          <span className="font-num rounded-lg bg-[var(--bg-input)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--text-muted)]">
            {savedAnalyses.length}
          </span>
        </div>

        {savedAnalyses.length === 0 ? (
          <p className="rounded-xl bg-[var(--bg-input)] px-3.5 py-3 text-[12.5px] text-[var(--text-muted)]">
            {t.savedListEmpty}
          </p>
        ) : (
          <div className="space-y-2">
            {savedAnalyses.map((item) => {
              const isRenaming = renamingId === item.id;
              const isActive = basketId === item.id;
              return (
                <div
                  key={item.id}
                  className={`flex flex-col gap-2.5 rounded-2xl border p-3 sm:flex-row sm:items-center sm:justify-between ${
                    isActive
                      ? 'border-[var(--accent-lime)] bg-[var(--bg-input)]/80'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-input)]/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {isRenaming ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          maxLength={140}
                          value={renameDraft}
                          onChange={(e) =>
                            setRenameDraft(e.target.value.slice(0, 140))
                          }
                          className="min-h-[36px] flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[13px] font-semibold text-[var(--text-primary)] focus:border-[var(--accent-lime)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleCommitRename(item)}
                          className="liquid-glass-chip min-h-[34px] rounded-lg px-2.5 text-[11.5px] font-semibold text-[#B6E21E]"
                        >
                          {t.saveRename}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(null);
                            setRenameDraft('');
                          }}
                          className="flex min-h-[34px] items-center rounded-lg border border-[var(--border-hairline)] px-2 text-[11.5px] text-[var(--text-muted)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[13.5px] font-bold text-[var(--text-primary)]">
                            {item.name || t.defaultBasketName}
                          </span>
                          <span className="font-num rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-muted)]">
                            {item.currency}
                          </span>
                          {item.date && (
                            <span className="font-num text-[11px] text-[var(--text-muted)]">
                              {item.date}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-secondary)]">
                          <span className="font-num">
                            {item.products.length} {t.productsCountTag}
                          </span>
                          {item.results && (
                            <>
                              <span dir="ltr" className="font-num font-semibold">
                                BEP:{' '}
                                {formatMultiProductDecimal(
                                  item.results.bepTotalUnits,
                                  2,
                                )}{' '}
                                (
                                <UnitValue
                                  value={formatWholeUnitsCount(
                                    item.results.bepTotalUnitsCeil,
                                  )}
                                  unit={unitWord}
                                  language={language}
                                />
                                )
                              </span>
                              <span className="font-num font-semibold">
                                {formatMultiProductCurrency(
                                  item.results.totalBreakEvenSales,
                                  item.currency,
                                )}
                              </span>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {!isRenaming && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenSaved(item)}
                        className="flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-lime)]"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>{t.openAction}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartRename(item)}
                        aria-label={t.renameAction}
                        title={t.renameAction}
                        className="flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t.renameAction}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateSaved(item)}
                        aria-label={t.duplicateAction}
                        title={t.duplicateAction}
                        className="flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <CopyPlus className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">
                          {t.duplicateAction}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSaved(item.id)}
                        aria-label={t.deleteAction}
                        title={t.deleteAction}
                        className="flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] font-medium text-[var(--semantic-loss)] hover:bg-[var(--semantic-loss-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t.deleteAction}</span>
                      </button>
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
