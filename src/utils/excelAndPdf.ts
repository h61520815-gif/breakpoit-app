import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  EvaluatedAnalysis,
  SavedAnalysis,
  SavedMultiProductAnalysis,
  SavedScenarioSet,
} from '../engines/analysisTypes';
import { evaluateAnalysis } from '../engines/evaluateAnalysis';
import { evaluateMultiProductBasket } from '../engines/multiProductBreakeven';
import { compareScenarioPlans } from '../engines/scenarioComparison';
import { COPY, getBreakEvenLabels } from '../i18n/translations';
import { CurrencyCode, Language } from './formatters';
import {
  ReportBlock,
  ReportDocumentModel,
  ReportTone,
  buildReportDocumentModel,
} from './reportModel';

const HAS_ARABIC_RE =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const MIRROR_BRACKETS: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
};

const LTR_TOKEN_RE =
  /(?:\([0-9]+(?:[.,][0-9]+)*(?:\s*%)?\)|[+\-−]?[0-9]+(?:[.,:/\-][0-9]+)*(?:\s*%|\s*[A-Za-z]{2,5})?|[A-Za-z][A-Za-z0-9]*(?:[.\-_/+][A-Za-z0-9]+)*)/g;

interface LoadedPdfAssets {
  regularFontBase64: string | null;
  boldFontBase64: string | null;
  logoDataUrl: string | null;
}

let cachedAssetsPromise: Promise<LoadedPdfAssets> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

async function fetchFontBase64(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 1000) return null;
    return arrayBufferToBase64(buf);
  } catch {
    return null;
  }
}

async function fetchLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const candidates = [
    '/assets/aistudio/WhatsApp_Image_2026-12-11_at_00.30.59_13aee7a6.jpeg',
    '/icons/icon-180.png',
  ];
  for (const src of candidates) {
    try {
      const res = await fetch(src);
      if (!res.ok) continue;
      const blob = await res.blob();
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
      if (dataUrl) return dataUrl;
    } catch {
      // try next
    }
  }
  return null;
}

export async function loadPdfAssets(): Promise<LoadedPdfAssets> {
  if (typeof window === 'undefined') {
    return { regularFontBase64: null, boldFontBase64: null, logoDataUrl: null };
  }
  if (!cachedAssetsPromise) {
    cachedAssetsPromise = Promise.all([
      fetchFontBase64('/fonts/IBMPlexSansArabic-Regular.ttf'),
      fetchFontBase64('/fonts/IBMPlexSansArabic-Bold.ttf'),
      fetchLogoDataUrl(),
    ]).then(([regularFontBase64, boldFontBase64, logoDataUrl]) => ({
      regularFontBase64,
      boldFontBase64,
      logoDataUrl,
    }));
  }
  return cachedAssetsPromise;
}

/**
 * Converts a single logical line containing Arabic and/or LTR tokens into
 * exact visual left-to-right character order for jsPDF with isInputVisual: true.
 */
export function toVisualPdfLine(
  doc: jsPDF,
  text: string,
  baseRtl: boolean,
): string {
  if (!text) return '';
  if (!HAS_ARABIC_RE.test(text)) {
    return text;
  }
  const shaped = doc.processArabic(text);
  const segments: { ltr: boolean; val: string }[] = [];
  let last = 0;

  for (const m of shaped.matchAll(LTR_TOKEN_RE)) {
    const tok = m[0];
    const start = m.index ?? 0;
    if (start > last) {
      segments.push({ ltr: false, val: shaped.slice(last, start) });
    }
    if (tok) {
      segments.push({ ltr: true, val: tok });
    }
    last = start + tok.length;
  }
  if (last < shaped.length) {
    segments.push({ ltr: false, val: shaped.slice(last) });
  }

  const ordered = baseRtl ? [...segments].reverse() : segments;
  return ordered
    .map((seg) => {
      if (seg.ltr) return seg.val;
      return [...seg.val]
        .reverse()
        .map((ch) => MIRROR_BRACKETS[ch] ?? ch)
        .join('');
    })
    .join('');
}

function wrapLogicalText(
  doc: jsPDF,
  text: string,
  maxWidth: number,
): string[] {
  if (!text) return [''];
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]}`;
      const measured = doc.getTextWidth(
        HAS_ARABIC_RE.test(candidate) ? doc.processArabic(candidate) : candidate,
      );
      if (measured <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawVisualText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  options: {
    align?: 'left' | 'right' | 'center';
    isRtl?: boolean;
    forceLtr?: boolean;
  } = {},
): void {
  const { align = 'left', isRtl = false, forceLtr = false } = options;
  const visual = forceLtr
    ? text
    : toVisualPdfLine(doc, text, isRtl && HAS_ARABIC_RE.test(text));
  doc.text(visual, x, y, {
    align,
    isInputVisual: true,
    isOutputVisual: true,
  });
}

function applyToneTextColor(doc: jsPDF, tone: ReportTone | undefined): void {
  if (tone === 'profit') {
    doc.setTextColor(21, 128, 61); // #15803D readable green
  } else if (tone === 'loss') {
    doc.setTextColor(220, 38, 38); // #DC2626 readable red
  } else {
    doc.setTextColor(11, 11, 11); // #0B0B0B pure black text
  }
}

export async function generateReportPdfBlob(
  model: ReportDocumentModel,
  injectedAssets?: Partial<LoadedPdfAssets>,
): Promise<{ blob: Blob; filename: string }> {
  const assets = injectedAssets
    ? {
        regularFontBase64: injectedAssets.regularFontBase64 ?? null,
        boldFontBase64: injectedAssets.boldFontBase64 ?? null,
        logoDataUrl: injectedAssets.logoDataUrl ?? null,
      }
    : await loadPdfAssets();

  const { meta, pages } = model;
  const isRtl = meta.isRtl;
  const orientation = meta.orientation === 'landscape' ? 'landscape' : 'portrait';

  const doc = new jsPDF({
    unit: 'pt',
    format: 'a4',
    orientation,
  });

  let fontFamily = 'helvetica';
  if (assets.regularFontBase64) {
    doc.addFileToVFS('IBMPlexSansArabic-Regular.ttf', assets.regularFontBase64);
    doc.addFont('IBMPlexSansArabic-Regular.ttf', 'IBMPlexSansArabic', 'normal');
    if (assets.boldFontBase64) {
      doc.addFileToVFS('IBMPlexSansArabic-Bold.ttf', assets.boldFontBase64);
      doc.addFont('IBMPlexSansArabic-Bold.ttf', 'IBMPlexSansArabic', 'bold');
    } else {
      doc.addFont('IBMPlexSansArabic-Regular.ttf', 'IBMPlexSansArabic', 'bold');
    }
    fontFamily = 'IBMPlexSansArabic';
  }

  const setFontStyle = (weight: 'normal' | 'bold', sizePt: number) => {
    doc.setFont(fontFamily, weight);
    doc.setFontSize(sizePt);
  };

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 34;
  const contentWidth = pageWidth - marginX * 2;
  const startEdgeX = isRtl ? pageWidth - marginX : marginX;
  const endEdgeX = isRtl ? marginX : pageWidth - marginX;
  const startAlign: 'left' | 'right' = isRtl ? 'right' : 'left';
  const endAlign: 'left' | 'right' = isRtl ? 'left' : 'right';

  const drawPageChrome = (pageNumber: number, totalPages: number) => {
    // Crisp pure white background
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');

    const headerTop = 26;
    const logoSize = 26;
    const logoX = isRtl ? pageWidth - marginX - logoSize : marginX;

    if (assets.logoDataUrl) {
      const format = assets.logoDataUrl.startsWith('data:image/png')
        ? 'PNG'
        : 'JPEG';
      try {
        doc.addImage(assets.logoDataUrl, format, logoX, headerTop, logoSize, logoSize);
      } catch {
        doc.setFillColor(11, 11, 11);
        doc.roundedRect(logoX, headerTop, logoSize, logoSize, 5, 5, 'F');
        doc.setTextColor(255, 255, 255);
        setFontStyle('bold', 12);
        doc.text('B', logoX + 9, headerTop + 17);
      }
    } else {
      doc.setFillColor(11, 11, 11);
      doc.roundedRect(logoX, headerTop, logoSize, logoSize, 5, 5, 'F');
      doc.setTextColor(255, 255, 255);
      setFontStyle('bold', 12);
      doc.text('B', logoX + 9, headerTop + 17);
    }

    const titleAnchorX = isRtl
      ? pageWidth - marginX - logoSize - 10
      : marginX + logoSize + 10;

    // Report main title + model/badge
    doc.setTextColor(11, 11, 11);
    setFontStyle('bold', 12.5);
    drawVisualText(doc, meta.reportTitle, titleAnchorX, headerTop + 11, {
      align: startAlign,
      isRtl,
    });

    doc.setTextColor(82, 82, 91);
    setFontStyle('normal', 8.5);
    const metaSub = [
      meta.modelTitle,
      meta.itemTypeBadge,
      meta.subtitle,
    ]
      .filter(Boolean)
      .join('  ·  ');
    drawVisualText(doc, metaSub, titleAnchorX, headerTop + 23, {
      align: startAlign,
      isRtl,
    });

    // Right / Left meta stack: Date/time, Currency, User Name
    doc.setTextColor(82, 82, 91);
    setFontStyle('normal', 8);
    const rightMetaParts = [
      meta.dateTimeText,
      meta.currencyCode,
      meta.userName,
    ].filter(Boolean);
    drawVisualText(
      doc,
      rightMetaParts.join('  |  '),
      endEdgeX,
      headerTop + 11,
      { align: endAlign, isRtl },
    );

    // Header divider line
    doc.setDrawColor(212, 212, 216);
    doc.setLineWidth(0.75);
    doc.line(marginX, headerTop + 34, pageWidth - marginX, headerTop + 34);

    // Footer on every page
    const footerY = pageHeight - 22;
    doc.setDrawColor(228, 228, 231);
    doc.line(marginX, footerY - 12, pageWidth - marginX, footerY - 12);

    doc.setTextColor(100, 100, 110);
    setFontStyle('normal', 8.5);
    drawVisualText(doc, meta.footerBrand, marginX, footerY, {
      align: 'left',
      forceLtr: true,
    });
    drawVisualText(
      doc,
      `${pageNumber} / ${totalPages}`,
      pageWidth - marginX,
      footerY,
      { align: 'right', forceLtr: true },
    );
  };

  const renderBlock = (block: ReportBlock, cursorY: number): number => {
    let y = cursorY;

    if (block.type === 'kpi_grid') {
      if (block.title) {
        doc.setTextColor(11, 11, 11);
        setFontStyle('bold', 10);
        drawVisualText(doc, block.title, startEdgeX, y, {
          align: startAlign,
          isRtl,
        });
        y += 12;
      }
      const cols = Math.max(1, block.columns || block.items.length);
      const gap = 8;
      const boxW = (contentWidth - gap * (cols - 1)) / cols;
      const boxH = 44;

      block.items.forEach((item, idx) => {
        const colIdx = isRtl ? cols - 1 - (idx % cols) : idx % cols;
        const rowIdx = Math.floor(idx / cols);
        const bx = marginX + colIdx * (boxW + gap);
        const by = y + rowIdx * (boxH + gap);

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(212, 212, 216);
        doc.setLineWidth(0.75);
        doc.roundedRect(bx, by, boxW, boxH, 5, 5, 'FD');

        const padX = 8;
        const innerX = isRtl ? bx + boxW - padX : bx + padX;
        doc.setTextColor(82, 82, 91);
        setFontStyle('normal', 7.5);
        drawVisualText(doc, item.label, innerX, by + 13, {
          align: startAlign,
          isRtl,
        });

        applyToneTextColor(doc, item.tone);
        setFontStyle('bold', 10.5);
        drawVisualText(doc, item.value, innerX, by + 29, {
          align: startAlign,
          isRtl,
        });

        if (item.subValue) {
          doc.setTextColor(100, 100, 110);
          setFontStyle('normal', 7.5);
          drawVisualText(doc, item.subValue, innerX, by + 39, {
            align: startAlign,
            isRtl,
          });
        }
      });

      const totalRows = Math.ceil(block.items.length / cols);
      return y + totalRows * boxH + (totalRows - 1) * gap + 12;
    }

    if (block.type === 'kv_card') {
      const rowH = 16;
      const cardH = 26 + block.rows.length * rowH;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(212, 212, 216);
      doc.setLineWidth(0.75);
      doc.roundedRect(marginX, y, contentWidth, cardH, 6, 6, 'FD');

      doc.setTextColor(11, 11, 11);
      setFontStyle('bold', 9.5);
      drawVisualText(
        doc,
        block.title,
        isRtl ? pageWidth - marginX - 10 : marginX + 10,
        y + 15,
        { align: startAlign, isRtl },
      );

      doc.setDrawColor(228, 228, 231);
      doc.line(marginX + 8, y + 21, pageWidth - marginX - 8, y + 21);

      let ry = y + 33;
      for (let i = 0; i < block.rows.length; i += 1) {
        const row = block.rows[i];
        doc.setTextColor(63, 63, 70);
        setFontStyle('normal', 8.5);
        drawVisualText(
          doc,
          row.label,
          isRtl ? pageWidth - marginX - 10 : marginX + 10,
          ry,
          { align: startAlign, isRtl },
        );

        applyToneTextColor(doc, row.tone);
        setFontStyle('bold', 8.5);
        drawVisualText(
          doc,
          row.value,
          isRtl ? marginX + 10 : pageWidth - marginX - 10,
          ry,
          { align: endAlign, isRtl },
        );

        if (i < block.rows.length - 1) {
          doc.setDrawColor(244, 244, 245);
          doc.line(marginX + 10, ry + 4, pageWidth - marginX - 10, ry + 4);
        }
        ry += rowH;
      }

      return y + cardH + 12;
    }

    if (block.type === 'kv_pair') {
      const gap = 10;
      const colW = (contentWidth - gap) / 2;
      const maxRows = Math.max(block.left.rows.length, block.right.rows.length, 1);
      const rowH = 16;
      const cardH = 26 + maxRows * rowH;

      const pairs = isRtl
        ? [
            { side: block.right, x: marginX },
            { side: block.left, x: marginX + colW + gap },
          ]
        : [
            { side: block.left, x: marginX },
            { side: block.right, x: marginX + colW + gap },
          ];

      for (const { side, x } of pairs) {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(212, 212, 216);
        doc.setLineWidth(0.75);
        doc.roundedRect(x, y, colW, cardH, 6, 6, 'FD');

        doc.setTextColor(11, 11, 11);
        setFontStyle('bold', 9.5);
        drawVisualText(
          doc,
          side.title,
          isRtl ? x + colW - 10 : x + 10,
          y + 15,
          { align: startAlign, isRtl },
        );

        doc.setDrawColor(228, 228, 231);
        doc.line(x + 8, y + 21, x + colW - 8, y + 21);

        let ry = y + 33;
        for (let i = 0; i < side.rows.length; i += 1) {
          const row = side.rows[i];
          doc.setTextColor(63, 63, 70);
          setFontStyle('normal', 8);
          drawVisualText(
            doc,
            row.label,
            isRtl ? x + colW - 10 : x + 10,
            ry,
            { align: startAlign, isRtl },
          );

          applyToneTextColor(doc, row.tone);
          setFontStyle('bold', 8);
          drawVisualText(
            doc,
            row.value,
            isRtl ? x + 10 : x + colW - 10,
            ry,
            { align: endAlign, isRtl },
          );
          if (i < side.rows.length - 1) {
            doc.setDrawColor(244, 244, 245);
            doc.line(x + 10, ry + 4, x + colW - 10, ry + 4);
          }
          ry += rowH;
        }
      }

      return y + cardH + 12;
    }

    if (block.type === 'chart_image') {
      const imgMaxW = Math.min(contentWidth - 16, orientation === 'landscape' ? 460 : 490);
      const imgH = imgMaxW * (290 / 640);
      const boxH = 26 + imgH;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(212, 212, 216);
      doc.setLineWidth(0.75);
      doc.roundedRect(marginX, y, contentWidth, boxH, 6, 6, 'FD');

      doc.setTextColor(11, 11, 11);
      setFontStyle('bold', 9.5);
      drawVisualText(
        doc,
        block.title,
        isRtl ? pageWidth - marginX - 10 : marginX + 10,
        y + 15,
        { align: startAlign, isRtl },
      );

      const imgX = marginX + (contentWidth - imgMaxW) / 2;
      try {
        doc.addImage(block.dataUrl, 'PNG', imgX, y + 20, imgMaxW, imgH);
      } catch {
        // ignore if canvas image missing
      }

      return y + boxH + 12;
    }

    if (block.type === 'interpretation_box') {
      setFontStyle('normal', 8.5);
      const lines = wrapLogicalText(doc, block.text, contentWidth - 20);
      const lineH = 12;
      const boxH = 28 + lines.length * lineH;

      doc.setFillColor(249, 250, 251);
      doc.setDrawColor(212, 212, 216);
      doc.setLineWidth(0.75);
      doc.roundedRect(marginX, y, contentWidth, boxH, 6, 6, 'FD');

      doc.setTextColor(11, 11, 11);
      setFontStyle('bold', 9.5);
      drawVisualText(
        doc,
        block.title,
        isRtl ? pageWidth - marginX - 10 : marginX + 10,
        y + 15,
        { align: startAlign, isRtl },
      );

      doc.setTextColor(39, 39, 42);
      setFontStyle('normal', 8.5);
      let ly = y + 29;
      for (const line of lines) {
        drawVisualText(
          doc,
          line,
          isRtl ? pageWidth - marginX - 10 : marginX + 10,
          ly,
          { align: startAlign, isRtl },
        );
        ly += lineH;
      }

      return y + boxH + 12;
    }

    if (block.type === 'table_chunk') {
      if (block.title) {
        doc.setTextColor(11, 11, 11);
        setFontStyle('bold', 10);
        drawVisualText(doc, block.title, startEdgeX, y, {
          align: startAlign,
          isRtl,
        });
        y += 12;
      }

      const totalWeight = block.columns.reduce((acc, c) => acc + c.widthWeight, 0) || 1;
      const colWidths = block.columns.map(
        (c) => (c.widthWeight / totalWeight) * contentWidth,
      );

      // Compute horizontal positions (reversed for RTL so column 0 sits on the right)
      const colRects: { x: number; w: number }[] = [];
      if (isRtl) {
        let rx = pageWidth - marginX;
        for (const w of colWidths) {
          rx -= w;
          colRects.push({ x: rx, w });
        }
      } else {
        let lx = marginX;
        for (const w of colWidths) {
          colRects.push({ x: lx, w });
          lx += w;
        }
      }

      const resolveAlignAndX = (
        colIdx: number,
        specAlign: 'start' | 'end' | 'center',
      ): { x: number; align: 'left' | 'right' | 'center' } => {
        const rect = colRects[colIdx];
        const pad = 6;
        if (specAlign === 'center') {
          return { x: rect.x + rect.w / 2, align: 'center' };
        }
        const effectiveRight =
          (specAlign === 'start' && isRtl) || (specAlign === 'end' && !isRtl);
        return effectiveRight
          ? { x: rect.x + rect.w - pad, align: 'right' }
          : { x: rect.x + pad, align: 'left' };
      };

      // Table Header
      const hdrH = 20;
      doc.setFillColor(244, 244, 245);
      doc.setDrawColor(212, 212, 216);
      doc.setLineWidth(0.6);
      doc.rect(marginX, y, contentWidth, hdrH, 'FD');

      doc.setTextColor(24, 24, 27);
      setFontStyle('bold', 8);
      block.columns.forEach((col, ci) => {
        const pos = resolveAlignAndX(ci, col.align);
        drawVisualText(doc, col.header, pos.x, y + 13, {
          align: pos.align,
          isRtl,
        });
      });
      y += hdrH;

      // Table Rows
      const rowH = 18;
      block.rows.forEach((row, ri) => {
        if (row.highlight === 'bep') {
          doc.setFillColor(243, 244, 246);
          doc.rect(marginX, y, contentWidth, rowH, 'F');
        } else if (row.highlight === 'total') {
          doc.setFillColor(244, 244, 245);
          doc.rect(marginX, y, contentWidth, rowH, 'F');
        } else if (ri % 2 === 1) {
          doc.setFillColor(250, 250, 251);
          doc.rect(marginX, y, contentWidth, rowH, 'F');
        }

        doc.setDrawColor(228, 228, 231);
        doc.setLineWidth(0.45);
        doc.line(marginX, y + rowH, pageWidth - marginX, y + rowH);

        row.cells.forEach((cell, ci) => {
          const col = block.columns[ci];
          const pos = resolveAlignAndX(ci, col.align);
          applyToneTextColor(doc, cell.tone);
          setFontStyle(cell.bold || row.highlight ? 'bold' : 'normal', 8);
          drawVisualText(doc, cell.text, pos.x, y + 12, {
            align: pos.align,
            isRtl,
            forceLtr: Boolean(cell.isNumeric && !HAS_ARABIC_RE.test(cell.text)),
          });
        });

        y += rowH;
      });

      // Outer border around table body
      doc.setDrawColor(212, 212, 216);
      doc.setLineWidth(0.7);
      doc.rect(
        marginX,
        y - block.rows.length * rowH - hdrH,
        contentWidth,
        hdrH + block.rows.length * rowH,
      );

      if (block.note) {
        y += 11;
        doc.setTextColor(100, 100, 110);
        setFontStyle('normal', 7.5);
        drawVisualText(doc, block.note, startEdgeX, y, {
          align: startAlign,
          isRtl,
        });
      }

      return y + 12;
    }

    return y;
  };

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage('a4', orientation);
    }
    drawPageChrome(page.pageNumber, page.totalPages);
    let cursorY = 74;
    for (const block of page.blocks) {
      cursorY = renderBlock(block, cursorY);
    }
  });

  const blob = doc.output('blob');
  return {
    blob,
    filename: `${meta.slug}.pdf`,
  };
}

export async function exportReportPdf(
  model: ReportDocumentModel,
): Promise<{ blob: Blob; filename: string }> {
  const result = await generateReportPdfBlob(model);
  downloadBlobFile(result.filename, result.blob);
  return result;
}

export function downloadBlobFile(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports a single SavedAnalysis with unified Break-Even Point structure to Excel (.xlsx).
 */
export function exportAnalysisToExcel(
  analysis: SavedAnalysis,
  evaluated: EvaluatedAnalysis,
  currency: CurrencyCode,
  language: Language = 'en',
): void {
  const wb = XLSX.utils.book_new();
  const activeCurrency = analysis.currency || currency;
  const labels = getBreakEvenLabels(language);
  const modeLabel =
    evaluated.analysisTab === 'sales_evaluation'
      ? labels.tabSalesEvaluation
      : labels.tabRequiredUnits;

  const summaryRows: (string | number)[][] = [
    [`BreakPoint — ${labels.title}`, ''],
    ['Name', analysis.title || 'Untitled'],
    ['Mode', modeLabel],
    [
      'Period',
      `${analysis.periodName || analysis.periodDate} (${analysis.periodType})`,
    ],
    ['Currency', activeCurrency],
    ['', ''],
    [labels.fixedCost, evaluated.effectiveFixedCosts],
    [labels.revenuePerUnit, evaluated.sellingPrice],
    [labels.variableCostPerUnit, evaluated.effectiveVariableCost],
    [labels.contributionMarginLabel, evaluated.contributionMargin],
    [
      evaluated.analysisTab === 'sales_evaluation'
        ? labels.unitsSold
        : labels.expectedMonthlyUnits,
      evaluated.expectedUnits,
    ],
    [labels.targetProfitInput, analysis.targetProfit ?? 0],
    ['', ''],
    [labels.breakEvenUnits, evaluated.breakEvenUnits ?? 'N/A'],
    [labels.breakEvenSales, evaluated.breakEvenRevenue ?? 'N/A'],
    [labels.targetVolumeResult, evaluated.targetProfitUnits ?? 'N/A'],
    [labels.targetSalesResult, evaluated.targetProfitSales ?? 'N/A'],
    [labels.monthsToBreakEven, evaluated.monthsToBreakEven ?? 'N/A'],
    ['', ''],
    [labels.results.totalRevenue, evaluated.totalRevenue],
    [labels.results.totalVariableCost, evaluated.totalVariableCost],
    [labels.results.totalCost, evaluated.totalCosts],
    [
      evaluated.netProfit < 0 ? labels.results.loss : labels.results.profit,
      evaluated.netProfit,
    ],
    [labels.marginOfSafetyUnits, evaluated.marginOfSafetyUnits ?? 'N/A'],
    [
      labels.marginOfSafetyPercent,
      evaluated.marginOfSafetyRatio !== null
        ? Number((evaluated.marginOfSafetyRatio * 100).toFixed(1))
        : 'N/A',
    ],
  ];

  if (analysis.fixedCostItems.length > 0) {
    summaryRows.push(['', ''], ['Fixed Cost Sub-Items', '']);
    analysis.fixedCostItems.forEach((item, idx) => {
      summaryRows.push([
        item.label || `Fixed Item #${idx + 1}`,
        item.amount ?? 0,
      ]);
    });
  }

  if (analysis.variableCostItems.length > 0) {
    summaryRows.push(['', ''], ['Variable Cost Sub-Items', '']);
    analysis.variableCostItems.forEach((item, idx) => {
      summaryRows.push([
        item.label || `Variable Item #${idx + 1}`,
        item.amount ?? 0,
      ]);
    });
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 42 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Break-Even Point');

  const tableHeader = [
    labels.tableCols.volume,
    labels.tableCols.revenue,
    labels.tableCols.cost,
    labels.tableCols.profit,
  ];

  const tableData = evaluated.tableRows.map((row) => [
    row.units,
    row.totalRevenue,
    row.totalCosts,
    row.profit,
  ]);
  const wsTable = XLSX.utils.aoa_to_sheet([tableHeader, ...tableData]);
  wsTable['!cols'] = [{ wch: 18 }, { wch: 20 }, { wch: 22 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsTable, 'Table');

  if (evaluated.t5HorizontalColumns.length > 0) {
    const cols = evaluated.t5HorizontalColumns;
    const matrix = [
      [labels.tableCols.volume, ...cols.map((c) => c.volume)],
      [labels.tableCols.revenue, ...cols.map((c) => c.revenue)],
      [labels.tableCols.cost, ...cols.map((c) => c.cost)],
      [labels.tableCols.profit, ...cols.map((c) => c.profit)],
    ];
    const wsMatrix = XLSX.utils.aoa_to_sheet(matrix);
    XLSX.utils.book_append_sheet(wb, wsMatrix, 'Matrix');
  }

  const slug = (analysis.title || analysis.periodName || 'breakpoint-analysis')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-');
  XLSX.writeFile(wb, `${slug}.xlsx`);
}

export function exportBasketToExcel(
  item: SavedMultiProductAnalysis,
  language: Language = 'en',
): void {
  const wb = XLSX.utils.book_new();
  const mp = COPY[language].multiProduct;
  const activeCurrency = item.currency || 'EGP';
  const outcome = evaluateMultiProductBasket(item.fixedCosts, item.products);
  const res = outcome.status === 'valid' ? outcome.results : item.results;

  const summary: (string | number)[][] = [
    [`BreakPoint — ${mp.title}`, ''],
    [mp.basketNameLabel, item.name || mp.defaultBasketName],
    [mp.dateLabel, item.date || '—'],
    [mp.currencyLabel, activeCurrency],
    [mp.fixedCostsLabel, item.fixedCosts ?? 0],
  ];
  if (res) {
    summary.push(
      [mp.kpiWacm, Number(res.wacm.toFixed(4))],
      [mp.kpiTotalUnits, Number(res.bepTotalUnits.toFixed(2))],
      [mp.kpiTotalSales, Number(res.totalBreakEvenSales.toFixed(2))],
    );
  }
  const wsSummary = XLSX.utils.aoa_to_sheet(summary);
  wsSummary['!cols'] = [{ wch: 38 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  if (res) {
    const header = [
      mp.detailProduct,
      mp.colSellingPrice,
      mp.colVariableCost,
      mp.detailUnitCm,
      mp.detailMixPct,
      mp.detailBepUnits,
      mp.detailBepSales,
    ];
    const rows: (string | number)[][] = res.products.map((p) => [
      p.name,
      p.sellingPrice,
      p.variableCost,
      p.unitCm,
      p.mixPct,
      Number(p.bepUnits.toFixed(2)),
      Number(p.bepSales.toFixed(2)),
    ]);
    rows.push([
      mp.totalRowLabel,
      '',
      '',
      '',
      res.totalMixPct,
      Number(res.bepTotalUnits.toFixed(2)),
      Number(res.totalBreakEvenSales.toFixed(2)),
    ]);
    const wsProducts = XLSX.utils.aoa_to_sheet([header, ...rows]);
    wsProducts['!cols'] = header.map(() => ({ wch: 18 }));
    XLSX.utils.book_append_sheet(wb, wsProducts, 'Basket Products');
  }

  const slug = (item.name || 'breakpoint-basket')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-');
  XLSX.writeFile(wb, `${slug}.xlsx`);
}

export function exportScenarioSetToExcel(
  item: SavedScenarioSet,
  language: Language = 'en',
): void {
  const wb = XLSX.utils.book_new();
  const sc = COPY[language].scenarios;
  const cmp = compareScenarioPlans(
    item.planA,
    item.planB,
    item.currency || 'EGP',
    language,
  );

  const rowTitles: Record<string, string> = {
    contribution_margin: sc.rowCm,
    cm_ratio: sc.rowCmRatio,
    bep_units: sc.rowBepUnits,
    bep_value: sc.rowBepValue,
    total_revenue: sc.rowRevenue,
    total_variable_cost: sc.rowTvc,
    total_cost: sc.rowTotalCost,
    net_profit: sc.rowNetProfit,
    margin_of_safety: sc.rowMos,
  };

  const rows: (string | number)[][] = [
    [
      sc.tableHeaderMetric,
      item.planA.name || sc.planALabel,
      item.planB.name || sc.planBLabel,
      sc.tableHeaderDiff,
      'Winner',
    ],
    ...cmp.rows.map((r) => [
      rowTitles[r.key] || r.key,
      r.planAText,
      r.planBText,
      r.diffText,
      r.winner || '—',
    ]),
  ];

  if (cmp.verdictText) {
    rows.push(['', '', '', '', ''], [cmp.verdictText, '', '', '', '']);
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 30 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Scenario Comparison');

  const slug = (item.title || 'breakpoint-scenarios')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/gi, '-');
  XLSX.writeFile(wb, `${slug}.xlsx`);
}

/**
 * Exports a single analysis PDF report using the unified shared white/black layout & Arabic fonts.
 */
export async function exportAnalysisToPdf(
  analysis: SavedAnalysis,
  _evaluated: EvaluatedAnalysis,
  currency: CurrencyCode,
  language: Language,
  userName?: string,
): Promise<void> {
  const model = buildReportDocumentModel({
    source: { kind: 'single', id: analysis.id, item: analysis },
    language,
    defaultCurrency: currency,
    userName,
    orientation: 'portrait',
  });
  await exportReportPdf(model);
}

export function exportComparisonToExcel(
  items: SavedAnalysis[],
  fallbackCurrency: CurrencyCode,
  language: Language = 'en',
): void {
  const wb = XLSX.utils.book_new();
  const labels = getBreakEvenLabels(language);
  const header = [
    'Analysis Name',
    'Period',
    'Period Type',
    'Date',
    'Currency',
    'Mode',
    labels.fixedCost,
    labels.variableCostPerUnit,
    labels.revenuePerUnit,
    'Units',
    labels.breakEvenUnits,
    labels.breakEvenSales,
    labels.results.totalRevenue,
    labels.results.totalCost,
    `${labels.results.profit} / ${labels.results.loss}`,
    labels.marginOfSafetyPercent,
    labels.monthsToBreakEven,
  ];

  const rows = items.map((item) => {
    const ev = evaluateAnalysis(item);
    return [
      item.title || item.periodName || 'Untitled',
      item.periodName || item.periodDate,
      item.periodType,
      item.periodDate,
      item.currency || fallbackCurrency,
      ev.analysisTab === 'sales_evaluation'
        ? labels.tabSalesEvaluation
        : labels.tabRequiredUnits,
      ev.effectiveFixedCosts,
      ev.effectiveVariableCost,
      ev.sellingPrice,
      ev.expectedUnits,
      ev.breakEvenUnits ?? 'N/A',
      ev.breakEvenRevenue ?? 'N/A',
      ev.totalRevenue,
      ev.totalCosts,
      ev.netProfit,
      ev.marginOfSafetyRatio !== null
        ? Number((ev.marginOfSafetyRatio * 100).toFixed(1))
        : 'N/A',
      ev.monthsToBreakEven !== null ? Number(ev.monthsToBreakEven.toFixed(1)) : 'N/A',
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = header.map(() => ({ wch: 16 }));
  XLSX.utils.book_append_sheet(wb, ws, 'Period Comparison');
  XLSX.writeFile(wb, 'breakpoint-period-comparison.xlsx');
}

export async function exportComparisonToPdf(
  items: SavedAnalysis[],
  fallbackCurrency: CurrencyCode,
  language: Language,
  userName?: string,
): Promise<void> {
  const model = buildReportDocumentModel({
    source: {
      kind: 'comparison',
      id: 'period-comparison',
      items,
    },
    language,
    defaultCurrency: fallbackCurrency,
    userName,
    orientation: 'landscape',
  });
  await exportReportPdf(model);
}
