import { AlertTriangle } from 'lucide-react';
import { motion } from 'motion/react';
import { useId, useMemo, useRef, useState } from 'react';
import { EvaluatedAnalysis } from '../engines/analysisTypes';
import { COPY, getBreakEvenLabels } from '../i18n/translations';
import {
  CurrencyCode,
  Language,
  formatAxisShort,
  formatCurrency,
  formatNumber,
} from '../utils/formatters';
import { UnitValue } from './UnitValue';

export interface ChartSimulationOverlay {
  sellingPrice: number;
  effectiveVariableCost: number;
  effectiveFixedCosts: number;
  isViable: boolean;
  breakEvenExactUnits: number | null;
}

interface T5ChartProps {
  language: Language;
  currency: CurrencyCode;
  evaluated: EvaluatedAnalysis;
  nonViableMessage?: string;
  simulatedOverlay?: ChartSimulationOverlay | null;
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

export function T5Chart({
  language,
  currency,
  evaluated,
  nonViableMessage,
  simulatedOverlay = null,
}: T5ChartProps) {
  const t = COPY[language].results;
  const c = COPY[language].common;
  const nt = COPY[language].newAnalysis;
  const at = COPY[language].analysisTools;
  const be = getBreakEvenLabels(language);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const clipBaseId = useId().replace(/:/g, '');
  const clipAboveId = `${clipBaseId}-above`;
  const clipBelowId = `${clipBaseId}-below`;
  const [scrubUnits, setScrubUnits] = useState<number | null>(null);

  const width = 620;
  const height = 290;
  const padTop = 36;
  const padBottom = 42;
  const padLeft = 62;
  const padRight = 18;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const simActive = Boolean(simulatedOverlay && simulatedOverlay.isViable);

  const domain = useMemo(() => {
    const bep = evaluated.breakEvenExactUnits ?? 0;
    const simBep =
      simulatedOverlay && simulatedOverlay.isViable
        ? (simulatedOverlay.breakEvenExactUnits ?? 0)
        : 0;
    const minUnits = evaluated.effectiveTableStart;
    const maxUnits = Math.max(
      evaluated.effectiveTableStart + evaluated.effectiveTableStep * 11,
      bep * 1.4,
      simBep * 1.35,
      evaluated.expectedUnits * 1.15,
      100,
    );

    const maxRev = maxUnits * evaluated.sellingPrice;
    const maxVar = maxUnits * evaluated.effectiveVariableCost;
    const maxCost = evaluated.effectiveFixedCosts + maxVar;
    const maxProfit = maxRev - maxCost;

    const simMaxRev =
      simulatedOverlay && simulatedOverlay.isViable
        ? maxUnits * simulatedOverlay.sellingPrice
        : 0;
    const simMaxCost =
      simulatedOverlay && simulatedOverlay.isViable
        ? simulatedOverlay.effectiveFixedCosts +
          maxUnits * simulatedOverlay.effectiveVariableCost
        : 0;

    const minProfitAtStart =
      minUnits * evaluated.sellingPrice -
      (evaluated.effectiveFixedCosts +
        minUnits * evaluated.effectiveVariableCost);
    const rawMinY = Math.min(0, minProfitAtStart);
    const rawMaxY = Math.max(
      maxRev,
      maxCost,
      simMaxRev,
      simMaxCost,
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
    simulatedOverlay,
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

  const zeroY = toY(0);
  const profitX1 = toX(domain.minUnits);
  const profitX2 = toX(domain.maxUnits);
  const profitStartVal =
    domain.minUnits * evaluated.sellingPrice -
    (evaluated.effectiveFixedCosts +
      domain.minUnits * evaluated.effectiveVariableCost);
  const profitEndVal =
    domain.maxUnits * evaluated.sellingPrice -
    (evaluated.effectiveFixedCosts +
      domain.maxUnits * evaluated.effectiveVariableCost);
  const profitY1 = toY(profitStartVal);
  const profitY2 = toY(profitEndVal);
  const profitAreaPoints = `${profitX1},${profitY1} ${profitX2},${profitY2} ${profitX2},${zeroY} ${profitX1},${zeroY}`;

  return (
    <div className="w-full max-w-full rounded-[var(--bp-card-radius-sm)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[clamp(0.8125rem,2vw,0.875rem)] font-semibold text-[var(--text-primary)]">
          {be.chartTitle}
        </p>

        {scrubUnits !== null && scrubProfit !== null && (
          <span
            dir="ltr"
            className="font-num inline-flex items-baseline gap-1 text-[11px] font-semibold text-[var(--text-primary)]"
          >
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
              {formatCurrency(scrubProfit, currency, { accountingNegative: true })}
            </span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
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
        {simActive && (
          <>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed border-[var(--chart-t5-revenue)]" />
              <span>
                {be.chartLines.revenue} ({at.chartSimLegend})
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed border-[var(--chart-t5-cost)]" />
              <span>
                {be.chartLines.cost} ({at.chartSimLegend})
              </span>
            </span>
          </>
        )}
      </div>

      {!evaluated.isViable ? (
        <div className="mt-4 flex flex-col items-center rounded-xl bg-[var(--semantic-loss-soft)] p-5 text-center">
          <AlertTriangle className="h-5 w-5 text-[var(--semantic-loss)]" />
          <p className="mt-1.5 text-[13px] font-semibold text-[var(--semantic-loss)]">
            {t.nonViableTitle}
          </p>
          <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
            {nonViableMessage || nt.warnContribution}
          </p>
        </div>
      ) : (
        <>
          <div
            dir="ltr"
            className="mt-3 aspect-[620/290] min-h-[clamp(11.25rem,42vw,14rem)] w-full overflow-hidden"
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
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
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
              <motion.polygon
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.28 }}
                points={profitAreaPoints}
                fill="#22C55E"
                fillOpacity={0.18}
                clipPath={`url(#${clipAboveId})`}
              />
              <motion.polygon
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.28 }}
                points={profitAreaPoints}
                fill="#EF4444"
                fillOpacity={0.18}
                clipPath={`url(#${clipBelowId})`}
              />

              {/* Cost Line (Neutral Amber) */}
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

              {/* Revenue Line (Neutral Blue) */}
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

              {/* Profit Line: Green (#22C55E) above zero, Red (#EF4444) below zero */}
              <motion.line
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.32 }}
                x1={profitX1}
                y1={profitY1}
                x2={profitX2}
                y2={profitY2}
                stroke="#22C55E"
                strokeWidth={2.5}
                strokeLinecap="round"
                clipPath={`url(#${clipAboveId})`}
              />
              <motion.line
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.32 }}
                x1={profitX1}
                y1={profitY1}
                x2={profitX2}
                y2={profitY2}
                stroke="#EF4444"
                strokeWidth={2.5}
                strokeLinecap="round"
                clipPath={`url(#${clipBelowId})`}
              />

              {/* Simulated Dashed Overlay Lines (Total Cost & Revenue) */}
              {simActive && simulatedOverlay && (
                <g pointerEvents="none">
                  <line
                    x1={toX(domain.minUnits)}
                    y1={toY(
                      simulatedOverlay.effectiveFixedCosts +
                        domain.minUnits * simulatedOverlay.effectiveVariableCost,
                    )}
                    x2={toX(domain.maxUnits)}
                    y2={toY(
                      simulatedOverlay.effectiveFixedCosts +
                        domain.maxUnits * simulatedOverlay.effectiveVariableCost,
                    )}
                    stroke="var(--chart-t5-cost)"
                    strokeWidth={2.2}
                    strokeDasharray="6 4"
                    strokeOpacity={0.92}
                  />
                  <line
                    x1={toX(domain.minUnits)}
                    y1={toY(domain.minUnits * simulatedOverlay.sellingPrice)}
                    x2={toX(domain.maxUnits)}
                    y2={toY(domain.maxUnits * simulatedOverlay.sellingPrice)}
                    stroke="var(--chart-t5-revenue)"
                    strokeWidth={2.2}
                    strokeDasharray="6 4"
                    strokeOpacity={0.92}
                  />
                  {simulatedOverlay.breakEvenExactUnits !== null &&
                    simulatedOverlay.breakEvenExactUnits >= domain.minUnits &&
                    simulatedOverlay.breakEvenExactUnits <= domain.maxUnits && (() => {
                      const sbx = toX(simulatedOverlay.breakEvenExactUnits);
                      const sby = toY(
                        simulatedOverlay.breakEvenExactUnits *
                          simulatedOverlay.sellingPrice,
                      );
                      return (
                        <g>
                          <circle
                            cx={sbx}
                            cy={sby}
                            r={4.8}
                            fill="#B6E21E"
                            stroke="#0B0B0E"
                            strokeWidth={1.6}
                          />
                          <text
                            x={Math.min(padLeft + plotW - 36, sbx + 8)}
                            y={Math.max(padTop + 12, sby - 8)}
                            className="fill-[var(--text-primary)] text-[10px] font-bold"
                          >
                            {at.chartSimLegend}
                          </text>
                        </g>
                      );
                    })()}
                </g>
              )}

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
                  const boxW = Math.min(184, Math.max(96, label.length * 7.4 + 14));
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
    </div>
  );
}
