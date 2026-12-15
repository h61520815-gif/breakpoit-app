import {
  FileSpreadsheet,
  FolderKanban,
  Home,
  Plus,
  User,
} from 'lucide-react';
import { ActiveScreen } from '../engines/analysisTypes';
import { COPY } from '../i18n/translations';
import { Language } from '../utils/formatters';

interface FloatingBottomNavProps {
  language: Language;
  activeScreen: ActiveScreen;
  userInitial: string | null;
  onNavigate: (screen: ActiveScreen) => void;
}

export function FloatingBottomNav({
  language,
  activeScreen,
  userInitial,
  onNavigate,
}: FloatingBottomNavProps) {
  const t = COPY[language].nav;

  const isHome = activeScreen === 'home';
  const isAnalyses =
    activeScreen === 'analyses' ||
    activeScreen === 'results' ||
    activeScreen === 'table' ||
    activeScreen === 'scenarios';
  const isReports = activeScreen === 'reports';
  const isProfile = activeScreen === 'profile' || activeScreen === 'about';

  return (
    <div className="bp-no-print bp-bottom-nav-wrap pointer-events-none fixed inset-x-0 z-40 lg:hidden">
      <nav
        aria-label={t.home}
        className="liquid-glass pointer-events-auto mx-auto grid h-[var(--bp-bottom-nav-h)] max-w-[var(--bp-container-max)] grid-cols-5 items-center rounded-[var(--bp-card-radius)] px-[clamp(0.25rem,1.4vw,0.5rem)] max-[431px]:rounded-[24px] max-[431px]:px-1.5"
      >
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className={`liquid-glass-interactive flex h-full min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-[16px] border border-transparent px-0.5 ${
            isHome
              ? 'font-semibold text-white'
              : 'text-white/85 hover:text-white'
          }`}
        >
          <Home
            className={`h-[clamp(1rem,4.5vw,1.1875rem)] w-[clamp(1rem,4.5vw,1.1875rem)] shrink-0 max-[431px]:h-5 max-[431px]:w-5 ${isHome ? 'text-white' : ''}`}
            strokeWidth={isHome ? 2.2 : 1.75}
          />
          <span className="max-w-full truncate text-[length:var(--bp-bottom-nav-label)] leading-none font-medium whitespace-nowrap">
            {t.home}
          </span>
          <span
            aria-hidden="true"
            className={`h-1 w-1 rounded-full transition-opacity ${
              isHome ? 'bg-[#B6E21E] opacity-100' : 'opacity-0'
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('analyses')}
          className={`liquid-glass-interactive flex h-full min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-[16px] border border-transparent px-0.5 ${
            isAnalyses
              ? 'font-semibold text-white'
              : 'text-white/85 hover:text-white'
          }`}
        >
          <FolderKanban
            className={`h-[clamp(1rem,4.5vw,1.1875rem)] w-[clamp(1rem,4.5vw,1.1875rem)] shrink-0 max-[431px]:h-5 max-[431px]:w-5 ${isAnalyses ? 'text-white' : ''}`}
            strokeWidth={isAnalyses ? 2.2 : 1.75}
          />
          <span className="max-w-full truncate text-[length:var(--bp-bottom-nav-label)] leading-none font-medium whitespace-nowrap">
            {t.analyses}
          </span>
          <span
            aria-hidden="true"
            className={`h-1 w-1 rounded-full transition-opacity ${
              isAnalyses ? 'bg-[#B6E21E] opacity-100' : 'opacity-0'
            }`}
          />
        </button>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => onNavigate('new_analysis')}
            aria-label={t.newShort}
            className="lime-sheen-btn -mt-[clamp(0.5rem,2.2vw,0.95rem)] flex h-[clamp(2.625rem,11vw,3.125rem)] w-[clamp(2.625rem,11vw,3.125rem)] items-center justify-center rounded-full bg-[#B6E21E] text-[#0B0B0E] shadow-[0_6px_18px_rgba(182,226,30,0.38)] max-[431px]:-mt-2.5 max-[431px]:h-12 max-[431px]:w-12"
          >
            <Plus className="h-[clamp(1.25rem,5vw,1.5rem)] w-[clamp(1.25rem,5vw,1.5rem)] max-[431px]:h-5 max-[431px]:w-5" strokeWidth={2.5} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className={`liquid-glass-interactive flex h-full min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-[16px] border border-transparent px-0.5 ${
            isReports
              ? 'font-semibold text-white'
              : 'text-white/85 hover:text-white'
          }`}
        >
          <FileSpreadsheet
            className={`h-[clamp(1rem,4.5vw,1.1875rem)] w-[clamp(1rem,4.5vw,1.1875rem)] shrink-0 max-[431px]:h-5 max-[431px]:w-5 ${isReports ? 'text-white' : ''}`}
            strokeWidth={isReports ? 2.2 : 1.75}
          />
          <span className="max-w-full truncate text-[length:var(--bp-bottom-nav-label)] leading-none font-medium whitespace-nowrap">
            {t.reports}
          </span>
          <span
            aria-hidden="true"
            className={`h-1 w-1 rounded-full transition-opacity ${
              isReports ? 'bg-[#B6E21E] opacity-100' : 'opacity-0'
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className={`liquid-glass-interactive flex h-full min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-[16px] border border-transparent px-0.5 ${
            isProfile
              ? 'font-semibold text-white'
              : 'text-white/85 hover:text-white'
          }`}
        >
          {userInitial ? (
            <span
              className={`flex h-[clamp(1.0625rem,4.5vw,1.25rem)] w-[clamp(1.0625rem,4.5vw,1.25rem)] shrink-0 items-center justify-center rounded-full text-[10px] font-bold uppercase transition-colors max-[431px]:h-5 max-[431px]:w-5 ${
                isProfile
                  ? 'bg-[#B6E21E] text-[#0B0B0E] ring-2 ring-white/55'
                  : 'bg-white/20 text-white ring-1 ring-white/35'
              }`}
            >
              {userInitial}
            </span>
          ) : (
            <User
              className={`h-[clamp(1rem,4.5vw,1.1875rem)] w-[clamp(1rem,4.5vw,1.1875rem)] shrink-0 max-[431px]:h-5 max-[431px]:w-5 ${isProfile ? 'text-white' : ''}`}
              strokeWidth={isProfile ? 2.2 : 1.75}
            />
          )}
          <span className="max-w-full truncate text-[length:var(--bp-bottom-nav-label)] leading-none font-medium whitespace-nowrap">
            {t.profile}
          </span>
          <span
            aria-hidden="true"
            className={`h-1 w-1 rounded-full transition-opacity ${
              isProfile ? 'bg-[#B6E21E] opacity-100' : 'opacity-0'
            }`}
          />
        </button>
      </nav>
    </div>
  );
}
