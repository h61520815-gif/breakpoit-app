import {
  Download,
  FileText,
  Loader2,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { COPY } from '../i18n/translations';
import {
  downloadBlobFile,
  exportReportPdf,
  generateReportPdfBlob,
} from '../utils/excelAndPdf';
import {
  ReportBlock,
  ReportDocumentModel,
  ReportOrientation,
  ReportTone,
} from '../utils/reportModel';
import { BREAKPOINT_LOGO_SRC } from './BreakPointLogo';

interface ReportPrintPreviewModalProps {
  open: boolean;
  model: ReportDocumentModel | null;
  orientation: ReportOrientation;
  onChangeOrientation: (orientation: ReportOrientation) => void;
  onClose: () => void;
}

function toneClass(tone: ReportTone | undefined): string {
  if (tone === 'profit') return 'text-[#15803D]';
  if (tone === 'loss') return 'text-[#DC2626]';
  return 'text-[#0B0B0B]';
}

function detectLimitedPrintEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  const noPrintFn = typeof window.print !== 'function';
  return isMobileUa || isStandalone || noPrintFn;
}

function ReportPageContent({
  model,
  pageIndex,
}: {
  model: ReportDocumentModel;
  pageIndex: number;
}) {
  const { meta, pages } = model;
  const page = pages[pageIndex];
  if (!page) return null;

  const isLandscape = meta.orientation === 'landscape';

  const renderBlock = (block: ReportBlock, blockIdx: number) => {
    if (block.type === 'kpi_grid') {
      const cols = Math.min(4, Math.max(1, block.columns || block.items.length));
      const gridColsClass =
        cols === 4
          ? 'grid-cols-2 sm:grid-cols-4'
          : cols === 3
            ? 'grid-cols-1 sm:grid-cols-3'
            : cols === 2
              ? 'grid-cols-2'
              : 'grid-cols-1';
      return (
        <section key={blockIdx} className="bp-print-block space-y-1.5">
          {block.title && (
            <h3 className="text-[11px] font-bold text-[#0B0B0B]">
              {block.title}
            </h3>
          )}
          <div className={`grid gap-2 ${gridColsClass}`}>
            {block.items.map((item, idx) => (
              <div
                key={idx}
                className="rounded-md border border-[#D4D4D8] bg-white px-2.5 py-2"
              >
                <p className="text-[9.5px] font-medium text-[#52525B]">
                  {item.label}
                </p>
                <p
                  dir="ltr"
                  className={`font-num mt-0.5 text-[12px] font-bold ${
                    meta.isRtl ? 'text-right' : 'text-left'
                  } ${toneClass(item.tone)}`}
                >
                  {item.value}
                </p>
                {item.subValue && (
                  <p
                    dir="ltr"
                    className={`font-num text-[9.5px] text-[#52525B] ${
                      meta.isRtl ? 'text-right' : 'text-left'
                    }`}
                  >
                    {item.subValue}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    }

    if (block.type === 'kv_card') {
      return (
        <section
          key={blockIdx}
          className="bp-print-block rounded-md border border-[#D4D4D8] bg-white px-3 py-2"
        >
          <h3 className="border-b border-[#E4E4E7] pb-1 text-[11px] font-bold text-[#0B0B0B]">
            {block.title}
          </h3>
          <div className="divide-y divide-[#F4F4F5]">
            {block.rows.map((row, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-4 py-1 text-[10.5px]"
              >
                <span className="text-[#3F3F46]">{row.label}</span>
                <span
                  dir="ltr"
                  className={`font-num shrink-0 font-semibold ${toneClass(row.tone)}`}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </section>
      );
    }

    if (block.type === 'kv_pair') {
      return (
        <section
          key={blockIdx}
          className="bp-print-block grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        >
          {[block.left, block.right].map((side, sIdx) => (
            <div
              key={sIdx}
              className="rounded-md border border-[#D4D4D8] bg-white px-3 py-2"
            >
              <h3 className="border-b border-[#E4E4E7] pb-1 text-[11px] font-bold text-[#0B0B0B]">
                {side.title}
              </h3>
              <div className="divide-y divide-[#F4F4F5]">
                {side.rows.map((row, rIdx) => (
                  <div
                    key={rIdx}
                    className="flex items-center justify-between gap-3 py-1 text-[10px]"
                  >
                    <span className="text-[#3F3F46]">{row.label}</span>
                    <span
                      dir="ltr"
                      className={`font-num shrink-0 font-semibold ${toneClass(row.tone)}`}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      );
    }

    if (block.type === 'chart_image') {
      return (
        <section
          key={blockIdx}
          className="bp-print-block rounded-md border border-[#D4D4D8] bg-white p-2.5"
        >
          <h3 className="mb-1.5 text-[11px] font-bold text-[#0B0B0B]">
            {block.title}
          </h3>
          <div className="flex justify-center bg-white">
            <img
              src={block.dataUrl}
              alt={block.title}
              className="h-auto w-full max-w-[540px] bg-white object-contain"
            />
          </div>
        </section>
      );
    }

    if (block.type === 'interpretation_box') {
      return (
        <section
          key={blockIdx}
          className="bp-print-block rounded-md border border-[#D4D4D8] bg-[#F9FAFB] px-3 py-2"
        >
          <h3 className="text-[11px] font-bold text-[#0B0B0B]">
            {block.title}
          </h3>
          <p className="mt-1 text-[10.5px] leading-relaxed text-[#27272A]">
            {block.text}
          </p>
        </section>
      );
    }

    if (block.type === 'table_chunk') {
      return (
        <section key={blockIdx} className="bp-print-block space-y-1">
          {block.title && (
            <h3 className="text-[11px] font-bold text-[#0B0B0B]">
              {block.title}
            </h3>
          )}
          <div className="overflow-hidden rounded-md border border-[#D4D4D8] bg-white">
            <table
              dir={meta.isRtl ? 'rtl' : 'ltr'}
              className="w-full border-collapse text-[10px]"
            >
              <thead>
                <tr className="border-b border-[#D4D4D8] bg-[#F4F4F5] text-[#18181B]">
                  {block.columns.map((col, ci) => {
                    const alignCls =
                      col.align === 'center'
                        ? 'text-center'
                        : col.align === 'end'
                          ? 'text-end'
                          : 'text-start';
                    return (
                      <th
                        key={ci}
                        className={`px-2 py-1.5 font-bold ${alignCls}`}
                      >
                        {col.header}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, ri) => {
                  const rowBg =
                    row.highlight === 'bep' || row.highlight === 'total'
                      ? 'bg-[#F3F4F6]'
                      : ri % 2 === 1
                        ? 'bg-[#FAFAFB]'
                        : 'bg-white';
                  return (
                    <tr
                      key={ri}
                      className={`bp-print-row border-b border-[#E4E4E7] last:border-b-0 ${rowBg}`}
                    >
                      {row.cells.map((cell, ci) => {
                        const col = block.columns[ci];
                        const alignCls =
                          col.align === 'center'
                            ? 'text-center'
                            : col.align === 'end'
                              ? 'text-end'
                              : 'text-start';
                        return (
                          <td
                            key={ci}
                            dir={cell.isNumeric ? 'ltr' : undefined}
                            className={`px-2 py-1 ${alignCls} ${
                              cell.isNumeric ? 'font-num' : ''
                            } ${
                              cell.bold || row.highlight
                                ? 'font-bold'
                                : 'font-normal'
                            } ${toneClass(cell.tone)}`}
                          >
                            {cell.text}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {block.note && (
            <p className="text-[9.5px] text-[#52525B]">{block.note}</p>
          )}
        </section>
      );
    }

    return null;
  };

  return (
    <article
      dir={meta.isRtl ? 'rtl' : 'ltr'}
      className={`bp-print-page mx-auto flex flex-col justify-between bg-white text-[#0B0B0B] border border-[#D4D4D8] ${
        isLandscape
          ? 'w-full max-w-[1040px] min-h-[680px]'
          : 'w-full max-w-[760px] min-h-[1040px]'
      } p-6 sm:p-8`}
    >
      <div className="space-y-3.5">
        {/* Report Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#D4D4D8] pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={BREAKPOINT_LOGO_SRC}
              alt="BreakPoint"
              className="h-8 w-8 shrink-0 rounded-md object-cover"
            />
            <div className="min-w-0">
              <h2 className="truncate text-[14px] font-bold text-[#0B0B0B]">
                {meta.reportTitle}
              </h2>
              <p className="truncate text-[10px] text-[#52525B]">
                {[meta.modelTitle, meta.itemTypeBadge, meta.subtitle]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-end text-[9.5px] text-[#52525B]">
            <p dir="ltr" className="font-num font-semibold text-[#0B0B0B]">
              {meta.currencyCode}
            </p>
            <p>{meta.dateTimeText}</p>
            {meta.userName && (
              <p className="font-medium text-[#18181B]">{meta.userName}</p>
            )}
          </div>
        </header>

        {/* Report Body Blocks */}
        <div className="space-y-3">
          {page.blocks.map((block, bIdx) => renderBlock(block, bIdx))}
        </div>
      </div>

      {/* Report Footer on Every Page */}
      <footer
        dir="ltr"
        className="mt-5 flex items-center justify-between border-t border-[#E4E4E7] pt-2 text-[9.5px] text-[#52525B]"
      >
        <span>{meta.footerBrand}</span>
        <span className="font-num font-semibold">
          {page.pageNumber} / {page.totalPages}
        </span>
      </footer>
    </article>
  );
}

export function ReportPrintPreviewModal({
  open,
  model,
  orientation,
  onChangeOrientation,
  onClose,
}: ReportPrintPreviewModalProps) {
  const [busyPdf, setBusyPdf] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [cachedMobilePdf, setCachedMobilePdf] = useState<{
    blob: Blob;
    filename: string;
  } | null>(null);
  const isLimitedPrint = useMemo(() => detectLimitedPrintEnvironment(), []);

  useEffect(() => {
    if (!open || !model) {
      setCachedMobilePdf(null);
      return;
    }
    document.body.classList.add('bp-printing-report');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    let active = true;
    let printTimer: number | undefined;
    if (isLimitedPrint) {
      setBusyPdf(true);
      void generateReportPdfBlob(model)
        .then((res) => {
          if (active) setCachedMobilePdf(res);
        })
        .finally(() => {
          if (active) setBusyPdf(false);
        });
    } else if (typeof window.print === 'function') {
      // Trigger browser print dialog cleanly after preview DOM mounts
      printTimer = window.setTimeout(() => {
        if (active) window.print();
      }, 180);
    }

    return () => {
      active = false;
      if (printTimer !== undefined) window.clearTimeout(printTimer);
      document.body.classList.remove('bp-printing-report');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, model, isLimitedPrint, onClose]);

  if (!open || !model) return null;

  const t = COPY[model.meta.language].reports;
  const c = COPY[model.meta.language].common;

  const handlePrint = () => {
    setShareNote(null);
    if (typeof window.print === 'function') {
      window.print();
    }
  };

  const handleSavePdf = async () => {
    setShareNote(null);
    if (cachedMobilePdf) {
      downloadBlobFile(cachedMobilePdf.filename, cachedMobilePdf.blob);
      return;
    }
    setBusyPdf(true);
    try {
      await exportReportPdf(model);
    } finally {
      setBusyPdf(false);
    }
  };

  const handleSharePdf = async () => {
    setShareNote(null);
    let pdfResult = cachedMobilePdf;
    if (!pdfResult) {
      setBusyPdf(true);
      try {
        pdfResult = await generateReportPdfBlob(model);
        setCachedMobilePdf(pdfResult);
      } finally {
        setBusyPdf(false);
      }
    }
    const { blob, filename } = pdfResult;
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
    };
    if (typeof File !== 'undefined' && typeof nav.share === 'function') {
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (!nav.canShare || nav.canShare({ files: [file] })) {
        try {
          await nav.share({
            title: model.meta.reportTitle,
            files: [file],
          });
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
        }
      }
    }
    downloadBlobFile(filename, blob);
    setShareNote(t.downloadPdfBtn);
  };

  const printPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <div className="bp-print-portal hidden print:block">
            <style>{`@page { size: A4 ${orientation}; margin: 10mm; }`}</style>
            {model.pages.map((p, idx) => (
              <ReportPageContent
                key={`print-${p.pageNumber}`}
                model={model}
                pageIndex={idx}
              />
            ))}
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {printPortal}
      <div
        className="bp-no-print fixed inset-0 z-50 flex flex-col bg-black/75 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label={t.printPreviewTitle}
      >
        {/* Top Toolbar */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-[#0B0B0E] px-4 py-3 text-white">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label={c.close}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
            <div>
              <h2 className="text-[14px] font-semibold">
                {t.printPreviewTitle}
              </h2>
              <p className="text-[11px] text-white/65">
                {model.meta.reportTitle} · {model.pages.length} /{' '}
                {model.pages.length}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Orientation Toggle (Portrait default / Landscape) */}
            <div className="flex items-center rounded-xl border border-white/15 bg-white/10 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => onChangeOrientation('portrait')}
                className={`rounded-lg px-2.5 py-1.5 transition-colors ${
                  orientation === 'portrait'
                    ? 'bg-[#B6E21E] text-[#0B0B0B]'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                {t.orientationPortrait}
              </button>
              <button
                type="button"
                onClick={() => onChangeOrientation('landscape')}
                className={`rounded-lg px-2.5 py-1.5 transition-colors ${
                  orientation === 'landscape'
                    ? 'bg-[#B6E21E] text-[#0B0B0B]'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                {t.orientationLandscape}
              </button>
            </div>

            <button
              type="button"
              disabled={busyPdf}
              onClick={() => void handleSavePdf()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-[12px] font-semibold text-white hover:bg-white/20 disabled:opacity-50"
            >
              {busyPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              <span>{busyPdf ? t.generatingPdf : t.exportPdf}</span>
            </button>

            {isLimitedPrint && (
              <button
                type="button"
                disabled={busyPdf}
                onClick={() => void handleSharePdf()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-[12px] font-semibold text-white hover:bg-white/20 disabled:opacity-50"
              >
                <Share2 className="h-4 w-4" />
                <span>{t.sharePdfBtn}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="lime-sheen-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#B6E21E] px-3.5 text-[12px] font-bold text-[#0B0B0B]"
            >
              <Printer className="h-4 w-4" />
              <span>{t.printAction}</span>
            </button>
          </div>
        </header>

        {/* Mobile / Limited Print Helper Banner */}
        {(isLimitedPrint || shareNote) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#141418] px-4 py-2 text-[11.5px] text-white/85">
            <span>{t.mobilePrintHint}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyPdf}
                onClick={() => void handleSavePdf()}
                className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.downloadPdfBtn}</span>
              </button>
              <button
                type="button"
                disabled={busyPdf}
                onClick={() => void handleSharePdf()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#B6E21E] px-2.5 py-1 text-[11px] font-bold text-[#0B0B0B]"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>{t.sharePdfBtn}</span>
              </button>
            </div>
          </div>
        )}

        {/* Scrollable White A4 Page Canvas */}
        <div className="flex-1 space-y-5 overflow-y-auto bg-[#E4E4E7] p-4 sm:p-6">
          {model.pages.map((p, idx) => (
            <ReportPageContent
              key={`preview-${p.pageNumber}`}
              model={model}
              pageIndex={idx}
            />
          ))}
        </div>
      </div>
    </>
  );
}
