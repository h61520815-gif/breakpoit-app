import { Bell, Moon, Plus, Search, Sparkles, Sun, X } from 'lucide-react';
import { useState } from 'react';
import { ActiveScreen } from '../engines/analysisTypes';
import { COPY } from '../i18n/translations';
import { Language, ThemeMode } from '../utils/formatters';
import { PWAInstallButton } from './PWAInstallControls';

interface DesktopTopBarProps {
  language: Language;
  theme: ThemeMode;
  activeScreen: ActiveScreen;
  userName: string;
  userInitial: string | null;
  authEmail: string | null;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  onToggleTheme: () => void;
  onNavigate: (screen: ActiveScreen) => void;
  onQuickSearchNavigate?: () => void;
  onOpenAi: () => void;
}

export function DesktopTopBar({
  language,
  theme,
  activeScreen,
  userName,
  userInitial,
  authEmail,
  searchQuery,
  onChangeSearch,
  onToggleTheme,
  onNavigate,
  onQuickSearchNavigate,
  onOpenAi,
}: DesktopTopBarProps) {
  const t = COPY[language];
  const [notifOpen, setNotifOpen] = useState(false);

  return (
    <header className="bp-no-print sticky top-0 z-30 hidden h-[4.25rem] border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 backdrop-blur-md lg:block">
      <div className="mx-auto flex h-full max-w-[var(--bp-container-max)] items-center justify-between gap-3 px-[var(--bp-page-px)]">
        {/* Global Quick Search */}
        <div className="relative min-w-0 flex-1 max-w-xs xl:max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              onChangeSearch(e.target.value);
              if (e.target.value.trim() && activeScreen !== 'analyses') {
                if (onQuickSearchNavigate) {
                  onQuickSearchNavigate();
                } else {
                  onNavigate('analyses');
                }
              }
            }}
            placeholder={t.analyses.searchPlaceholder}
            aria-label={t.analyses.searchPlaceholder}
            className="min-h-[44px] w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] ps-9 pe-8 text-[16px] font-medium text-[var(--text-primary)] placeholder:text-[13px] placeholder:text-[var(--text-muted)] focus:border-[#B6E21E] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onChangeSearch('')}
              aria-label={t.common.close}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Utility Controls */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-label={t.home.notificationsTitle}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] text-[var(--text-primary)] transition-colors hover:border-[#B6E21E]/70"
            >
              <Bell className="h-4 w-4" strokeWidth={1.85} />
            </button>

            {notifOpen && (
              <div className="absolute end-0 top-12 z-40 w-72 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3.5 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {t.home.notificationsTitle}
                  </p>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    aria-label={t.common.close}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                  {authEmail ? t.home.notificationsSynced : t.home.notificationsLocal}
                </p>
                {authEmail && (
                  <p
                    dir="ltr"
                    className="mt-2 truncate rounded-lg bg-[var(--bg-input)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    {authEmail}
                  </p>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? t.profile.light : t.profile.dark}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] text-[var(--text-primary)] transition-colors hover:border-[#B6E21E]/70"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-[#B6E21E]" strokeWidth={1.9} />
            ) : (
              <Moon className="h-4 w-4" strokeWidth={1.85} />
            )}
          </button>

          <PWAInstallButton language={language} variant="topbar" />

          <button
            type="button"
            onClick={onOpenAi}
            className="liquid-glass-btn flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-[12.5px] font-semibold whitespace-nowrap text-white"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#B6E21E]" />
            <span>{t.nav.ai}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('new_analysis')}
            className="lime-sheen-btn flex h-10 items-center gap-1.5 rounded-[20px] bg-[#B6E21E] px-4 text-[13px] font-semibold whitespace-nowrap text-[#0B0B0B]"
          >
            <Plus className="h-4 w-4" strokeWidth={2.4} />
            <span>{t.nav.newAnalysis}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('profile')}
            title={userName || t.nav.profile}
            className="liquid-glass flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-bold text-[#B6E21E]"
          >
            {userInitial || (userName.charAt(0) || 'U').toUpperCase()}
          </button>
        </div>
      </div>
    </header>
  );
}
