import * as XLSX from 'xlsx';
import {
  MultiProductRowInput,
  PeriodType,
  SavedAnalysis,
} from '../engines/analysisTypes';
import { createEmptyDraft } from '../i18n/translations';
import { CurrencyCode, Language } from './formatters';

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ParsedSheetData {
  name: string;
  rows: string[][];
}

export interface ColumnMapping {
  titleCol: number | null;
  periodDateCol: number | null;
  fixedCol: number | null;
  variableCol: number | null;
  priceCol: number | null;
  unitsCol: number | null;
  monthlyUnitsCol: number | null;
  targetProfitCol: number | null;
}

export interface BasketColumnMapping {
  nameCol: number | null;
  priceCol: number | null;
  variableCol: number | null;
  mixPctCol: number | null;
}

export interface DetectedKeyValueData {
  modelType: 'breakeven';
  fixedCosts?: number;
  variableCostPerUnit?: number;
  sellingPricePerUnit?: number;
  expectedUnitsToSell?: number;
  expectedMonthlyUnits?: number;
  targetProfit?: number;
  tableStart?: number;
  tableStep?: number;
}

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '٫': '.',
  '،': ',',
};

export function parseNumericCell(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  let normalized = str.replace(/[٠-٩٫،]/g, (ch) => ARABIC_DIGITS[ch] ?? ch);
  // Strip currency codes, commas, spaces, parentheses for negative accounting, and trailing %
  const isParenNeg = /^\(.*\)$/.test(normalized);
  normalized = normalized
    .replace(/[(),$€£%]/g, '')
    .replace(/\b(EGP|USD|SAR|AED|EUR|GBP|ج\.م|ريال)\b/gi, '')
    .replace(/\s+/g, '');
  const val = Number(normalized);
  if (!Number.isFinite(val)) return null;
  return isParenNeg ? -Math.abs(val) : val;
}

export function validateUploadFile(
  file: File,
  allowedExtensions: string[],
  allowedMimePrefixes: string[] = [],
): 'ok' | 'too_large' | 'invalid_type' | 'empty' {
  if (file.size <= 0) return 'empty';
  if (file.size > MAX_IMPORT_FILE_BYTES) return 'too_large';
  const lowerName = file.name.toLowerCase();
  const extMatches = allowedExtensions.some((ext) => lowerName.endsWith(ext));
  const mimeLower = (file.type || '').toLowerCase();
  const mimeMatches =
    mimeLower.length > 0 &&
    allowedMimePrefixes.some((prefix) => mimeLower.startsWith(prefix));
  if (!extMatches && !mimeMatches) {
    return 'invalid_type';
  }
  return 'ok';
}

function normalizeGrid(rawRows: unknown[][]): string[][] {
  const nonEmpty = rawRows
    .map((row) =>
      Array.isArray(row)
        ? row.map((cell) =>
            cell === null || cell === undefined ? '' : String(cell).trim(),
          )
        : [],
    )
    .filter((row) => row.some((c) => c !== ''));

  const maxCols = nonEmpty.reduce((m, r) => Math.max(m, r.length), 0);
  return nonEmpty.map((r) => {
    const padded = [...r];
    while (padded.length < maxCols) padded.push('');
    return padded;
  });
}

export async function readSpreadsheetFile(file: File): Promise<ParsedSheetData[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheets: ParsedSheetData[] = [];

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });
    const rows = normalizeGrid(raw);
    if (rows.length > 0) {
      sheets.push({ name, rows });
    }
  }
  return sheets;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parsePastedSpreadsheet(text: string): string[][] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const sample = lines.slice(0, 5).join('\n');
  const delimiter = sample.includes('\t')
    ? '\t'
    : sample.includes(';') && !sample.includes(',')
      ? ';'
      : ',';

  const raw = lines.map((line) => splitCsvLine(line, delimiter));
  return normalizeGrid(raw);
}

export function detectKeyValueImport(
  rows: string[][],
  _sheetName = '',
): DetectedKeyValueData | null {
  let fixedCosts: number | undefined;
  let variableCostPerUnit: number | undefined;
  let sellingPricePerUnit: number | undefined;
  let expectedUnitsToSell: number | undefined;
  let expectedMonthlyUnits: number | undefined;
  let targetProfit: number | undefined;
  let tableStart: number | undefined;
  let tableStep: number | undefined;

  const modelType = 'breakeven' as const;

  for (const row of rows) {
    for (let c = 0; c < row.length; c++) {
      const label = (row[c] ?? '').trim().toLowerCase();
      if (!label) continue;

      let num: number | null = null;
      for (let offset = 1; offset <= 3; offset++) {
        const right = parseNumericCell(row[c + offset]);
        if (right !== null) {
          num = right;
          break;
        }
        const left = parseNumericCell(row[c - offset]);
        if (left !== null) {
          num = left;
          break;
        }
      }
      if (num === null) continue;

      if (
        fixedCosts === undefined &&
        (label.includes('fixed cost') ||
          label.includes('fixkosten') ||
          label.includes('التكلفة الثابتة') ||
          label.includes('التكاليف الثابتة') ||
          label === 'fc =')
      ) {
        fixedCosts = Math.max(0, num);
      } else if (
        variableCostPerUnit === undefined &&
        (label.includes('variable cost per unit') ||
          label.includes('var. costs/unit') ||
          label.includes('variable stückkosten') ||
          label.includes('التكلفة المتغيرة للوحدة') ||
          label === 'vc =')
      ) {
        variableCostPerUnit = Math.max(0, num);
      } else if (
        sellingPricePerUnit === undefined &&
        (label.includes('selling price') ||
          label.includes('revenue per unit') ||
          label.includes('unit price') ||
          label.includes('verkaufspreis') ||
          label.includes('سعر بيع الوحدة') ||
          label === 'r =')
      ) {
        sellingPricePerUnit = Math.max(0, num);
      } else if (
        expectedUnitsToSell === undefined &&
        (label.includes('expected units') ||
          label === 'volume' ||
          label.includes('units sold') ||
          label.includes('عدد الوحدات') ||
          label.includes('الوحدات المتوقعة'))
      ) {
        expectedUnitsToSell = Math.max(0, num);
      } else if (
        expectedMonthlyUnits === undefined &&
        (label.includes('expected sales per month') ||
          label.includes('monthly units') ||
          label.includes('الوحدات الشهرية'))
      ) {
        expectedMonthlyUnits = Math.max(0, num);
      } else if (
        targetProfit === undefined &&
        (label.includes('target profit') ||
          label.includes('zielgewinn') ||
          label.includes('الربح المستهدف'))
      ) {
        targetProfit = Math.max(0, num);
      } else if (tableStart === undefined && label.startsWith('start')) {
        tableStart = Math.max(0, num);
      } else if (tableStep === undefined && label.startsWith('step')) {
        tableStep = Math.max(1, num);
      }
    }
  }

  const foundCount = [
    fixedCosts,
    variableCostPerUnit,
    sellingPricePerUnit,
    expectedUnitsToSell,
  ].filter((x) => x !== undefined).length;

  if (foundCount < 2) return null;

  return {
    modelType,
    fixedCosts,
    variableCostPerUnit,
    sellingPricePerUnit,
    expectedUnitsToSell,
    expectedMonthlyUnits,
    targetProfit,
    tableStart,
    tableStep,
  };
}

export function detectBasketFixedCosts(sheets: ParsedSheetData[]): number | null {
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      for (let c = 0; c < row.length; c++) {
        const label = (row[c] ?? '').trim().toLowerCase();
        if (!label) continue;
        if (
          label.includes('fixed cost') ||
          label.includes('fixkosten') ||
          label.includes('التكلفة الثابتة') ||
          label.includes('التكاليف الثابتة') ||
          label === 'fc' ||
          label === 'fc ='
        ) {
          for (let offset = 1; offset <= 3; offset++) {
            const right = parseNumericCell(row[c + offset]);
            if (right !== null && right >= 0) return right;
          }
        }
      }
    }
  }
  return null;
}

export function guessColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {
    titleCol: null,
    periodDateCol: null,
    fixedCol: null,
    variableCol: null,
    priceCol: null,
    unitsCol: null,
    monthlyUnitsCol: null,
    targetProfitCol: null,
  };

  headers.forEach((raw, idx) => {
    const h = raw.toLowerCase();
    if (!h) return;
    if (
      mapping.titleCol === null &&
      (h.includes('period') ||
        h.includes('name') ||
        h.includes('title') ||
        h.includes('month') ||
        h.includes('quarter') ||
        h.includes('year') ||
        h.includes('الفترة') ||
        h.includes('الاسم')) &&
      !h.includes('date') &&
      !h.includes('تاريخ')
    ) {
      mapping.titleCol = idx;
    } else if (
      mapping.periodDateCol === null &&
      (h.includes('date') || h.includes('تاريخ'))
    ) {
      mapping.periodDateCol = idx;
    } else if (
      mapping.fixedCol === null &&
      (h.includes('fixed') || h.includes('fixkosten') || h === 'fc' || h.includes('ثابت'))
    ) {
      mapping.fixedCol = idx;
    } else if (
      mapping.variableCol === null &&
      (h.includes('variable') || h === 'vc' || h.includes('متغير'))
    ) {
      mapping.variableCol = idx;
    } else if (
      mapping.priceCol === null &&
      (h.includes('price') ||
        h.includes('preis') ||
        h === 'r' ||
        h === 'p' ||
        h.includes('سعر'))
    ) {
      mapping.priceCol = idx;
    } else if (
      mapping.monthlyUnitsCol === null &&
      (h.includes('monthly') || h.includes('شهري')) &&
      (h.includes('unit') || h.includes('وحد'))
    ) {
      mapping.monthlyUnitsCol = idx;
    } else if (
      mapping.unitsCol === null &&
      (h.includes('unit') ||
        h.includes('volume') ||
        h.includes('qty') ||
        h.includes('menge') ||
        h.includes('وحد') ||
        h.includes('كمية'))
    ) {
      mapping.unitsCol = idx;
    } else if (
      mapping.targetProfitCol === null &&
      (h.includes('target') ||
        h.includes('profit') ||
        h.includes('ziel') ||
        h.includes('مستهدف') ||
        h.includes('ربح'))
    ) {
      mapping.targetProfitCol = idx;
    }
  });

  return mapping;
}

export function guessBasketColumnMapping(
  headers: string[],
): BasketColumnMapping {
  const mapping: BasketColumnMapping = {
    nameCol: null,
    priceCol: null,
    variableCol: null,
    mixPctCol: null,
  };

  headers.forEach((raw, idx) => {
    const h = raw.toLowerCase();
    if (!h) return;
    if (
      mapping.nameCol === null &&
      (h.includes('product') ||
        h.includes('item') ||
        h.includes('name') ||
        h.includes('produkt') ||
        h.includes('منتج') ||
        h.includes('الاسم'))
    ) {
      mapping.nameCol = idx;
    } else if (
      mapping.priceCol === null &&
      (h.includes('price') ||
        h.includes('preis') ||
        h === 'r' ||
        h.includes('سعر'))
    ) {
      mapping.priceCol = idx;
    } else if (
      mapping.variableCol === null &&
      (h.includes('variable') ||
        h.includes('var.') ||
        h === 'vc' ||
        h.includes('متغير'))
    ) {
      mapping.variableCol = idx;
    } else if (
      mapping.mixPctCol === null &&
      (h.includes('mix') ||
        h.includes('share') ||
        h.includes('%') ||
        h.includes('anteil') ||
        h.includes('مزيج') ||
        h.includes('نسبة'))
    ) {
      mapping.mixPctCol = idx;
    }
  });

  return mapping;
}

export function buildBasketProductsFromSheet(
  rows: string[][],
  mapping: BasketColumnMapping,
): MultiProductRowInput[] {
  const result: MultiProductRowInput[] = [];
  const seed = Date.now();
  rows.forEach((row, idx) => {
    const nameRaw =
      mapping.nameCol !== null ? (row[mapping.nameCol] ?? '').trim() : '';
    const lowerName = nameRaw.toLowerCase();
    // Skip exported summary total row
    if (
      lowerName === 'total' ||
      lowerName === 'gesamt' ||
      lowerName === 'الإجمالي'
    ) {
      return;
    }
    const sellingPrice =
      mapping.priceCol !== null ? parseNumericCell(row[mapping.priceCol]) : null;
    const variableCost =
      mapping.variableCol !== null
        ? parseNumericCell(row[mapping.variableCol])
        : null;
    const mixPct =
      mapping.mixPctCol !== null ? parseNumericCell(row[mapping.mixPctCol]) : null;

    if (
      !nameRaw &&
      sellingPrice === null &&
      variableCost === null &&
      mixPct === null
    ) {
      return;
    }

    result.push({
      id: `mp-imp-${seed}-${idx + 1}`,
      name: nameRaw.slice(0, 120),
      sellingPrice: sellingPrice !== null ? Math.max(0, sellingPrice) : null,
      variableCost: variableCost !== null ? Math.max(0, variableCost) : null,
      mixPct: mixPct !== null ? Math.max(0, mixPct) : null,
    });
  });

  while (result.length < 2) {
    result.push({
      id: `mp-imp-${seed}-pad-${result.length + 1}`,
      name: '',
      sellingPrice: null,
      variableCost: null,
      mixPct: null,
    });
  }

  return result;
}

export function inferPeriodType(label: string): PeriodType {
  const lower = label.toLowerCase();
  if (lower.includes('daily') || lower.includes('day') || lower.includes('يومي') || lower.includes('täglich')) {
    return 'daily';
  }
  if (lower.includes('q1') || lower.includes('q2') || lower.includes('q3') || lower.includes('q4') || lower.includes('quarter') || lower.includes('quartal') || lower.includes('ربع')) {
    return 'quarterly';
  }
  if (/^\d{4}$/.test(label.trim()) || lower.includes('year') || lower.includes('annual') || lower.includes('jahr') || lower.includes('سنة')) {
    return 'yearly';
  }
  return 'monthly';
}

export function buildAnalysisFromMappedRow(
  row: string[],
  mapping: ColumnMapping,
  baseName: string,
  language: Language,
  currency: CurrencyCode,
  indexOffset = 0,
): SavedAnalysis | null {
  const fc = mapping.fixedCol !== null ? parseNumericCell(row[mapping.fixedCol]) : null;
  const vc = mapping.variableCol !== null ? parseNumericCell(row[mapping.variableCol]) : null;
  const price = mapping.priceCol !== null ? parseNumericCell(row[mapping.priceCol]) : null;
  const units = mapping.unitsCol !== null ? parseNumericCell(row[mapping.unitsCol]) : null;
  const monthly =
    mapping.monthlyUnitsCol !== null
      ? parseNumericCell(row[mapping.monthlyUnitsCol])
      : null;
  const target =
    mapping.targetProfitCol !== null
      ? parseNumericCell(row[mapping.targetProfitCol])
      : null;

  if (fc === null && vc === null && price === null && units === null) {
    return null;
  }

  const rawTitle =
    mapping.titleCol !== null && row[mapping.titleCol]
      ? row[mapping.titleCol].trim()
      : `${baseName} #${indexOffset + 1}`;

  const rawDate =
    mapping.periodDateCol !== null && row[mapping.periodDateCol]
      ? row[mapping.periodDateCol].trim()
      : new Date().toISOString().slice(0, 7);

  const normalizedDate = /^\d{4}-\d{2}/.test(rawDate)
    ? rawDate.slice(0, 7)
    : new Date().toISOString().slice(0, 7);

  const empty = createEmptyDraft(language, currency);
  const fixedVal = fc !== null ? Math.max(0, fc) : null;
  const varVal = vc !== null ? Math.max(0, vc) : null;
  const unifiedUnits =
    units !== null
      ? Math.max(0, units)
      : monthly !== null
        ? Math.max(0, monthly)
        : null;
  return {
    ...empty,
    id: `bp-imp-${Date.now()}-${indexOffset}`,
    title: rawTitle,
    modelType: 'breakeven',
    analysisTab: units !== null ? 'sales_evaluation' : 'required_units',
    periodType: inferPeriodType(rawTitle),
    periodName: rawTitle,
    periodDate: normalizedDate,
    currency,
    fixedCosts: fixedVal,
    variableCostPerUnit: varVal,
    useItemizedFixed: false,
    useItemizedVariable: false,
    fixedCostItems: [],
    variableCostItems: [],
    sellingPricePerUnit: price !== null ? Math.max(0, price) : null,
    expectedUnitsToSell: unifiedUnits,
    expectedMonthlyUnits: unifiedUnits,
    targetProfit: target !== null ? Math.max(0, target) : null,
  };
}

