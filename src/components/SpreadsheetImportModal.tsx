import {
  ArrowLeft,
  Camera,
  Check,
  ClipboardPaste,
  FileArchive,
  FileSpreadsheet,
  FolderSearch,
  Image as ImageIcon,
  Layers,
  Loader2,
  Search,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MultiProductRowInput,
  SavedAnalysis,
  SavedMultiProductAnalysis,
} from '../engines/analysisTypes';
import { normalizeAnalysisRecord } from '../engines/evaluateAnalysis';
import { cloneMultiProductRows } from '../engines/multiProductBreakeven';
import { COPY, createEmptyDraft } from '../i18n/translations';
import {
  BreakPointJsonBackup,
  parseAndValidateJsonBackup,
} from '../utils/backupJson';
import { CurrencyCode, Language, formatNumber } from '../utils/formatters';
import {
  BasketColumnMapping,
  ColumnMapping,
  ParsedSheetData,
  buildAnalysisFromMappedRow,
  buildBasketProductsFromSheet,
  detectBasketFixedCosts,
  detectKeyValueImport,
  guessBasketColumnMapping,
  guessColumnMapping,
  parseNumericCell,
  parsePastedSpreadsheet,
  readSpreadsheetFile,
  validateUploadFile,
} from '../utils/spreadsheetParser';

export interface ImportedBasketFormPayload {
  name?: string;
  date?: string;
  currency?: CurrencyCode;
  fixedCosts: number | null;
  products: MultiProductRowInput[];
}

interface SpreadsheetImportModalProps {
  open: boolean;
  language: Language;
  currency: CurrencyCode;
  targetMode?: 'single' | 'basket';
  excludeSavedAnalyses?: boolean;
  savedAnalyses?: SavedAnalysis[];
  savedBaskets?: SavedMultiProductAnalysis[];
  onClose: () => void;
  onLoadSingle: (analysis: SavedAnalysis) => void;
  onImportBatch: (items: SavedAnalysis[]) => void;
  onLoadBasket?: (payload: ImportedBasketFormPayload) => void;
  onRestoreJsonBackup?: (backup: BreakPointJsonBackup) => void;
}

type ImportSourceId = 'menu' | 'file' | 'paste' | 'saved' | 'image_pdf' | 'json';

interface ExtractedImportProposal {
  foundAny: boolean;
  detectedKind: 'single' | 'basket';
  title: string;
  currency: CurrencyCode | null;
  fixedCosts: number | null;
  sellingPricePerUnit: number | null;
  variableCostPerUnit: number | null;
  expectedUnitsToSell: number | null;
  expectedMonthlyUnits: number | null;
  targetProfit: number | null;
  products: {
    name: string;
    sellingPrice: number | null;
    variableCost: number | null;
    mixPct: number | null;
  }[];
  summaryNote: string;
}

const EMPTY_SINGLE_MAPPING: ColumnMapping = {
  titleCol: null,
  periodDateCol: null,
  fixedCol: null,
  variableCol: null,
  priceCol: null,
  unitsCol: null,
  monthlyUnitsCol: null,
  targetProfitCol: null,
};

const EMPTY_BASKET_MAPPING: BasketColumnMapping = {
  nameCol: null,
  priceCol: null,
  variableCol: null,
  mixPctCol: null,
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function inferImagePdfMime(file: File): string | null {
  const mime = (file.type || '').toLowerCase();
  if (
    mime === 'image/jpeg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    mime === 'application/pdf'
  ) {
    return mime;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return null;
}

export function SpreadsheetImportModal({
  open,
  language,
  currency,
  targetMode = 'single',
  excludeSavedAnalyses = false,
  savedAnalyses = [],
  savedBaskets = [],
  onClose,
  onLoadSingle,
  onImportBatch,
  onLoadBasket,
  onRestoreJsonBackup,
}: SpreadsheetImportModalProps) {
  const t = COPY[language].importer;
  const c = COPY[language].common;

  const fileRef = useRef<HTMLInputElement | null>(null);
  const imagePdfRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const jsonFileRef = useRef<HTMLInputElement | null>(null);

  const [activeSource, setActiveSource] = useState<ImportSourceId>('menu');
  const [importKind, setImportKind] = useState<'single' | 'basket'>(targetMode);
  const [pasteText, setPasteText] = useState('');
  const [sourceName, setSourceName] = useState<string>(t.importedSheetName);
  const [sheets, setSheets] = useState<ParsedSheetData[]>([]);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [hasHeaderRow, setHasHeaderRow] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_SINGLE_MAPPING);
  const [basketMapping, setBasketMapping] =
    useState<BasketColumnMapping>(EMPTY_BASKET_MAPPING);
  const [basketFcInput, setBasketFcInput] = useState<string>('');
  const [selectedRowIdx, setSelectedRowIdx] = useState(0);
  const [savedSearch, setSavedSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Image / PDF extraction state
  const [extracting, setExtracting] = useState(false);
  const [extractedProposal, setExtractedProposal] =
    useState<ExtractedImportProposal | null>(null);

  // JSON backup restore preview state
  const [parsedJsonBackup, setParsedJsonBackup] =
    useState<BreakPointJsonBackup | null>(null);
  const [jsonFileName, setJsonFileName] = useState<string>('');

  // Reset modal internal state cleanly every time dialog opens
  useEffect(() => {
    if (!open) return;
    setActiveSource('menu');
    setImportKind(targetMode);
    setPasteText('');
    setSourceName(t.importedSheetName);
    setSheets([]);
    setSelectedSheetIdx(0);
    setHasHeaderRow(true);
    setMapping(EMPTY_SINGLE_MAPPING);
    setBasketMapping(EMPTY_BASKET_MAPPING);
    setBasketFcInput('');
    setSelectedRowIdx(0);
    setSavedSearch('');
    setErrorMsg(null);
    setExtracting(false);
    setExtractedProposal(null);
    setParsedJsonBackup(null);
    setJsonFileName('');
  }, [open, targetMode, t.importedSheetName]);

  const activeSheet = sheets[selectedSheetIdx] ?? null;

  const headers = useMemo(() => {
    if (!activeSheet || activeSheet.rows.length === 0) return [];
    const colCount = activeSheet.rows[0].length;
    if (hasHeaderRow) {
      return activeSheet.rows[0].map((h, i) => h || `${t.columnPrefix} ${i + 1}`);
    }
    return Array.from({ length: colCount }, (_, i) => `${t.columnPrefix} ${i + 1}`);
  }, [activeSheet, hasHeaderRow, t.columnPrefix]);

  const dataRows = useMemo(() => {
    if (!activeSheet) return [];
    return hasHeaderRow ? activeSheet.rows.slice(1) : activeSheet.rows;
  }, [activeSheet, hasHeaderRow]);

  const detectedKeyValue = useMemo(() => {
    if (!activeSheet) return null;
    return detectKeyValueImport(activeSheet.rows, activeSheet.name);
  }, [activeSheet]);

  const savedEntries = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    const singleItems = savedAnalyses.map((item) => ({
      key: `single:${item.id}`,
      kind: 'single' as const,
      title: item.title.trim() || item.periodName.trim() || c.untitledAnalysis,
      dateText: item.periodDate || (item.updatedAt || item.createdAt || '').slice(0, 10),
      sortTs: Date.parse(item.updatedAt || item.createdAt || '') || 0,
      currency: item.currency || currency,
      item,
    }));
    const basketItems = savedBaskets.map((item) => ({
      key: `basket:${item.id}`,
      kind: 'basket' as const,
      title: item.name.trim() || COPY[language].multiProduct.defaultBasketName,
      dateText: item.date || (item.updatedAt || item.createdAt || '').slice(0, 10),
      sortTs: Date.parse(item.updatedAt || item.createdAt || '') || 0,
      currency: item.currency || currency,
      item,
    }));

    return [...singleItems, ...basketItems]
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.title.toLowerCase().includes(q) ||
          entry.dateText.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.sortTs - a.sortTs);
  }, [savedAnalyses, savedBaskets, savedSearch, c.untitledAnalysis, currency, language]);

  if (!open) return null;

  const validateFileError = (
    file: File,
    exts: string[],
    mimePrefixes: string[] = [],
  ): boolean => {
    const check = validateUploadFile(file, exts, mimePrefixes);
    if (check === 'empty') {
      setErrorMsg(t.errEmptyFile);
      return false;
    }
    if (check === 'too_large') {
      setErrorMsg(t.errFileTooLarge);
      return false;
    }
    if (check === 'invalid_type') {
      setErrorMsg(t.errInvalidFileType);
      return false;
    }
    return true;
  };

  const applyParsedSheets = (
    parsed: ParsedSheetData[],
    name: string,
    preferredKind: 'single' | 'basket' = importKind,
  ) => {
    if (parsed.length === 0) {
      setErrorMsg(t.errParse);
      return;
    }
    setErrorMsg(null);
    setSourceName(name);
    setSheets(parsed);

    // If workbook contains BreakPoint's exported "Basket Products" sheet, select it automatically
    const basketSheetIdx = parsed.findIndex((s) => {
      const lower = s.name.toLowerCase();
      return lower.includes('basket') || lower.includes('product');
    });
    const nextIdx =
      preferredKind === 'basket' && basketSheetIdx >= 0 ? basketSheetIdx : 0;

    setSelectedSheetIdx(nextIdx);
    setSelectedRowIdx(0);
    const chosenHeaders = parsed[nextIdx]?.rows[0] ?? [];
    setMapping(guessColumnMapping(chosenHeaders));
    setBasketMapping(guessBasketColumnMapping(chosenHeaders));

    const detectedFc = detectBasketFixedCosts(parsed);
    setBasketFcInput(detectedFc !== null ? String(detectedFc) : '');
  };

  const handleSpreadsheetOrExportFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setErrorMsg(null);

    if (
      !validateFileError(
        file,
        ['.xls', '.xlsx', '.csv', '.json'],
        [
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'text/csv',
          'application/json',
        ],
      )
    ) {
      return;
    }

    // If user uploaded an exported .json backup via Option (a), validate and show backup restore card
    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const text = await file.text();
        const res = parseAndValidateJsonBackup(text);
        if (!res.ok) {
          setErrorMsg(res.reason === 'empty' ? t.errEmptyFile : t.errInvalidJson);
          return;
        }
        setParsedJsonBackup(res.backup);
        setJsonFileName(file.name);
        setActiveSource('json');
      } catch {
        setErrorMsg(t.errInvalidJson);
      }
      return;
    }

    try {
      const parsed = await readSpreadsheetFile(file);
      applyParsedSheets(
        parsed,
        file.name.replace(/\.(xlsx?|csv)$/i, ''),
        importKind,
      );
    } catch {
      setErrorMsg(t.errParse);
    }
  };

  const handleParsePaste = () => {
    setErrorMsg(null);
    const rows = parsePastedSpreadsheet(pasteText);
    if (rows.length === 0) {
      setErrorMsg(t.errParse);
      return;
    }
    applyParsedSheets(
      [{ name: t.pastedSheetName, rows }],
      t.pastedAnalysisName,
      importKind,
    );
  };

  const handleSheetChange = (idx: number) => {
    setSelectedSheetIdx(idx);
    setSelectedRowIdx(0);
    const next = sheets[idx];
    if (next && next.rows[0]) {
      setMapping(guessColumnMapping(next.rows[0]));
      setBasketMapping(guessBasketColumnMapping(next.rows[0]));
    }
  };

  const handleLoadKeyValue = () => {
    if (!detectedKeyValue) return;
    const units =
      detectedKeyValue.expectedUnitsToSell ??
      detectedKeyValue.expectedMonthlyUnits ??
      null;
    const analysisTab =
      units !== null && units > 0 ? 'sales_evaluation' : 'required_units';
    const base = createEmptyDraft(language, currency, analysisTab);
    onLoadSingle({
      ...base,
      title: sourceName,
      periodName: sourceName,
      modelType: 'breakeven',
      analysisTab,
      useItemizedFixed: false,
      useItemizedVariable: false,
      fixedCosts: detectedKeyValue.fixedCosts ?? null,
      variableCostPerUnit: detectedKeyValue.variableCostPerUnit ?? null,
      fixedCostItems: [],
      variableCostItems: [],
      sellingPricePerUnit: detectedKeyValue.sellingPricePerUnit ?? null,
      expectedUnitsToSell: units,
      expectedMonthlyUnits: units,
      targetProfit: detectedKeyValue.targetProfit ?? null,
      tableStart: detectedKeyValue.tableStart ?? 0,
      tableStep: detectedKeyValue.tableStep ?? null,
    });
    onClose();
  };

  const hasRequiredMapped =
    mapping.fixedCol !== null ||
    mapping.variableCol !== null ||
    mapping.priceCol !== null ||
    mapping.unitsCol !== null;

  const hasBasketMapped =
    basketMapping.nameCol !== null ||
    basketMapping.priceCol !== null ||
    basketMapping.variableCol !== null ||
    basketMapping.mixPctCol !== null;

  const handleLoadSelectedRow = () => {
    if (!hasRequiredMapped) {
      setErrorMsg(t.errNeedMapping);
      return;
    }
    const row = dataRows[selectedRowIdx];
    if (!row) {
      setErrorMsg(t.errParse);
      return;
    }
    const built = buildAnalysisFromMappedRow(
      row,
      mapping,
      sourceName,
      language,
      currency,
      selectedRowIdx,
    );
    if (!built) {
      setErrorMsg(t.errNeedMapping);
      return;
    }
    onLoadSingle(built);
    onClose();
  };

  const handleImportAllRows = () => {
    if (!hasRequiredMapped) {
      setErrorMsg(t.errNeedMapping);
      return;
    }
    const items: SavedAnalysis[] = [];
    dataRows.forEach((row, idx) => {
      const built = buildAnalysisFromMappedRow(
        row,
        mapping,
        sourceName,
        language,
        currency,
        idx,
      );
      if (built) items.push(built);
    });
    if (items.length === 0) {
      setErrorMsg(t.errNeedMapping);
      return;
    }
    onImportBatch(items);
    onClose();
  };

  const handleApplyBasketMapping = () => {
    if (!onLoadBasket) return;
    if (!hasBasketMapped) {
      setErrorMsg(t.errNeedBasketMapping);
      return;
    }
    const parsedFc = parseNumericCell(basketFcInput);
    const products = buildBasketProductsFromSheet(dataRows, basketMapping);
    onLoadBasket({
      name: sourceName,
      currency,
      fixedCosts: parsedFc !== null && parsedFc >= 0 ? parsedFc : null,
      products,
    });
    onClose();
  };

  const handlePickSavedSingle = (source: SavedAnalysis) => {
    const now = new Date().toISOString();
    const norm = normalizeAnalysisRecord(source);
    const copySuffix = COPY[language].analyses.copySuffix;
    const baseTitle = norm.title.trim() || norm.periodName.trim();
    const cloned: SavedAnalysis = {
      ...norm,
      id: `bp-copy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      modelType: 'breakeven',
      title: baseTitle ? `${baseTitle} (${copySuffix})` : '',
      periodName: norm.periodName.trim()
        ? `${norm.periodName.trim()} (${copySuffix})`
        : '',
      fixedCostItems: norm.fixedCostItems.map((row, idx) => ({
        ...row,
        id: `fc-copy-${Date.now()}-${idx}`,
      })),
      variableCostItems: norm.variableCostItems.map((row, idx) => ({
        ...row,
        id: `vc-copy-${Date.now()}-${idx}`,
      })),
      createdAt: now,
      updatedAt: now,
    };
    onLoadSingle(cloned);
    onClose();
  };

  const handlePickSavedBasket = (source: SavedMultiProductAnalysis) => {
    if (!onLoadBasket) return;
    const copySuffix = COPY[language].analyses.copySuffix;
    onLoadBasket({
      name: source.name.trim()
        ? `${source.name.trim()} (${copySuffix})`.slice(0, 140)
        : '',
      date: source.date || '',
      currency: source.currency || currency,
      fixedCosts: source.fixedCosts ?? null,
      products: cloneMultiProductRows(source.products),
    });
    onClose();
  };

  const handleImageOrPdfSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setErrorMsg(null);
    setExtractedProposal(null);

    if (
      !validateFileError(
        file,
        ['.jpg', '.jpeg', '.png', '.webp', '.pdf'],
        ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
      )
    ) {
      return;
    }

    const mime = inferImagePdfMime(file);
    if (!mime) {
      setErrorMsg(t.errInvalidFileType);
      return;
    }

    setExtracting(true);
    try {
      const dataBase64 = await readFileAsBase64(file);
      const res = await fetch('/api/ai/extract-import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          file: {
            name: file.name,
            mimeType: mime,
            dataBase64,
          },
          language,
          targetMode,
        }),
      });
      const data = (await res.json()) as ExtractedImportProposal & {
        message?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.message || t.errParse);
        return;
      }
      if (!data.foundAny) {
        setErrorMsg(t.errNoNumbersFound);
        return;
      }
      setExtractedProposal(data);
    } catch {
      setErrorMsg(t.errParse);
    } finally {
      setExtracting(false);
    }
  };

  const handleUseExtractedProposal = () => {
    if (!extractedProposal) return;
    const chosenCurrency = extractedProposal.currency || currency;
    if (
      extractedProposal.detectedKind === 'basket' &&
      extractedProposal.products.length > 0 &&
      onLoadBasket
    ) {
      const seed = Date.now();
      const rows: MultiProductRowInput[] = extractedProposal.products.map(
        (p, idx) => ({
          id: `mp-ocr-${seed}-${idx + 1}`,
          name: p.name,
          sellingPrice: p.sellingPrice,
          variableCost: p.variableCost,
          mixPct: p.mixPct,
        }),
      );
      while (rows.length < 2) {
        rows.push({
          id: `mp-ocr-${seed}-pad-${rows.length + 1}`,
          name: '',
          sellingPrice: null,
          variableCost: null,
          mixPct: null,
        });
      }
      onLoadBasket({
        name: extractedProposal.title,
        currency: chosenCurrency,
        fixedCosts: extractedProposal.fixedCosts,
        products: rows,
      });
      onClose();
      return;
    }

    const units =
      extractedProposal.expectedUnitsToSell ??
      extractedProposal.expectedMonthlyUnits ??
      null;
    const tab =
      units !== null && units > 0 ? 'sales_evaluation' : 'required_units';
    const base = createEmptyDraft(language, chosenCurrency, tab);
    onLoadSingle({
      ...base,
      title: extractedProposal.title,
      periodName: extractedProposal.title,
      fixedCosts: extractedProposal.fixedCosts,
      sellingPricePerUnit: extractedProposal.sellingPricePerUnit,
      variableCostPerUnit: extractedProposal.variableCostPerUnit,
      expectedUnitsToSell: units,
      expectedMonthlyUnits:
        extractedProposal.expectedMonthlyUnits ?? units,
      targetProfit: extractedProposal.targetProfit,
    });
    onClose();
  };

  const handleJsonFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setErrorMsg(null);
    setParsedJsonBackup(null);

    if (!validateFileError(file, ['.json'], ['application/json'])) {
      return;
    }

    try {
      const text = await file.text();
      const res = parseAndValidateJsonBackup(text);
      if (!res.ok) {
        setErrorMsg(res.reason === 'empty' ? t.errEmptyFile : t.errInvalidJson);
        return;
      }
      setParsedJsonBackup(res.backup);
      setJsonFileName(file.name);
    } catch {
      setErrorMsg(t.errInvalidJson);
    }
  };

  const handleConfirmRestoreJson = () => {
    if (!parsedJsonBackup || !onRestoreJsonBackup) return;
    onRestoreJsonBackup(parsedJsonBackup);
    onClose();
  };

  const mappingFields: { key: keyof ColumnMapping; label: string }[] = [
    { key: 'titleCol', label: t.colTitle },
    { key: 'periodDateCol', label: t.colPeriodDate },
    { key: 'fixedCol', label: t.colFixed },
    { key: 'variableCol', label: t.colVariable },
    { key: 'priceCol', label: t.colPrice },
    { key: 'unitsCol', label: t.colUnits },
    { key: 'monthlyUnitsCol', label: t.colMonthlyUnits },
    { key: 'targetProfitCol', label: t.colTargetProfit },
  ];

  const basketMappingFields: {
    key: keyof BasketColumnMapping;
    label: string;
  }[] = [
    { key: 'nameCol', label: t.basketNameCol },
    { key: 'priceCol', label: t.basketPriceCol },
    { key: 'variableCol', label: t.basketVarCol },
    { key: 'mixPctCol', label: t.basketMixCol },
  ];

  // Exact ordered option cards (a, b, c, d, e) — hiding (c) inside Scenarios
  const optionCards: {
    id: Exclude<ImportSourceId, 'menu'>;
    icon: React.ReactNode;
    title: string;
    desc: string;
  }[] = [
    {
      id: 'file',
      icon: <Upload className="h-5 w-5" />,
      title: t.cardFileTitle,
      desc: t.cardFileDesc,
    },
    {
      id: 'paste',
      icon: <ClipboardPaste className="h-5 w-5" />,
      title: t.cardPasteTitle,
      desc: t.cardPasteDesc,
    },
    ...(!excludeSavedAnalyses
      ? [
          {
            id: 'saved' as const,
            icon: <FolderSearch className="h-5 w-5" />,
            title: t.cardSavedTitle,
            desc: t.cardSavedDesc,
          },
        ]
      : []),
    {
      id: 'image_pdf',
      icon: <ImageIcon className="h-5 w-5" />,
      title: t.cardImagePdfTitle,
      desc: t.cardImagePdfDesc,
    },
    {
      id: 'json',
      icon: <FileArchive className="h-5 w-5" />,
      title: t.cardJsonTitle,
      desc: t.cardJsonDesc,
    },
  ];

  const renderSpreadsheetMappingStep = () => {
    if (!activeSheet) return null;
    const isBasketTarget = importKind === 'basket' && Boolean(onLoadBasket);
    return (
      <div className="mt-5 space-y-4 border-t border-[var(--border-hairline)] pt-4">
        {/* Sheet selector, Header Row switch, and Target Model toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {sheets.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                {t.sheetSelect}:
              </span>
              <select
                value={selectedSheetIdx}
                onChange={(e) => handleSheetChange(Number(e.target.value))}
                className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 text-[14px] text-[var(--text-primary)]"
              >
                {sheets.map((s, idx) => (
                  <option key={s.name} value={idx}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={hasHeaderRow}
              onChange={(e) => setHasHeaderRow(e.target.checked)}
              className="h-4 w-4 accent-[#0B0B0B] dark:accent-[#B6E21E]"
            />
            <span>{t.headerRowToggle}</span>
          </label>
        </div>

        {/* Target Form Selector (Single Product vs Product Basket) */}
        {onLoadBasket && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-input)] p-1.5">
            <span className="px-2 text-[11.5px] font-semibold text-[var(--text-secondary)]">
              {t.targetModeLabel}:
            </span>
            <div className="grid flex-1 grid-cols-2 gap-1 sm:max-w-[280px]">
              <button
                type="button"
                onClick={() => {
                  setImportKind('single');
                  setErrorMsg(null);
                }}
                className={`min-h-[34px] rounded-lg px-2 text-[12px] font-semibold transition-colors ${
                  importKind === 'single'
                    ? 'liquid-glass-chip text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {t.targetSingleMode}
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportKind('basket');
                  setErrorMsg(null);
                }}
                className={`min-h-[34px] rounded-lg px-2 text-[12px] font-semibold transition-colors ${
                  importKind === 'basket'
                    ? 'liquid-glass-chip text-[#B6E21E]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {t.targetBasketMode}
              </button>
            </div>
          </div>
        )}

        {/* Key-Value Auto Detection Option (Single Product) */}
        {!isBasketTarget && detectedKeyValue && (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-[#B6E21E]/60 bg-[var(--accent-lime-soft)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[12px] font-medium text-[var(--text-primary)]">
              {t.autoDetectedNote}
            </p>
            <button
              type="button"
              onClick={handleLoadKeyValue}
              className="liquid-glass-btn min-h-[38px] shrink-0 rounded-[20px] px-3.5 text-[12px] font-semibold text-white"
            >
              {t.loadKeyValueBtn}
            </button>
          </div>
        )}

        {/* Column Mapping Grid */}
        <div>
          <h3 className="mb-2.5 text-[13px] font-semibold text-[var(--text-primary)]">
            {t.mapColumnsTitle}
          </h3>

          {isBasketTarget ? (
            <div className="space-y-2.5">
              <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2">
                <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                  {t.basketFixedCostLabel}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={basketFcInput}
                  onChange={(e) => setBasketFcInput(e.target.value)}
                  placeholder={t.basketFixedCostPlaceholder}
                  className="font-num mt-0.5 min-h-[38px] w-full bg-transparent text-[15px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {basketMappingFields.map((field) => (
                  <div
                    key={field.key}
                    className="rounded-xl bg-[var(--bg-input)] px-3 py-2"
                  >
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      {field.label}
                    </label>
                    <select
                      value={basketMapping[field.key] ?? ''}
                      onChange={(e) => {
                        const v =
                          e.target.value === '' ? null : Number(e.target.value);
                        setBasketMapping((prev) => ({
                          ...prev,
                          [field.key]: v,
                        }));
                      }}
                      className="mt-0.5 min-h-[40px] w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] focus:outline-none"
                    >
                      <option value="">{t.unmapped}</option>
                      {headers.map((h, idx) => (
                        <option key={idx} value={idx}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {mappingFields.map((field) => (
                <div
                  key={field.key}
                  className="rounded-xl bg-[var(--bg-input)] px-3 py-2"
                >
                  <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                    {field.label}
                  </label>
                  <select
                    value={mapping[field.key] ?? ''}
                    onChange={(e) => {
                      const v =
                        e.target.value === '' ? null : Number(e.target.value);
                      setMapping((prev) => ({ ...prev, [field.key]: v }));
                    }}
                    className="mt-0.5 min-h-[40px] w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] focus:outline-none"
                  >
                    <option value="">{t.unmapped}</option>
                    {headers.map((h, idx) => (
                      <option key={idx} value={idx}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Preview First Rows Table */}
        {dataRows.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                {t.previewTitle} ({Math.min(dataRows.length, 10)} / {dataRows.length})
              </span>
              {!isBasketTarget && (
                <span className="text-[11px] text-[var(--text-muted)]">
                  {t.rowPickerLabel}
                </span>
              )}
            </div>
            <div className="max-h-44 overflow-auto rounded-2xl border border-[var(--border-hairline)]">
              <table className="w-full border-collapse text-[11px]">
                <thead className="sticky top-0 bg-[var(--bg-input)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="w-8 px-2 py-2 text-center">#</th>
                    {headers.map((h, idx) => (
                      <th
                        key={idx}
                        className="px-2.5 py-2 text-start font-semibold whitespace-nowrap"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {dataRows.slice(0, 10).map((r, rIdx) => {
                    const selected = !isBasketTarget && rIdx === selectedRowIdx;
                    return (
                      <tr
                        key={rIdx}
                        onClick={() => {
                          if (!isBasketTarget) setSelectedRowIdx(rIdx);
                        }}
                        className={`transition-colors ${
                          !isBasketTarget ? 'cursor-pointer' : ''
                        } ${
                          selected
                            ? 'bg-[var(--accent-lime-soft)] font-semibold'
                            : 'hover:bg-[var(--bg-input)]/50'
                        }`}
                      >
                        <td className="font-num px-2 py-2 text-center">
                          {isBasketTarget ? (
                            rIdx + 1
                          ) : (
                            <input
                              type="radio"
                              checked={selected}
                              onChange={() => setSelectedRowIdx(rIdx)}
                              className="accent-[#0B0B0B]"
                            />
                          )}
                        </td>
                        {r.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="max-w-[140px] truncate px-2.5 py-2 whitespace-nowrap text-[var(--text-primary)]"
                          >
                            {cell || '—'}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
          {isBasketTarget ? (
            <button
              type="button"
              onClick={handleApplyBasketMapping}
              className="liquid-glass-btn min-h-[46px] flex-1 rounded-[20px] px-4 text-[13px] font-semibold text-white"
            >
              {t.applyBasketBtn}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleLoadSelectedRow}
                className="liquid-glass-btn min-h-[46px] flex-1 rounded-[20px] px-4 text-[13px] font-semibold text-white"
              >
                {t.importSingleBtn}
              </button>
              {dataRows.length > 1 && (
                <button
                  type="button"
                  onClick={handleImportAllRows}
                  className="lime-sheen-btn min-h-[46px] flex-1 rounded-[20px] bg-[#B6E21E] px-4 text-[13px] font-semibold text-[#0B0B0B]"
                >
                  {t.importAllBtn}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="pb-safe max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-2xl sm:rounded-[var(--bp-card-radius)]">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {activeSource !== 'menu' && (
              <button
                type="button"
                onClick={() => {
                  setActiveSource('menu');
                  setErrorMsg(null);
                }}
                aria-label={t.backToSources}
                className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-full bg-[var(--bg-input)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
              >
                <ArrowLeft className="h-4 w-4 rtl:scale-x-[-1]" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-[clamp(1rem,3.6vw,1.1rem)] font-bold text-[var(--text-primary)]">
                {t.title}
              </h2>
              <p className="truncate text-[11.5px] text-[var(--text-secondary)]">
                {activeSource === 'menu'
                  ? t.subtitle
                  : optionCards.find((o) => o.id === activeSource)?.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={c.close}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[var(--bg-input)] text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Source Cards Menu (a -> b -> c -> d -> e) */}
        {activeSource === 'menu' && (
          <div className="mt-4 space-y-2.5">
            {optionCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setActiveSource(card.id);
                }}
                className="flex min-h-[68px] w-full items-center gap-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 py-3 text-start transition-colors hover:border-[#0B0B0B]/50 hover:bg-[var(--bg-surface)] active:scale-[0.99] dark:hover:border-[#B6E21E]/60"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B0B0B] text-[#B6E21E]">
                  {card.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                    {card.title}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--text-secondary)]">
                    {card.desc}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* a) Upload File (.xls, .xlsx, .csv, and BreakPoint exported files) */}
        {activeSource === 'file' && (
          <div className="mt-4">
            <input
              ref={fileRef}
              type="file"
              accept=".xls,.xlsx,.csv,.json"
              onChange={handleSpreadsheetOrExportFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex min-h-[96px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 py-5 text-center hover:border-[#0B0B0B]/50 dark:hover:border-[#B6E21E]/60"
            >
              <FileSpreadsheet className="h-6 w-6 text-[var(--text-primary)]" />
              <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                {t.chooseFile}
              </span>
              <span className="text-[11.5px] text-[var(--text-muted)]">
                {t.chooseFileHint}
              </span>
            </button>
            {renderSpreadsheetMappingStep()}
          </div>
        )}

        {/* b) Paste from a Spreadsheet */}
        {activeSource === 'paste' && (
          <div className="mt-4 space-y-2.5">
            <label
              htmlFor="paste-sheet-box"
              className="block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              {t.pasteLabel}
            </label>
            <textarea
              id="paste-sheet-box"
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={t.pastePlaceholder}
              className="font-num w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] p-3 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleParsePaste}
              className="liquid-glass-btn min-h-[42px] w-full rounded-[20px] text-[13px] font-semibold text-white"
            >
              {t.parsePaste}
            </button>
            {renderSpreadsheetMappingStep()}
          </div>
        )}

        {/* c) From a Saved Analysis (unlinked COPY only) */}
        {activeSource === 'saved' && !excludeSavedAnalyses && (
          <div className="mt-4 space-y-3">
            <p className="rounded-xl bg-[var(--bg-input)] px-3 py-2 text-[11.5px] text-[var(--text-secondary)]">
              {t.savedCopyNote}
            </p>
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={savedSearch}
                onChange={(e) => setSavedSearch(e.target.value)}
                placeholder={t.savedSearchPlaceholder}
                className="min-h-[42px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] ps-9 pe-3 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>

            {savedEntries.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)] p-5 text-center text-[12.5px] text-[var(--text-secondary)]">
                {t.savedEmpty}
              </p>
            ) : (
              <div className="max-h-[300px] space-y-1.5 overflow-y-auto pe-1">
                {savedEntries.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => {
                      if (entry.kind === 'single') {
                        handlePickSavedSingle(entry.item);
                      } else {
                        handlePickSavedBasket(entry.item);
                      }
                    }}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2.5 text-start transition-colors hover:border-[#0B0B0B]/60 hover:bg-[var(--bg-surface)] dark:hover:border-[#B6E21E]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-bold ${
                          entry.kind === 'basket'
                            ? 'border border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : 'border border-[#B6E21E]/55 bg-[#B6E21E]/20 text-[#365314] dark:text-[#B6E21E]'
                        }`}
                      >
                        {entry.kind === 'basket' && (
                          <Layers className="h-3 w-3" />
                        )}
                        {entry.kind === 'basket' ? t.badgeBasket : t.badgeSingle}
                      </span>
                      <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {entry.title}
                      </span>
                    </div>
                    <span className="font-num shrink-0 text-[11px] text-[var(--text-muted)]">
                      {entry.dateText} · {entry.currency}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* d) From an Image or PDF (assistant extracts -> Confirmation Card with Use & Cancel) */}
        {activeSource === 'image_pdf' && (
          <div className="mt-4 space-y-3">
            <input
              ref={imagePdfRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
              onChange={(e) => void handleImageOrPdfSelect(e)}
              className="hidden"
            />
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleImageOrPdfSelect(e)}
              className="hidden"
            />

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={extracting}
                onClick={() => imagePdfRef.current?.click()}
                className="flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-3 text-center hover:border-[#0B0B0B]/50 disabled:opacity-50 dark:hover:border-[#B6E21E]/60"
              >
                <Upload className="h-5 w-5 text-[var(--text-primary)]" />
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                  {t.imagePdfUploadBtn}
                </span>
              </button>

              <button
                type="button"
                disabled={extracting}
                onClick={() => cameraRef.current?.click()}
                className="flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-3 text-center hover:border-[#0B0B0B]/50 disabled:opacity-50 dark:hover:border-[#B6E21E]/60"
              >
                <Camera className="h-5 w-5 text-[var(--text-primary)]" />
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                  {t.imagePdfCameraBtn}
                </span>
              </button>
            </div>

            <p className="text-center text-[11px] text-[var(--text-muted)]">
              {t.imagePdfHint}
            </p>

            {extracting && (
              <div className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--bg-input)] p-4 text-[13px] font-medium text-[var(--text-primary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[#84A80C] dark:text-[#B6E21E]" />
                <span>{t.extractingLabel}</span>
              </div>
            )}

            {/* Confirmation Card — nothing is applied before "Use" */}
            {extractedProposal && (
              <div className="space-y-3 rounded-2xl border border-[#B6E21E]/70 bg-[var(--bg-input)] p-4">
                <div>
                  <h3 className="text-[14px] font-bold text-[var(--text-primary)]">
                    {t.confirmCardTitle}
                  </h3>
                  <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
                    {extractedProposal.summaryNote || t.confirmCardSubtitle}
                  </p>
                </div>

                {extractedProposal.detectedKind === 'basket' &&
                extractedProposal.products.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-[12.5px]">
                      <span className="font-medium text-[var(--text-secondary)]">
                        {t.colFixed}
                      </span>
                      <span className="font-num font-bold text-[var(--text-primary)]">
                        {extractedProposal.fixedCosts !== null
                          ? formatNumber(extractedProposal.fixedCosts)
                          : t.confirmEmptyVal}
                      </span>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                      <table className="w-full border-collapse text-[12px]">
                        <thead>
                          <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-input)] text-[11px] text-[var(--text-secondary)]">
                            <th className="px-2.5 py-2 text-start">
                              {t.basketNameCol}
                            </th>
                            <th className="px-2.5 py-2 text-end">R</th>
                            <th className="px-2.5 py-2 text-end">VC</th>
                            <th className="px-2.5 py-2 text-end">%</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-hairline)]">
                          {extractedProposal.products.map((p, idx) => (
                            <tr key={idx}>
                              <td className="px-2.5 py-2 font-medium text-[var(--text-primary)]">
                                {p.name || '—'}
                              </td>
                              <td className="font-num px-2.5 py-2 text-end">
                                {p.sellingPrice !== null
                                  ? formatNumber(p.sellingPrice)
                                  : '—'}
                              </td>
                              <td className="font-num px-2.5 py-2 text-end">
                                {p.variableCost !== null
                                  ? formatNumber(p.variableCost)
                                  : '—'}
                              </td>
                              <td className="font-num px-2.5 py-2 text-end">
                                {p.mixPct !== null ? `${p.mixPct}%` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12.5px]">
                    {[
                      {
                        label: t.colFixed,
                        val: extractedProposal.fixedCosts,
                      },
                      {
                        label: t.colPrice,
                        val: extractedProposal.sellingPricePerUnit,
                      },
                      {
                        label: t.colVariable,
                        val: extractedProposal.variableCostPerUnit,
                      },
                      {
                        label: t.colUnits,
                        val:
                          extractedProposal.expectedUnitsToSell ??
                          extractedProposal.expectedMonthlyUnits,
                      },
                      ...(extractedProposal.targetProfit !== null
                        ? [
                            {
                              label: t.colTargetProfit,
                              val: extractedProposal.targetProfit,
                            },
                          ]
                        : []),
                    ].map((row, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="text-[var(--text-secondary)]">
                          {row.label}
                        </span>
                        <span
                          className={`font-num font-semibold ${
                            row.val !== null
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {row.val !== null
                            ? formatNumber(row.val)
                            : t.confirmEmptyVal}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setExtractedProposal(null)}
                    className="min-h-[42px] flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {t.confirmCancelBtn}
                  </button>
                  <button
                    type="button"
                    onClick={handleUseExtractedProposal}
                    className="liquid-glass-btn flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold text-[#B6E21E]"
                  >
                    <Check className="h-4 w-4" />
                    <span>{t.confirmUseBtn}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* e) JSON Backup Restore */}
        {activeSource === 'json' && (
          <div className="mt-4 space-y-3">
            <input
              ref={jsonFileRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleJsonFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => jsonFileRef.current?.click()}
              className="flex min-h-[88px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 py-4 text-center hover:border-[#0B0B0B]/50 dark:hover:border-[#B6E21E]/60"
            >
              <FileArchive className="h-5 w-5 text-[var(--text-primary)]" />
              <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                {t.jsonChooseBtn}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {t.jsonHint}
              </span>
            </button>

            {parsedJsonBackup && (
              <div className="space-y-3 rounded-2xl border border-[#B6E21E]/60 bg-[var(--accent-lime-soft)] p-4">
                <div>
                  <h3 className="text-[13.5px] font-bold text-[var(--text-primary)]">
                    {t.jsonReadyTitle}
                  </h3>
                  {jsonFileName && (
                    <p
                      dir="ltr"
                      className="mt-0.5 truncate text-[11.5px] text-[var(--text-secondary)]"
                    >
                      {jsonFileName}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-[12px]">
                  <div className="rounded-xl bg-[var(--bg-surface)] p-2.5">
                    <p className="font-num text-[16px] font-bold text-[var(--text-primary)]">
                      {parsedJsonBackup.analyses.length}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                      {t.jsonCountSingle}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface)] p-2.5">
                    <p className="font-num text-[16px] font-bold text-[var(--text-primary)]">
                      {parsedJsonBackup.baskets.length}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                      {t.jsonCountBasket}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-surface)] p-2.5">
                    <p className="font-num text-[16px] font-bold text-[var(--text-primary)]">
                      {parsedJsonBackup.scenarioSets.length}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                      {t.jsonCountScenarios}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleConfirmRestoreJson}
                  className="liquid-glass-btn min-h-[44px] w-full rounded-[20px] text-[13px] font-semibold text-[#B6E21E]"
                >
                  {t.jsonRestoreBtn}
                </button>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <p className="mt-3 rounded-xl bg-[var(--semantic-loss)]/12 px-3.5 py-2 text-[12px] font-medium text-[var(--semantic-loss)]">
            {errorMsg}
          </p>
        )}
      </div>
    </div>
  );
}
