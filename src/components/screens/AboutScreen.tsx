import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { COPY } from '../../i18n/translations';
import { Language } from '../../utils/formatters';
import { BreakPointLogo } from '../BreakPointLogo';

interface AboutScreenProps {
  language: Language;
  onBack: () => void;
}

export function AboutScreen({ language, onBack }: AboutScreenProps) {
  const t = COPY[language];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-[var(--bp-section-gap)]">
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t.common.back}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
        >
          <ArrowLeft className="h-5 w-5 rtl:scale-x-[-1]" strokeWidth={1.85} />
        </button>

        <h1 className="truncate text-[clamp(1rem,3vw,1.0625rem)] font-semibold text-[var(--text-primary)]">
          {t.about.title}
        </h1>

        <div className="w-[44px]" />
      </header>

      <section className="liquid-glass rounded-[var(--bp-card-radius)] p-[clamp(1.25rem,4vw,2rem)] text-center">
        <BreakPointLogo
          size={72}
          className="mx-auto shadow-lg ring-1 ring-white/12"
        />
        <h2 className="mt-4 text-[clamp(1.25rem,4vw,1.5rem)] font-bold tracking-tight text-white">
          {t.about.appName}
        </h2>
        <p className="mt-2 text-[14px] font-semibold text-[#B6E21E]">
          {t.about.supervisor}
        </p>
        <p className="mt-2 text-[13px] text-white/80">{t.tagline}</p>
      </section>

      <section className="rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-[var(--bp-card-pad)]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-input)] text-[var(--text-primary)]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {t.about.privacyNote}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
