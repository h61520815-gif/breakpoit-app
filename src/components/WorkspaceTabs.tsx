import { ActiveScreen } from '../engines/analysisTypes';
import { COPY } from '../i18n/translations';
import { Language } from '../utils/formatters';

export type WorkspaceTabId = 'analysis' | 'chart' | 'table';

interface WorkspaceTabsProps {
  language: Language;
  activeTab: WorkspaceTabId;
  onSelectTab: (tab: WorkspaceTabId) => void;
}

export function WorkspaceTabs({
  language,
  activeTab,
  onSelectTab,
}: WorkspaceTabsProps) {
  const t = COPY[language].newAnalysis;

  const tabs: { id: WorkspaceTabId; label: string }[] = [
    { id: 'analysis', label: t.tabAnalysis },
    { id: 'chart', label: t.tabChart },
    { id: 'table', label: t.tabTable },
  ];

  return (
    <div
      role="tablist"
      aria-label="Break-Even Workspace"
      className="grid grid-cols-3 gap-1 rounded-[var(--bp-card-radius)] border border-[var(--border-hairline)] bg-[var(--bg-input)] p-1"
    >
      {tabs.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectTab(tab.id)}
            className={`min-h-[40px] min-w-0 truncate rounded-[clamp(0.875rem,2.2vw,1.125rem)] px-[clamp(0.25rem,1.4vw,0.5rem)] text-[clamp(0.6875rem,2.7vw,0.78125rem)] font-semibold whitespace-nowrap transition-all duration-150 ${
              active
                ? 'liquid-glass-chip text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function screenToWorkspaceTab(screen: ActiveScreen): WorkspaceTabId {
  if (screen === 'results') return 'chart';
  if (screen === 'table') return 'table';
  return 'analysis';
}
