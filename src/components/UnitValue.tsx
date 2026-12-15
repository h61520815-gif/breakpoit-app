import { Fragment, ReactNode } from 'react';
import { Language } from '../utils/formatters';

interface UnitValueProps {
  value: string | number;
  unit: string;
  language?: Language;
  className?: string;
  valueClassName?: string;
  unitClassName?: string;
}

function isArabicUnitText(unit: string): boolean {
  return /[\u0600-\u06FF]/.test(unit);
}

/**
 * Displays a numeric quantity paired with its unit on a single line.
 * - Arabic: unit sits on the LEFT of the number (visually: "وحدة 500")
 * - English / German: unit sits on the RIGHT of the number (visually: "500 units")
 * - Unit is rendered smaller and lighter than the numeric value.
 */
export function UnitValue({
  value,
  unit,
  language,
  className = '',
  valueClassName = '',
  unitClassName = 'text-[0.72em] font-medium opacity-70',
}: UnitValueProps) {
  const unitOnLeft = language === 'ar' || isArabicUnitText(unit);

  return (
    <span
      dir="ltr"
      className={`inline-flex items-baseline gap-1 whitespace-nowrap ${className}`}
    >
      {unitOnLeft ? (
        <>
          <span className={unitClassName}>{unit}</span>
          <span className={`font-num ${valueClassName}`}>{value}</span>
        </>
      ) : (
        <>
          <span className={`font-num ${valueClassName}`}>{value}</span>
          <span className={unitClassName}>{unit}</span>
        </>
      )}
    </span>
  );
}

const UNIT_PAIR_PATTERN =
  /([+-]?\d[\d,]*(?:\.\d+)?)\s+(وحدة(?:\/شهر)?|units(?:\/(?:mo|month))?|Units|Einh\.(?:\/Monat)?|Einheiten)(?=$|[\s.,;:!?()[\]—·/،؟])/g;

const PURE_NUMBER_OR_CURRENCY_PATTERN =
  /([+-]?(?:EGP|USD|SAR|AED|EUR|GBP|ج\.م|€|£|\$)\s?[\d,]+(?:\.\d+)?|[+-]?\d+(?:[.,]\d+)*%?)/g;

const PURE_NUMBER_OR_CURRENCY_TEST =
  /^(?:[+-]?(?:EGP|USD|SAR|AED|EUR|GBP|ج\.م|€|£|\$)\s?[\d,]+(?:\.\d+)?|[+-]?\d+(?:[.,]\d+)*%?)$/;

function renderStandaloneNumbersAndCurrency(text: string, keyPrefix: string) {
  const tokens = text.split(PURE_NUMBER_OR_CURRENCY_PATTERN);
  return tokens.map((tok, idx) =>
    PURE_NUMBER_OR_CURRENCY_TEST.test(tok) ? (
      <span key={`${keyPrefix}-n-${idx}`} dir="ltr" className="font-num inline-block">
        {tok}
      </span>
    ) : (
      <Fragment key={`${keyPrefix}-t-${idx}`}>{tok}</Fragment>
    ),
  );
}

/**
 * Splits prose or formula result strings so any "<number> <unit>" pair renders
 * via <UnitValue> (putting "وحدة" to the LEFT of numbers in Arabic, and
 * "units" to the RIGHT in English), while keeping standalone numbers LTR.
 */
export function renderUnitAwareText(
  text: string,
  language?: Language,
  unitClassName = 'text-[0.82em] font-medium opacity-75',
) {
  if (!text) return null;

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let matchIndex = 0;

  UNIT_PAIR_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = UNIT_PAIR_PATTERN.exec(text)) !== null) {
    const start = match.index;
    if (start > lastIndex) {
      nodes.push(
        <Fragment key={`seg-${matchIndex}`}>
          {renderStandaloneNumbersAndCurrency(
            text.slice(lastIndex, start),
            `seg-${matchIndex}`,
          )}
        </Fragment>,
      );
    }
    const numStr = match[1];
    const unitStr = match[2];
    nodes.push(
      <UnitValue
        key={`uv-${matchIndex}`}
        value={numStr}
        unit={unitStr}
        language={language}
        unitClassName={unitClassName}
      />,
    );
    lastIndex = start + match[0].length;
    matchIndex++;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <Fragment key={`tail-${matchIndex}`}>
        {renderStandaloneNumbersAndCurrency(
          text.slice(lastIndex),
          `tail-${matchIndex}`,
        )}
      </Fragment>,
    );
  }

  return nodes;
}
