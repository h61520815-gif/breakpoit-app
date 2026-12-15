import { Download, PlusSquare, Share, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Language } from '../utils/formatters';
import { useOnlineStatus, usePWAInstall } from '../utils/usePWAInstall';

interface PWAInstallButtonProps {
  language: Language;
  variant?: 'topbar' | 'mobile' | 'card';
}

const PWA_COPY: Record<
  Language,
  {
    install: string;
    installFull: string;
    installDesc: string;
    iosTitle: string;
    iosStep1: string;
    iosStep2: string;
    iosGotIt: string;
    close: string;
    offline: string;
  }
> = {
  en: {
    install: 'Install',
    installFull: 'Install BreakPoint App',
    installDesc: 'Use BreakPoint offline like a native app on your device.',
    iosTitle: 'Install BreakPoint on iPhone / iPad',
    iosStep1: '1. Tap the Share button in Safari.',
    iosStep2: '2. Scroll down and tap "Add to Home Screen".',
    iosGotIt: 'Got it',
    close: 'Close',
    offline: 'You are offline — saved analyses and calculators remain available.',
  },
  ar: {
    install: 'تثبيت',
    installFull: 'تثبيت تطبيق BreakPoint',
    installDesc: 'استخدم التطبيق على جهازك ويعمل دون اتصال بالإنترنت.',
    iosTitle: 'تثبيت BreakPoint على الآيفون / الآيباد',
    iosStep1: '١. اضغط على زر المشاركة (Share) في سفاري.',
    iosStep2: '٢. مرّر للأسفل واختر "إضافة إلى الشاشة الرئيسية".',
    iosGotIt: 'حسناً',
    close: 'إغلاق',
    offline: 'أنت غير متصل بالإنترنت — التحليلات المحفوظة والحاسبة متاحة.',
  },
  de: {
    install: 'Installieren',
    installFull: 'BreakPoint als App installieren',
    installDesc: 'Nutzen Sie BreakPoint offline wie eine native App auf Ihrem Gerät.',
    iosTitle: 'BreakPoint auf iPhone / iPad installieren',
    iosStep1: '1. Tippen Sie in Safari auf das Teilen-Symbol.',
    iosStep2: '2. Wählen Sie „Zum Home-Bildschirm“.',
    iosGotIt: 'Verstanden',
    close: 'Schließen',
    offline: 'Sie sind offline — gespeicherte Analysen bleiben verfügbar.',
  },
};

export function PWAInstallButton({
  language,
  variant = 'topbar',
}: PWAInstallButtonProps) {
  const { canPromptInstall, showIOSGuide, triggerInstall } = usePWAInstall();
  const [iosModalOpen, setIosModalOpen] = useState(false);
  const t = PWA_COPY[language];

  useEffect(() => {
    if (!iosModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIosModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [iosModalOpen]);

  if (!canPromptInstall && !showIOSGuide) {
    return null;
  }

  const handleClick = async () => {
    if (canPromptInstall) {
      await triggerInstall();
    } else if (showIOSGuide) {
      setIosModalOpen(true);
    }
  };

  return (
    <>
      {variant === 'card' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="liquid-glass-btn flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-start text-white"
        >
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-white">{t.installFull}</p>
            <p className="mt-0.5 text-[11.5px] text-white/75">{t.installDesc}</p>
          </div>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B6E21E] text-[#0B0B0E]">
            <Download className="h-4 w-4" strokeWidth={2.2} />
          </span>
        </button>
      ) : variant === 'mobile' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          aria-label={t.installFull}
          className="liquid-glass-btn flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-3 text-[12px] font-semibold text-white max-[431px]:h-9 max-[431px]:min-h-[36px] max-[431px]:min-w-[36px] max-[431px]:px-2.5"
        >
          <Download className="h-3.5 w-3.5 text-[#B6E21E]" strokeWidth={2.2} />
          <span className="hidden min-[380px]:inline max-[431px]:hidden">{t.install}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          aria-label={t.installFull}
          className="liquid-glass-btn flex h-10 items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-semibold whitespace-nowrap text-white"
        >
          <Download className="h-3.5 w-3.5 text-[#B6E21E]" strokeWidth={2.2} />
          <span>{t.install}</span>
        </button>
      )}

      {iosModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.iosTitle}
          onClick={() => setIosModalOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-4 backdrop-blur-sm sm:items-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass w-full max-w-sm rounded-[24px] p-5 text-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[16px] font-bold text-white">{t.iosTitle}</h2>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                aria-label={t.close}
                className="liquid-glass-interactive flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-white/20 bg-white/10 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-[13px] text-white/90">
              <div className="flex items-center gap-3 rounded-2xl border border-white/12 bg-white/6 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12 text-[#B6E21E]">
                  <Share className="h-4 w-4" />
                </span>
                <span>{t.iosStep1}</span>
              </div>
              <div className="flex items-center gap-3 rounded-2xl border border-white/12 bg-white/6 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12 text-[#B6E21E]">
                  <PlusSquare className="h-4 w-4" />
                </span>
                <span>{t.iosStep2}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIosModalOpen(false)}
              className="lime-sheen-btn mt-4 flex min-h-[44px] w-full items-center justify-center rounded-[18px] bg-[#B6E21E] text-[13.5px] font-semibold text-[#0B0B0E]"
            >
              {t.iosGotIt}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator({ language }: { language: Language }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pt-safe liquid-glass sticky top-0 z-40 border-x-0 border-t-0 px-4 py-2 text-center text-[12px] font-medium text-white"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-center gap-2">
        <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#B6E21E]" />
        <span>{PWA_COPY[language].offline}</span>
      </div>
    </div>
  );
}
