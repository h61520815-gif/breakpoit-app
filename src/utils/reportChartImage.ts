import { EvaluatedAnalysis } from '../engines/analysisTypes';
import { getBreakEvenLabels } from '../i18n/translations';
import { CurrencyCode, Language, formatAxisShort, formatNumber } from './formatters';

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

/**
 * Generates a crisp high-DPI PNG data URL of the Break-Even Point chart on a
 * pure white background (#FFFFFF) for both Print Preview and PDF embedding.
 */
export function renderBreakEvenChartDataUrl(
  evaluated: EvaluatedAnalysis,
  language: Language,
  currency: CurrencyCode,
): string | null {
  if (typeof document === 'undefined') return null;
  if (!evaluated.hasChartInputs) return null;

  const be = getBreakEvenLabels(language);
  const scale = 2;
  const width = 640;
  const height = 290;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  // Pure white background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const fontStack =
    language === 'ar'
      ? '"IBM Plex Sans Arabic", "Plus Jakarta Sans", Arial, sans-serif'
      : '"Plus Jakarta Sans", Arial, sans-serif';

  const padTop = 36;
  const padBottom = 42;
  const padLeft = 64;
  const padRight = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const bep = evaluated.breakEvenExactUnits ?? 0;
  const minUnits = evaluated.effectiveTableStart;
  const maxUnits = Math.max(
    evaluated.effectiveTableStart + evaluated.effectiveTableStep * 11,
    bep * 1.4,
    evaluated.expectedUnits * 1.15,
    100,
  );

  const maxRev = maxUnits * evaluated.sellingPrice;
  const maxVar = maxUnits * evaluated.effectiveVariableCost;
  const maxCost = evaluated.effectiveFixedCosts + maxVar;
  const maxProfit = maxRev - maxCost;

  const minProfitAtStart =
    minUnits * evaluated.sellingPrice -
    (evaluated.effectiveFixedCosts +
      minUnits * evaluated.effectiveVariableCost);
  const rawMinY = Math.min(0, minProfitAtStart);
  const rawMaxY = Math.max(
    maxRev,
    maxCost,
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

  const toX = (u: number) =>
    padLeft +
    ((Math.max(minUnits, Math.min(maxUnits, u)) - minUnits) /
      (maxUnits - minUnits || 1)) *
      plotW;

  const toY = (v: number) =>
    padTop +
    plotH *
      (1 -
        (Math.max(yMin, Math.min(yMax, v)) - yMin) /
          (yMax - yMin || 1));

  // Plot frame border
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.strokeRect(padLeft, padTop, plotW, plotH);

  // Horizontal grid + Y labels
  ctx.font = `500 10px ${fontStack}`;
  ctx.textBaseline = 'middle';
  for (const val of yTicks) {
    const y = toY(val);
    const isZero = val === 0;
    ctx.strokeStyle = isZero ? '#9CA3AF' : '#ECEEF2';
    ctx.lineWidth = isZero ? 1.15 : 0.85;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(padLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = '#4B5563';
    ctx.textAlign = 'right';
    ctx.fillText(formatAxisShort(val), padLeft - 8, y);
  }

  // Vertical grid + X labels
  ctx.textBaseline = 'top';
  for (const u of xTicks) {
    const x = toX(u);
    ctx.strokeStyle = '#F3F4F6';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(x, padTop);
    ctx.lineTo(x, padTop + plotH);
    ctx.stroke();

    ctx.fillStyle = '#4B5563';
    ctx.textAlign = 'center';
    ctx.fillText(formatNumber(u, 0), x, padTop + plotH + 6);
  }

  // Axis captions
  ctx.fillStyle = '#111827';
  ctx.font = `600 10.5px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.fillText(be.xAxisVolume, padLeft + plotW / 2, height - 16);

  ctx.save();
  ctx.translate(15, padTop + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${be.yAxisValue} (${currency})`, 0, 0);
  ctx.restore();

  // Clip plot area for curves
  ctx.save();
  ctx.beginPath();
  ctx.rect(padLeft, padTop, plotW, plotH);
  ctx.clip();

  const x1 = toX(minUnits);
  const x2 = toX(maxUnits);

  const startRev = minUnits * evaluated.sellingPrice;
  const endRev = maxUnits * evaluated.sellingPrice;
  const startCost =
    evaluated.effectiveFixedCosts + minUnits * evaluated.effectiveVariableCost;
  const endCost =
    evaluated.effectiveFixedCosts + maxUnits * evaluated.effectiveVariableCost;
  const startProfit = startRev - startCost;
  const endProfit = endRev - endCost;

  // Fixed Cost dashed reference
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#6B7280';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(x1, toY(evaluated.effectiveFixedCosts));
  ctx.lineTo(x2, toY(evaluated.effectiveFixedCosts));
  ctx.stroke();
  ctx.restore();

  // Profit / Loss line clipped above/below zero
  const zeroY = toY(0);

  // Above zero: Profit (Green #15803D)
  ctx.save();
  ctx.beginPath();
  ctx.rect(padLeft, padTop, plotW, Math.max(0, zeroY - padTop));
  ctx.clip();
  ctx.strokeStyle = '#15803D';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x1, toY(startProfit));
  ctx.lineTo(x2, toY(endProfit));
  ctx.stroke();
  ctx.restore();

  // Below zero: Loss (Red #DC2626)
  ctx.save();
  ctx.beginPath();
  ctx.rect(padLeft, zeroY, plotW, Math.max(0, padTop + plotH - zeroY));
  ctx.clip();
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x1, toY(startProfit));
  ctx.lineTo(x2, toY(endProfit));
  ctx.stroke();
  ctx.restore();

  // Total Cost line (Amber/Charcoal high contrast)
  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(x1, toY(startCost));
  ctx.lineTo(x2, toY(endCost));
  ctx.stroke();

  // Total Revenue line (Blue high contrast)
  ctx.strokeStyle = '#2563EB';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(x1, toY(startRev));
  ctx.lineTo(x2, toY(endRev));
  ctx.stroke();

  // Break-Even Point crosshair & solid black marker
  if (
    evaluated.isViable &&
    evaluated.breakEvenExactUnits !== null &&
    evaluated.breakEvenExactUnits >= minUnits &&
    evaluated.breakEvenExactUnits <= maxUnits
  ) {
    const beX = toX(evaluated.breakEvenExactUnits);
    const beY = toY(evaluated.breakEvenExactUnits * evaluated.sellingPrice);

    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(beX, padTop);
    ctx.lineTo(beX, padTop + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#0B0B0B';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(beX, beY, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const beTag = `BEP: ${formatNumber(evaluated.breakEvenExactUnits, 1)}`;
    ctx.font = `700 10px ${fontStack}`;
    const tagW = ctx.measureText(beTag).width + 12;
    const tagX =
      beX + tagW + 10 <= padLeft + plotW ? beX + 8 : beX - tagW - 8;
    const tagY = Math.max(padTop + 6, Math.min(padTop + plotH - 24, beY - 22));

    ctx.fillStyle = '#0B0B0B';
    ctx.beginPath();
    ctx.roundRect(tagX, tagY, tagW, 18, 4);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(beTag, tagX + 6, tagY + 9);
  }

  ctx.restore();

  // Top legend bar (clean, single row, pure black text)
  const legendItems = [
    { label: be.chartLines.revenue, color: '#2563EB' },
    { label: be.chartLines.cost, color: '#D97706' },
    { label: be.chartLines.profit, color: '#15803D' },
    { label: be.results.bep, color: '#0B0B0B' },
  ];

  ctx.font = `600 10.5px ${fontStack}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  let lx = padLeft;
  const ly = 16;
  for (const item of legendItems) {
    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.arc(lx + 4, ly, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#111827';
    ctx.fillText(item.label, lx + 12, ly);
    lx += ctx.measureText(item.label).width + 28;
  }

  return canvas.toDataURL('image/png');
}
