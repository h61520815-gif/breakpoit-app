import {
  FileSpreadsheet,
  FolderKanban,
  GitCompareArrows,
  Home,
  Info,
  PlusCircle,
  Settings,
} from 'lucide-react';
import { ActiveScreen } from '../engines/analysisTypes';
import { COPY } from '../i18n/translations';
import { Language } from '../utils/formatters';
import { BreakPointLogo } from './BreakPointLogo';

interface DesktopSidebarProps {
  language: Language;
  activeScreen: ActiveScreen;
  userName: string;
  authEmail: string | null;
  onNavigate: (screen: ActiveScreen) => void;
}

export function DesktopSidebar({
  language,
  activeScreen,
  userName,
  authEmail,
  onNavigate,
}: DesktopSidebarProps) {
  const t = COPY[language];
  const initial = (userName.trim() || authEmail || 'U').charAt(0).toUpperCase();

  const items: {
    id: ActiveScreen;
    label: string;
    icon: typeof Home;
    matches?: ActiveScreen[];
  }[] = [
    { id: 'home', label: t.nav.home, icon: Home },
    { id: 'new_analysis', label: t.nav.newAnalysis, icon: PlusCircle },
    { id: 'scenarios', label: t.nav.scenarios, icon: GitCompareArrows },
    {
      id: 'analyses',
      label: t.nav.analyses,
      icon: FolderKanban,
      matches: ['analyses', 'results', 'table'],
    },
    { id: 'reports', label: t.nav.reports, icon: FileSpreadsheet },
    { id: 'profile', label: t.nav.settings, icon: Settings },
    { id: 'about', label: t.nav.about, icon: Info },
  ];

  return (
    <aside
      aria-label={t.brand}
      className="bp-no-print sticky top-0 hidden h-dvh w-[clamp(13.25rem,17.5vw,15.5rem)] shrink-0 flex-col justify-between border-e border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 px-[clamp(0.75rem,1vw,0.875rem)] py-[clamp(1rem,1.6vw,1.25rem)] backdrop-blur-md lg:flex"
    >
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex w-full items-center gap-2.5 rounded-2xl px-2 py-1 text-start transition-opacity hover:opacity-90"
        >
          <BreakPointLogo size={34} />
          <div className="min-w-0">
            <p className="truncate text-[16px] font-bold tracking-tight text-[var(--text-primary)]">
              {t.brand}
            </p>
            <p className="truncate text-[10.5px] font-medium text-[var(--text-muted)]">
              {t.tagline}
            </p>
          </div>
        </button>

        <nav className="space-y-1">
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.matches
              ? item.matches.includes(activeScreen)
              : activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`flex min-h-[42px] w-full items-center gap-3 rounded-[18px] px-3.5 text-[13.5px] whitespace-nowrap transition-all ${
                  active
                    ? 'liquid-glass-chip font-semibold text-white'
                    : 'font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 ${
                    active ? 'text-[#B6E21E]' : ''
                  }`}
                  strokeWidth={active ? 2.1 : 1.75}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <button
        type="button"
        onClick={() => onNavigate('profile')}
        className="flex w-full items-center gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)]/75 p-2.5 text-start transition-colors hover:bg-[var(--bg-input)]"
      >
        <div className="liquid-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-[#B6E21E]">
          {initial}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
            {userName || t.common.defaultName}
          </p>
          <p
            dir="ltr"
            className="truncate text-[11px] text-[var(--text-muted)]"
          >
            {authEmail || '—'}
          </p>
        </div>
      </button>
    </aside>
  );
}
