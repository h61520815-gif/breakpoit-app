import { CopyPlus, Eye, X } from 'lucide-react';
import { EvaluatedAnalysis, SavedAnalysis } from '../engines/analysisTypes';
import { COPY } from '../i18n/translations';
import { CurrencyCode, Language } from '../utils/formatters';
import { BreakPointLogo } from './BreakPointLogo';
import { AmbientBackdrop } from './AmbientBackdrop';
import { ResultsScreen } from './screens/ResultsScreen';
import { TableScreen } from './screens/TableScreen';

interface ViewOnlyShareViewProps {
  language: Language;
  currency: CurrencyCode;
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  onSaveCopyToWorkspace: () => void;
  onExitViewOnly: () => void;
}

export function ViewOnlyShareView({
  language,
  currency,
  analysis,
  evaluated,
  onSaveCopyToWorkspace,
  onExitViewOnly,
}: ViewOnlyShareViewProps) {
  const c = COPY[language].common;

  return (
    <div className="relative isolate min-h-dvh w-full max-w-full overflow-x-clip bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AmbientBackdrop />
      <div className="relative z-10 w-full max-w-full">
      <header className="pt-safe sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[var(--bp-container-max)] flex-wrap items-center justify-between gap-3 py-3 pl-[calc(var(--bp-page-px)+env(safe-area-inset-left,0px))] pr-[calc(var(--bp-page-px)+env(safe-area-inset-right,0px))]">
          <div className="flex min-w-0 items-center gap-2.5">
            <BreakPointLogo size={32} />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold text-[var(--text-primary)]">
                {analysis.title || c.untitledAnalysis}
              </p>
              <p className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
                <Eye className="h-3.5 w-3.5 text-[#84A80C] dark:text-[#B6E21E]" />
                <span className="truncate">{c.viewOnlyBanner}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSaveCopyToWorkspace}
              className="lime-sheen-btn flex min-h-[40px] items-center gap-1.5 rounded-[20px] bg-[#B6E21E] px-3.5 text-[12.5px] font-semibold text-[#0B0B0B]"
            >
              <CopyPlus className="h-3.5 w-3.5" />
              <span>{c.copyToWorkspace}</span>
            </button>
            <button
              type="button"
              onClick={onExitViewOnly}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-[12.5px] font-medium text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
              <span>{c.exitViewOnly}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[var(--bp-container-max)] py-[clamp(1rem,2.5vw,1.75rem)] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] pl-[calc(var(--bp-page-px)+env(safe-area-inset-left,0px))] pr-[calc(var(--bp-page-px)+env(safe-area-inset-right,0px))]">
        <div className="grid grid-cols-1 items-start gap-[var(--bp-section-gap)] lg:grid-cols-12">
          <div className="lg:col-span-5">
            <ResultsScreen
              language={language}
              currency={currency}
              analysis={analysis}
              evaluated={evaluated}
              readOnly
              onBack={onExitViewOnly}
              onOpenTable={() => undefined}
            />
          </div>
          <div className="lg:col-span-7">
            <TableScreen
              language={language}
              currency={currency}
              analysis={analysis}
              evaluated={evaluated}
              readOnly
              onBack={onExitViewOnly}
            />
          </div>
        </div>
      </main>
      </div>
    </div>
  );
}
