import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calculator,
  Camera,
  Check,
  ChevronDown,
  Copy,
  Eraser,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ClipboardEvent,
  DragEvent,
  Fragment,
  KeyboardEvent,
  PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AI_SKILL_LIST,
  AiEnabledSkillsMap,
  AiSkillId,
  DEFAULT_ENABLED_SKILLS,
} from '../engines/aiSkills';
import {
  AiChatMessage,
  AiChatThread,
  AiExcelImportPreview,
  AiGroundingLink,
  AiMissingFieldKey,
  AiMode,
  AiProposedScenarioValues,
  AiUserMemory,
  AiWhatIfComparisonRow,
} from '../engines/aiTypes';
import {
  ActiveScreen,
  EvaluatedAnalysis,
  MultiProductAssistantContext,
  SavedAnalysis,
} from '../engines/analysisTypes';
import { evaluateAnalysis } from '../engines/evaluateAnalysis';
import {
  buildFinancialRecommendationsReply,
  buildFormulaExplanationReply,
  detectAiQuickActionFromPrompt,
  extractLinkedAnalysisSnapshot,
  getAiQuickActionPrompt,
} from '../engines/aiAnalysisFormatter';
import {
  buildSmartSuggestionChips,
  extractLastingUserFacts,
  tryLocalInstantReply,
} from '../engines/localAiResponder';
import { formatExactCurrency } from '../engines/scenarioComparison';
import { COPY, createEmptyDraft } from '../i18n/translations';
import { exportAnalysisToPdf } from '../utils/excelAndPdf';
import { UnitValue, renderUnitAwareText } from './UnitValue';
import {
  CurrencyCode,
  Language,
  formatCurrency,
  formatNumber,
} from '../utils/formatters';
import {
  detectKeyValueImport,
  guessColumnMapping,
  readSpreadsheetFile,
} from '../utils/spreadsheetParser';

interface AiAssistantDrawerProps {
  open: boolean;
  language: Language;
  currency: CurrencyCode;
  userName?: string;
  activeScreen: ActiveScreen;
  analysis: SavedAnalysis;
  evaluated: EvaluatedAnalysis;
  history: SavedAnalysis[];
  threads: AiChatThread[];
  activeThreadId: string | null;
  userMemory?: AiUserMemory | null;
  enabledSkills?: AiEnabledSkillsMap;
  onToggleSkill?: (skillId: AiSkillId) => void;
  onSelectThread: (threadId: string | null) => void;
  onSaveThread: (thread: AiChatThread) => void;
  onDeleteThread: (threadId: string) => void;
  onUpdateMemory?: (patch: Partial<AiUserMemory>) => void;
  onClearMemory?: () => void;
  onApplyAiProposal: (proposal: AiProposedScenarioValues) => void;
  onOpenNewAnalysisFromAi: (proposal: AiProposedScenarioValues) => void;
  multiProductBreakEven?: MultiProductAssistantContext | null;
  onClose: () => void;
}

interface AiAssistPayload {
  reply?: string;
  usedSkill?: AiSkillId | null;
  missingFields?: AiMissingFieldKey[];
  proposedChange?: AiProposedScenarioValues | null;
  whatIfRows?: AiWhatIfComparisonRow[] | null;
  offerPdfExport?: boolean;
  excelImportPreview?: AiExcelImportPreview | null;
  groundingLinks?: AiGroundingLink[];
  canExplainMore?: boolean;
  errorCode?: string;
  message?: string;
}

interface AiStatusResponse {
  available: boolean;
  model: string;
  missingEnvVars: string[];
}

const MAX_RECORDING_SECONDS = 60;

function isEmbeddedInAppBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return false;
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  const isStandalonePwa =
    Boolean(nav.standalone) ||
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches);
  if (isStandalonePwa) {
    return false;
  }
  const ua = navigator.userAgent || '';
  if (
    /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Snapchat|BytedanceWebview|TikTok|musical_ly|Line\/|MicroMessenger|LinkedInApp|Twitter|; wv\)/i.test(
      ua,
    )
  ) {
    return true;
  }
  if (
    /(iPhone|iPod|iPad).*AppleWebKit/i.test(ua) &&
    !/Safari\//i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)
  ) {
    return true;
  }
  return false;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENT_COUNT = 3;
type AllowedAttachmentMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf';

interface PendingAttachment {
  id: string;
  name: string;
  mimeType: AllowedAttachmentMime;
  size: number;
  dataBase64: string;
  previewUrl?: string;
}

function normalizeAttachmentMime(file: File): AllowedAttachmentMime | null {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'image/jpeg';
  if (mime === 'image/png') return 'image/png';
  if (mime === 'image/webp') return 'image/webp';
  if (mime === 'application/pdf') return 'application/pdf';
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return null;
}

function isSpreadsheetFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.csv') ||
    lower.endsWith('.xls') ||
    lower.endsWith('.xlsx')
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx !== -1 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedAudioMimeType(): string | undefined {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function'
  ) {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/aac',
  ];
  return candidates.find((c) => {
    try {
      return MediaRecorder.isTypeSupported(c);
    } catch {
      return false;
    }
  });
}

function encodeFloat32AsWavBlob(
  chunks: Float32Array[],
  sampleRate: number,
): Blob {
  let totalLength = 0;
  for (const ch of chunks) {
    totalLength += ch.length;
  }
  const buffer = new ArrayBuffer(44 + totalLength * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + totalLength * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, totalLength * 2, true);

  let offset = 44;
  for (const ch of chunks) {
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function formatElapsedTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function prepareTextForSpeech(text: string, isArabic: boolean): string {
  return text
    .replace(/:::formula-card\s*/g, '')
    .replace(/^\s*:::\s*$/gm, '')
    .replace(/^(?:title|eqLabel|eq|subLabel|sub|resLabel|res):\s*/gm, '')
    .replace(/\[\[frac:([^|\]]+)\|([^\]]+)\]\]/g, (_, a: string, b: string) =>
      isArabic ? `${a.trim()} على ${b.trim()}` : `${a.trim()} divided by ${b.trim()}`,
    )
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadSpeechVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve([]);
  }
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
      resolve(window.speechSynthesis.getVoices());
    };
    const onVoices = () => finish();
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
    window.setTimeout(finish, 380);
  });
}

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text);
}

function StackedFraction({ num, den }: { num: string; den: string }) {
  return (
    <span
      dir="ltr"
      className="font-num mx-1 inline-flex flex-col items-center justify-center align-middle leading-[1.15]"
    >
      <span className="border-b border-current px-1.5 pb-[3px] text-center text-[11.5px] font-semibold whitespace-nowrap">
        {num.trim()}
      </span>
      <span className="px-1.5 pt-[3px] text-center text-[11.5px] font-semibold whitespace-nowrap">
        {den.trim()}
      </span>
    </span>
  );
}

function renderMathExpression(expr: string) {
  const parts = expr.split(/(\[\[frac:[^|\]]+\|[^\]]+\]\])/g);
  return parts.map((part, idx) => {
    const fracMatch = part.match(/^\[\[frac:([^|\]]+)\|([^\]]+)\]\]$/);
    if (fracMatch) {
      return (
        <StackedFraction key={idx} num={fracMatch[1]} den={fracMatch[2]} />
      );
    }
    return (
      <span key={idx} dir="ltr" className="font-num whitespace-pre-wrap">
        {part}
      </span>
    );
  });
}

function renderTextWithLtrNumbers(segment: string) {
  return renderUnitAwareText(segment);
}

function renderInlineParts(line: string) {
  const parts = line.split(/(\[\[frac:[^|\]]+\|[^\]]+\]\]|\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, pIdx) => {
    const fracMatch = part.match(/^\[\[frac:([^|\]]+)\|([^\]]+)\]\]$/);
    if (fracMatch) {
      return (
        <StackedFraction key={pIdx} num={fracMatch[1]} den={fracMatch[2]} />
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={pIdx}
          className="font-semibold text-[var(--text-primary)]"
        >
          {renderTextWithLtrNumbers(part.slice(2, -2))}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={pIdx}
          dir="ltr"
          className="font-num inline-block rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--text-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={pIdx}>{renderTextWithLtrNumbers(part)}</Fragment>;
  });
}

function renderFormattedText(text: string) {
  const lines = text.split(/\n/);
  const blocks: Array<
    | { kind: 'line'; text: string }
    | { kind: 'table'; headers: string[]; rows: string[][] }
    | {
        kind: 'formula-card';
        title: string;
        eqLabel: string;
        eq: string;
        subLabel: string;
        sub: string;
        resLabel: string;
        res: string;
      }
  > = [];

  let i = 0;
  while (i < lines.length) {
    const cur = lines[i];
    const next = lines[i + 1] ?? '';

    if (cur.trim() === ':::formula-card') {
      const card = {
        kind: 'formula-card' as const,
        title: '',
        eqLabel: '',
        eq: '',
        subLabel: '',
        sub: '',
        resLabel: '',
        res: '',
      };
      i++;
      while (i < lines.length && lines[i].trim() !== ':::') {
        const line = lines[i];
        const colonIdx = line.indexOf(':');
        if (colonIdx !== -1) {
          const key = line.slice(0, colonIdx).trim();
          const val = line.slice(colonIdx + 1).trim();
          if (key === 'title') card.title = val;
          else if (key === 'eqLabel') card.eqLabel = val;
          else if (key === 'eq') card.eq = val;
          else if (key === 'subLabel') card.subLabel = val;
          else if (key === 'sub') card.sub = val;
          else if (key === 'resLabel') card.resLabel = val;
          else if (key === 'res') card.res = val;
        }
        i++;
      }
      if (i < lines.length && lines[i].trim() === ':::') {
        i++;
      }
      blocks.push(card);
      continue;
    }

    const isPipeLine = (s: string) => s.trim().startsWith('|') && s.trim().includes('|');
    const isSepLine = (s: string) =>
      /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(s.trim());

    if (isPipeLine(cur) && isSepLine(next)) {
      const splitRow = (s: string) =>
        s
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitRow(cur);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && isPipeLine(lines[i])) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push({ kind: 'table', headers, rows });
    } else {
      blocks.push({ kind: 'line', text: cur });
      i++;
    }
  }

  return blocks.map((blk, bIdx) => {
    if (blk.kind === 'formula-card') {
      return (
        <div
          key={bIdx}
          className="my-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5"
        >
          {blk.title && (
            <div className="mb-2 text-[12.5px] font-bold text-[var(--text-primary)]">
              {renderInlineParts(blk.title)}
            </div>
          )}
          <div className="space-y-1.5">
            {blk.eq && (
              <div className="rounded-xl bg-[var(--bg-input)] px-2.5 py-1.5">
                {blk.eqLabel && (
                  <div className="mb-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                    {blk.eqLabel}
                  </div>
                )}
                <div
                  dir="ltr"
                  className="font-num flex flex-wrap items-center gap-y-1 text-left text-[12px] font-medium text-[var(--text-primary)]"
                >
                  {renderMathExpression(blk.eq)}
                </div>
              </div>
            )}
            {blk.sub && (
              <div className="rounded-xl bg-[var(--bg-input)] px-2.5 py-1.5">
                {blk.subLabel && (
                  <div className="mb-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                    {blk.subLabel}
                  </div>
                )}
                <div
                  dir="ltr"
                  className="font-num flex flex-wrap items-center gap-y-1 text-left text-[12px] font-medium text-[var(--text-primary)]"
                >
                  {renderMathExpression(blk.sub)}
                </div>
              </div>
            )}
            {blk.res && (
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
                {blk.resLabel && (
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    {blk.resLabel}
                  </span>
                )}
                <span
                  dir="ltr"
                  className="font-num text-[13px] font-bold text-[var(--text-primary)]"
                >
                  {renderUnitAwareText(blk.res)}
                </span>
              </div>
            )}
          </div>
        </div>
      );
    }

    if (blk.kind === 'table') {
      return (
        <div
          key={bIdx}
          className="my-2 overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        >
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-input)]">
              <tr>
                {blk.headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-2.5 py-1.5 text-start font-semibold whitespace-nowrap text-[var(--text-secondary)]"
                  >
                    {renderInlineParts(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {blk.rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-2.5 py-2 align-top text-start text-[var(--text-primary)]"
                    >
                      {renderInlineParts(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    const isSpacerAroundCard =
      blk.text.trim() === '' &&
      (blocks[bIdx - 1]?.kind === 'formula-card' ||
        blocks[bIdx + 1]?.kind === 'formula-card');
    if (isSpacerAroundCard) {
      return null;
    }

    return (
      <Fragment key={bIdx}>
        {renderInlineParts(blk.text)}
        {bIdx < blocks.length - 1 && blocks[bIdx + 1]?.kind === 'line' && <br />}
      </Fragment>
    );
  });
}

function evaluateProposalMetrics(
  baseAnalysis: SavedAnalysis,
  proposal: AiProposedScenarioValues,
  language: Language,
  currency: CurrencyCode,
): EvaluatedAnalysis {
  const seed =
    proposal.actionType === 'open_new_analysis'
      ? {
          ...createEmptyDraft(language, currency),
          modelType: 'breakeven' as const,
        }
      : { ...baseAnalysis };

  const fixedCosts =
    proposal.fixedCosts !== undefined && proposal.fixedCosts !== null
      ? proposal.fixedCosts
      : proposal.actionType === 'apply_to_analysis'
        ? evaluateAnalysis(baseAnalysis).effectiveFixedCosts
        : null;

  const variableCostPerUnit =
    proposal.variableCostPerUnit !== undefined &&
    proposal.variableCostPerUnit !== null
      ? proposal.variableCostPerUnit
      : proposal.actionType === 'apply_to_analysis'
        ? evaluateAnalysis(baseAnalysis).effectiveVariableCost
        : null;

  const sellingPricePerUnit =
    proposal.sellingPricePerUnit !== undefined &&
    proposal.sellingPricePerUnit !== null
      ? proposal.sellingPricePerUnit
      : proposal.actionType === 'apply_to_analysis'
        ? baseAnalysis.sellingPricePerUnit
        : null;

  const expectedUnitsToSell =
    proposal.expectedUnitsToSell !== undefined &&
    proposal.expectedUnitsToSell !== null
      ? proposal.expectedUnitsToSell
      : proposal.expectedMonthlyUnits !== undefined &&
          proposal.expectedMonthlyUnits !== null
        ? proposal.expectedMonthlyUnits
        : proposal.actionType === 'apply_to_analysis'
          ? baseAnalysis.expectedUnitsToSell
          : null;

  const expectedMonthlyUnits =
    proposal.expectedMonthlyUnits !== undefined &&
    proposal.expectedMonthlyUnits !== null
      ? proposal.expectedMonthlyUnits
      : proposal.actionType === 'apply_to_analysis'
        ? baseAnalysis.expectedMonthlyUnits
        : expectedUnitsToSell;

  const targetProfit =
    proposal.targetProfit !== undefined && proposal.targetProfit !== null
      ? proposal.targetProfit
      : proposal.actionType === 'apply_to_analysis'
        ? baseAnalysis.targetProfit
        : null;

  const candidate: SavedAnalysis = {
    ...seed,
    modelType: 'breakeven',
    useItemizedFixed: false,
    useItemizedVariable: false,
    useItemizedHarvard: false,
    fixedCostItems: [],
    variableCostItems: [],
    fixedCosts,
    variableCostPerUnit,
    sellingPricePerUnit,
    expectedUnitsToSell,
    expectedMonthlyUnits,
    targetProfit,
  };
  return evaluateAnalysis(candidate);
}

export function AiAssistantDrawer({
  open,
  language,
  currency,
  userName = '',
  activeScreen,
  analysis,
  evaluated,
  history,
  threads,
  activeThreadId,
  userMemory = null,
  enabledSkills,
  onToggleSkill,
  onSelectThread,
  onSaveThread,
  onDeleteThread,
  onUpdateMemory,
  onClearMemory,
  onApplyAiProposal,
  onOpenNewAnalysisFromAi,
  multiProductBreakEven = null,
  onClose,
}: AiAssistantDrawerProps) {
  const t = COPY[language].ai;
  const c = COPY[language].common;
  const isRtl = language === 'ar';
  const greetingName = userName.trim() || c.defaultName;
  const welcomeSupervisorMessage =
    language === 'ar'
      ? `أهلا ${greetingName}، أنا مساعد BreakPoint الذكي. المشروع تحت إشراف دكتور محمود رجب زقزوق. اختار نوع سؤالك وأنا معاك.`
      : language === 'de'
        ? `Hallo ${greetingName}, ich bin der BreakPoint-KI-Assistent. Dieses Projekt steht unter der Leitung von Dr. Mahmoud Ragab Zakzouk. Wähle deinen Fragetyp und ich helfe dir.`
        : `Hi ${greetingName}, I'm the BreakPoint AI assistant. This project is under the supervision of Dr. Mahmoud Ragab Zakzouk. Choose your question type and I'll help.`;

  const activeThread = useMemo(
    () => threads.find((th) => th.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );

  const [localSkills, setLocalSkills] = useState<AiEnabledSkillsMap>(() => ({
    ...DEFAULT_ENABLED_SKILLS,
  }));
  const activeSkills = enabledSkills ?? localSkills;
  const handleToggleSkill = (skillId: AiSkillId) => {
    if (onToggleSkill) {
      onToggleSkill(skillId);
      return;
    }
    setLocalSkills((prev) => ({ ...prev, [skillId]: !prev[skillId] }));
  };

  const [mode, setMode] = useState<AiMode>(activeThread?.mode ?? 'my_data');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [externalFileName, setExternalFileName] = useState<string | null>(null);
  const [externalFileSummary, setExternalFileSummary] = useState<string>('');
  const [externalSpreadsheetMeta, setExternalSpreadsheetMeta] = useState<{
    fileName: string;
    sheetName: string;
    headers: string[];
    rows: string[][];
    detectedKeyValue: unknown;
    guessedMapping: ReturnType<typeof guessColumnMapping>;
  } | null>(null);

  const [statusLoading, setStatusLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [streamingMsg, setStreamingMsg] = useState<AiChatMessage | null>(null);
  const [memoryClearedNotice, setMemoryClearedNotice] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [exportedPdfMsgIds, setExportedPdfMsgIds] = useState<
    Record<string, boolean>
  >({});
  const [appliedProposalMsgIds, setAppliedProposalMsgIds] = useState<
    Record<string, boolean>
  >({});

  // Quick-fill state keyed by assistant message id
  const [quickFillValues, setQuickFillValues] = useState<
    Record<string, Partial<Record<AiMissingFieldKey, string>>>
  >({});

  // Session cache keyed by mode + normalized prompt + active analysis signature + last turn
  const responseCacheRef = useRef<Map<string, AiAssistPayload>>(new Map());
  const manualNewChatRef = useRef(false);
  const lastAutoLoadedKeyRef = useRef<string>('');
  const streamingMsgRef = useRef<AiChatMessage | null>(null);
  const streamingBaseRef = useRef<{
    baseMessages: AiChatMessage[];
    mode: AiMode;
    thread: AiChatThread | null;
    title: string;
  } | null>(null);

  // Voice recording + transcription state (MediaRecorder + Web Audio WAV fallback -> Gemini)
  const [recordingState, setRecordingState] = useState<
    'idle' | 'recording' | 'transcribing'
  >('idle');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<{
    message: string;
    canRetry: boolean;
  } | null>(null);
  const voiceNoticeTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const wavRecorderRef = useRef<{
    audioCtx: AudioContext;
    source: MediaStreamAudioSourceNode;
    processor: ScriptProcessorNode;
    gain: GainNode;
    chunks: Float32Array[];
    sampleRate: number;
  } | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartAtRef = useRef<number>(0);
  const recordingCancelledRef = useRef<boolean>(false);
  const pendingAudioRetryRef = useRef<{ base64: string; mimeType: string } | null>(
    null,
  );

  // Read-aloud TTS state
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [ttsNotice, setTtsNotice] = useState<{
    msgId: string;
    text: string;
  } | null>(null);
  const ttsSessionRef = useRef(0);

  // Multimodal attachments (+ menu, drag & drop, desktop paste, previews)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingAttachment[]
  >([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDragOverDrawer, setIsDragOverDrawer] = useState(false);
  const [dismissedExtractionMsgIds, setDismissedExtractionMsgIds] = useState<
    Record<string, boolean>
  >({});

  // Mobile keyboard & swipe-to-close support
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const attachMenuContainerRef = useRef<HTMLDivElement | null>(null);
  const dragDepthRef = useRef(0);

  // Sync mode when switching saved threads
  useEffect(() => {
    if (activeThread) {
      setMode(activeThread.mode);
    }
  }, [activeThread]);

  // Auto-load the latest saved chat linked to the currently open analysis when opening or switching analysis
  useEffect(() => {
    if (!open) {
      manualNewChatRef.current = false;
      lastAutoLoadedKeyRef.current = '';
      return;
    }
    if (manualNewChatRef.current) return;
    const key = `${analysis.id}:${threads.length}`;
    if (lastAutoLoadedKeyRef.current === `${analysis.id}:loaded`) return;

    const matching = threads.find((th) => th.analysisId === analysis.id);
    if (matching) {
      lastAutoLoadedKeyRef.current = `${analysis.id}:loaded`;
      if (matching.id !== activeThreadId) {
        onSelectThread(matching.id);
      }
    } else if (activeThread && activeThread.analysisId && activeThread.analysisId !== analysis.id) {
      // Switched to a different analysis that has no saved chat yet
      lastAutoLoadedKeyRef.current = key;
      onSelectThread(null);
    }
  }, [open, analysis.id, threads, activeThread, activeThreadId, onSelectThread]);

  const checkAiStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/ai/status');
      if (!res.ok) {
        setAiStatus({
          available: false,
          model: 'gemini-4-hydrogen',
          missingEnvVars: ['GEMINI_API_KEY'],
        });
      } else {
        const data = (await res.json()) as AiStatusResponse;
        setAiStatus(data);
      }
    } catch {
      setAiStatus({
        available: false,
        model: 'gemini-4-hydrogen',
        missingEnvVars: ['GEMINI_API_KEY'],
      });
    } finally {
      setStatusLoading(false);
    }
  }, []);

  // Warm up the server Gemini client as soon as the assistant opens
  useEffect(() => {
    if (!open) return;
    void fetch('/api/ai/warmup', { method: 'POST' }).catch(() => {});
    if ((!aiStatus || !aiStatus.available) && !statusLoading) {
      void checkAiStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Close with Esc on desktop
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modeMenuOpen) {
          setModeMenuOpen(false);
        } else if (skillsOpen) {
          setSkillsOpen(false);
        } else if (historyOpen) {
          setHistoryOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, modeMenuOpen, skillsOpen, historyOpen, onClose]);

  // Mobile visualViewport tracking so on-screen keyboard never covers the input box
  useEffect(() => {
    if (!open) {
      setViewportHeight(null);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setViewportHeight(vv.height);
      window.setTimeout(() => {
        listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
    };
    update();
    vv.addEventListener('resize', update);
    return () => {
      vv.removeEventListener('resize', update);
    };
  }, [open]);

  // Scroll to bottom when messages or streamed text change
  const baseMessagesList = activeThread?.messages ?? [];
  const messages = useMemo(
    () => (streamingMsg ? [...baseMessagesList, streamingMsg] : baseMessagesList),
    [baseMessagesList, streamingMsg],
  );
  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, messages.length, streamingMsg?.text, sending]);

  // Auto-resize multi-line composer
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [prompt]);

  // Close attachment "+" menu when clicking outside
  useEffect(() => {
    if (!attachMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        attachMenuContainerRef.current &&
        !attachMenuContainerRef.current.contains(e.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [attachMenuOpen]);

  // Release microphone tracks, timers, and Web Audio fallback resources
  const stopMediaTracks = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (wavRecorderRef.current) {
      const wav = wavRecorderRef.current;
      wavRecorderRef.current = null;
      try {
        wav.processor.onaudioprocess = null;
        wav.source.disconnect();
        wav.processor.disconnect();
        wav.gain.disconnect();
      } catch {
        // ignore
      }
      void wav.audioCtx.close().catch(() => {});
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // ignore
        }
      });
      mediaStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setAttachMenuOpen(false);
      setIsDragOverDrawer(false);
      dragDepthRef.current = 0;

      if (voiceNoticeTimerRef.current !== null) {
        window.clearTimeout(voiceNoticeTimerRef.current);
        voiceNoticeTimerRef.current = null;
      }

      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        recordingCancelledRef.current = true;
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaRecorderRef.current = null;
      stopMediaTracks();
      setRecordingState('idle');
      setRecordingSeconds(0);
      setVoiceError(null);

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        ttsSessionRef.current += 1;
        window.speechSynthesis.cancel();
      }
      setSpeakingMsgId(null);
      setTtsNotice(null);
    }
  }, [open, stopMediaTracks]);

  const pendingAttachmentsRef = useRef<PendingAttachment[]>([]);
  useEffect(() => {
    pendingAttachmentsRef.current = pendingAttachments;
  }, [pendingAttachments]);

  useEffect(() => {
    return () => {
      stopMediaTracks();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      pendingAttachmentsRef.current.forEach((a) => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
    };
  }, [stopMediaTracks]);

  const analysisSignature = useMemo(
    () =>
      [
        language,
        currency,
        analysis.id,
        analysis.analysisTab,
        analysis.currency,
        analysis.fixedCosts ?? '',
        analysis.variableCostPerUnit ?? '',
        analysis.sellingPricePerUnit ?? '',
        analysis.expectedUnitsToSell ?? '',
        analysis.expectedMonthlyUnits ?? '',
        analysis.targetProfit ?? '',
        analysis.fixedCostItems.map((x) => `${x.id}:${x.amount ?? ''}`).join(','),
        analysis.variableCostItems.map((x) => `${x.id}:${x.amount ?? ''}`).join(','),
        evaluated.effectiveFixedCosts ?? '',
        evaluated.effectiveVariableCost ?? '',
        evaluated.contributionMargin ?? '',
        evaluated.breakEvenUnits ?? '',
        evaluated.targetProfitUnits ?? '',
        evaluated.marginOfSafetyUnits ?? '',
        evaluated.monthsToBreakEven ?? '',
        evaluated.netProfit ?? '',
        multiProductBreakEven ? JSON.stringify(multiProductBreakEven) : 'single',
      ].join('|'),
    [analysis, evaluated, language, currency, multiProductBreakEven],
  );

  const linkedSnap = useMemo(
    () => extractLinkedAnalysisSnapshot(analysis, evaluated, currency),
    [analysis, evaluated, currency],
  );

  // Auto-refresh any formula / recommendation replies in the active chat whenever analysis values or language change
  useEffect(() => {
    if (multiProductBreakEven) return;
    if (!activeThread || activeThread.messages.length === 0) return;
    let changed = false;
    const activeCurr = analysis.currency || currency;
    const nextMessages = activeThread.messages.map((msg, idx, arr) => {
      if (msg.role !== 'assistant' || msg.error || msg.isStreaming) {
        return msg;
      }
      let prevUser: AiChatMessage | undefined;
      for (let j = idx - 1; j >= 0; j--) {
        if (arr[j]?.role === 'user') {
          prevUser = arr[j];
          break;
        }
      }
      if (!prevUser) return msg;
      const action = detectAiQuickActionFromPrompt(prevUser.text);
      if (!action) return msg;

      const refreshedText =
        action === 'explain_formulas'
          ? buildFormulaExplanationReply({
              analysis,
              evaluated,
              language,
              currency: activeCurr,
            })
          : buildFinancialRecommendationsReply({
              analysis,
              evaluated,
              language,
              currency: activeCurr,
            });

      if (refreshedText !== msg.text) {
        changed = true;
        return { ...msg, text: refreshedText };
      }
      return msg;
    });

    if (changed) {
      onSaveThread({
        ...activeThread,
        messages: nextMessages,
        updatedAt: new Date().toISOString(),
      });
    }
  }, [analysisSignature, language, analysis, evaluated, currency, activeThread, onSaveThread, multiProductBreakEven]);

  // Build focused minimal context strictly from live screen state; history ONLY when explicitly comparing saved periods
  const buildFocusedContextData = useCallback(
    (queryText: string, activeMode: AiMode) => {
      const snap = extractLinkedAnalysisSnapshot(analysis, evaluated, currency);
      const needsTable =
        /(table|row|rows|matrix|sensitivity|schedule|جدول|صف|صفوف|مصفوفة|حساسية|tabelle|zeile|matrix)/i.test(
          queryText,
        );
      const needsHistory =
        activeMode === 'my_data' &&
        /(compar|previous\s+period|other\s+period|saved\s+(?:analys|period)|history|trend\s+across|قارن|مقارنة|الفترة\s+السابقة|الفترات\s+المحفوظ|التحليلات\s+المحفوظ|vergleichen|verlauf)/i.test(
          queryText,
        );

      const recentSavedPeriods = needsHistory
        ? history.slice(0, 12).map((item) => {
            const ev = evaluateAnalysis(item);
            return {
              id: item.id,
              title: item.title || item.periodName || c.untitledAnalysis,
              analysisTab: ev.analysisTab,
              periodType: item.periodType,
              periodName: item.periodName,
              periodDate: item.periodDate,
              currency: item.currency,
              fixedCosts: ev.effectiveFixedCosts,
              variableCostPerUnit: ev.effectiveVariableCost,
              sellingPricePerUnit: ev.sellingPrice,
              expectedUnitsToSell: item.expectedUnitsToSell,
              expectedMonthlyUnits: ev.effectiveMonthlyUnits,
              targetProfit: item.targetProfit,
              breakEvenUnits: ev.breakEvenUnits,
              totalRevenue: ev.totalRevenue,
              totalCosts: ev.totalCosts,
              netProfit: ev.netProfit,
              marginOfSafetyPct:
                ev.marginOfSafetyRatio !== null ? ev.marginOfSafetyRatio * 100 : null,
              monthsToBreakEven: ev.monthsToBreakEven,
            };
          })
        : undefined;

      return {
        activeScreen,
        activeAnalysis: {
          id: analysis.id,
          title: analysis.title || c.untitledAnalysis,
          analysisTab: evaluated.analysisTab,
          periodType: analysis.periodType,
          periodName: analysis.periodName,
          periodDate: analysis.periodDate,
          currency: snap.currency,
          inputs: {
            fixedCosts: snap.fc,
            variableCostPerUnit: snap.vc,
            sellingPricePerUnit: snap.r,
            expectedUnitsToSell: snap.q,
            expectedMonthlyUnits: snap.monthlySales,
            targetProfit: snap.targetProfit,
            fixedCostItemsCount: analysis.fixedCostItems.length,
            variableCostItemsCount: analysis.variableCostItems.length,
          },
          evaluated: {
            hasCoreInputs: evaluated.hasCoreInputs,
            hasChartInputs: evaluated.hasChartInputs,
            isViable: evaluated.isViable,
            effectiveFixedCosts: snap.fc,
            effectiveVariableCost: snap.vc,
            sellingPrice: snap.r,
            contributionMargin: evaluated.contributionMargin,
            breakEvenUnits: evaluated.breakEvenUnits,
            breakEvenRevenue: evaluated.breakEvenRevenue,
            totalRevenue: evaluated.totalRevenue,
            totalCosts: evaluated.totalCosts,
            netProfit: evaluated.netProfit,
            marginOfSafetyUnits: evaluated.marginOfSafetyUnits,
            marginOfSafetyRatio: evaluated.marginOfSafetyRatio,
            monthsToBreakEven: evaluated.monthsToBreakEven,
          },
          ...(needsTable
            ? {
                tableRows: evaluated.tableRows.slice(0, 21).map((r) => ({
                  units: r.units,
                  totalRevenue: r.totalRevenue,
                  totalCosts: r.totalCosts,
                  profit: r.profit,
                  isBreakEvenRow: r.isBreakEvenRow,
                })),
                sensitivityColumns: evaluated.t5HorizontalColumns.slice(0, 12),
              }
            : {}),
        },
        savedPeriodsCount: history.length,
        ...(recentSavedPeriods ? { recentSavedPeriods } : {}),
        ...(activeMode === 'my_data' && multiProductBreakEven
          ? { multiProductBreakEven }
          : {}),
        ...(activeMode === 'external' && externalSpreadsheetMeta
          ? { externalSpreadsheet: externalSpreadsheetMeta }
          : {}),
      };
    },
    [
      activeScreen,
      analysis,
      evaluated,
      currency,
      history,
      c.untitledAnalysis,
      multiProductBreakEven,
      externalSpreadsheetMeta,
    ],
  );

  const commitMessagesToThread = useCallback(
    (
      nextMessages: AiChatMessage[],
      threadMode: AiMode,
      existingThread: AiChatThread | null,
      fallbackTitle: string,
      summaryOverride?: { summary: string; summaryMessageCount: number },
    ): AiChatThread => {
      const now = new Date().toISOString();
      const updated: AiChatThread = existingThread
        ? {
            ...existingThread,
            analysisId: existingThread.analysisId ?? analysis.id,
            mode: threadMode,
            title:
              existingThread.title ||
              fallbackTitle.slice(0, 60) ||
              t.title,
            ...(summaryOverride
              ? {
                  summary: summaryOverride.summary,
                  summaryMessageCount: summaryOverride.summaryMessageCount,
                }
              : {}),
            messages: nextMessages,
            updatedAt: now,
          }
        : {
            id: `chat-${Date.now()}`,
            analysisId: analysis.id,
            mode: threadMode,
            title: fallbackTitle.slice(0, 60) || t.title,
            summary: summaryOverride?.summary ?? '',
            summaryMessageCount: summaryOverride?.summaryMessageCount ?? 0,
            messages: nextMessages,
            createdAt: now,
            updatedAt: now,
          };
      onSaveThread(updated);
      onSelectThread(updated.id);
      return updated;
    },
    [analysis.id, onSaveThread, onSelectThread, t.title],
  );

  const maybeRefreshThreadSummary = useCallback(
    (thread: AiChatThread) => {
      const total = thread.messages.length;
      const lastCount = thread.summaryMessageCount ?? 0;
      if (total < 10 || total - lastCount < 10) return;

      const recentSlice = thread.messages.slice(-12).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      void fetch('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previousSummary: thread.summary || '',
          messages: recentSlice,
          language,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { summary?: string } | null) => {
          if (!data?.summary) return;
          onSaveThread({
            ...thread,
            summary: data.summary.slice(0, 3500),
            summaryMessageCount: total,
            updatedAt: new Date().toISOString(),
          });
        })
        .catch(() => {});
    },
    [language, onSaveThread],
  );

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    const partial = streamingMsgRef.current;
    const baseCtx = streamingBaseRef.current;
    if (partial && partial.text.trim() && baseCtx) {
      const finalized: AiChatMessage = {
        ...partial,
        isStreaming: false,
      };
      commitMessagesToThread(
        [...baseCtx.baseMessages, finalized],
        baseCtx.mode,
        baseCtx.thread,
        baseCtx.title,
      );
    }
    streamingMsgRef.current = null;
    streamingBaseRef.current = null;
    setStreamingMsg(null);
    setSending(false);
  }, [commitMessagesToThread]);

  const sendRequest = useCallback(
    async (
      overrideMode?: AiMode,
      overridePrompt?: string,
      options?: {
        retryUserMessageId?: string;
        extraExternalText?: string;
        explainMore?: boolean;
      },
    ) => {
      const activeMode = overrideMode ?? mode;
      const textToSend = (overridePrompt ?? prompt).trim();
      const attachedText = (
        options?.extraExternalText ?? externalFileSummary
      ).trim();
      const attachmentsToSend = options?.retryUserMessageId
        ? []
        : pendingAttachments;

      if (
        !textToSend &&
        attachmentsToSend.length === 0 &&
        !(activeMode === 'external' && attachedText)
      ) {
        return;
      }
      if (sending) return;

      setModeMenuOpen(false);
      setHistoryOpen(false);
      setSkillsOpen(false);
      setAttachMenuOpen(false);
      setAttachmentError(null);
      manualNewChatRef.current = false;

      const userDisplayText = options?.explainMore
        ? `${t.explainMore}: ${textToSend}`
        : textToSend ||
          (attachmentsToSend.length > 0
            ? attachmentsToSend.map((a) => a.name).join(', ')
            : externalFileName || t.uploadFile);
      let baseMessages = activeThread?.messages ?? [];
      let workingThread = activeThread;

      if (options?.retryUserMessageId) {
        // Remove previous failed assistant error message right after retry target
        const idx = baseMessages.findIndex(
          (m) => m.id === options.retryUserMessageId,
        );
        if (idx >= 0) {
          const next = [...baseMessages];
          if (next[idx + 1]?.error) {
            next.splice(idx + 1, 1);
          }
          baseMessages = next;
          workingThread = commitMessagesToThread(
            baseMessages,
            activeMode,
            workingThread,
            userDisplayText,
          );
        }
      } else {
        const userMsg: AiChatMessage = {
          id: `u-${Date.now()}`,
          role: 'user',
          text: userDisplayText,
          mode: activeMode,
          ...(attachmentsToSend.length > 0
            ? { attachmentNames: attachmentsToSend.map((a) => a.name) }
            : {}),
          createdAt: new Date().toISOString(),
        };
        baseMessages = [...baseMessages, userMsg];
        workingThread = commitMessagesToThread(
          baseMessages,
          activeMode,
          workingThread,
          userDisplayText,
        );
        if (!overridePrompt) setPrompt('');
        if (attachmentsToSend.length > 0) {
          // Clear ephemeral attachments right away; never persist binaries in storage
          attachmentsToSend.forEach((a) => {
            if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
          });
          setPendingAttachments([]);
        }
      }

      // Extract non-sensitive long-term preferences from user message
      if (!options?.retryUserMessageId && textToSend && onUpdateMemory) {
        const facts = extractLastingUserFacts(
          textToSend,
          language,
          analysis.currency || currency,
          analysis.title,
        );
        if (Object.keys(facts).length > 0) {
          onUpdateMemory(facts);
        }
      }

      // 1. Instant local responder for greetings, arithmetic, formulas, inline calculator, supervisor question
      // Skip single-product data local replies when Multi-Product Break-Even tab is open in Data mode
      const shouldBypassSingleProductLocal =
        activeMode === 'my_data' &&
        Boolean(multiProductBreakEven) &&
        !/(supervis|مشرف|إشراف)/i.test(textToSend);

      if (
        !shouldBypassSingleProductLocal &&
        !options?.retryUserMessageId &&
        !options?.explainMore &&
        attachmentsToSend.length === 0
      ) {
        const localMatch = tryLocalInstantReply({
          prompt: textToSend,
          uiLanguage: language,
          currency: analysis.currency || currency,
          userName,
          analysis,
          evaluated,
          hasAttachedExternal: Boolean(attachedText),
          explainMore: options?.explainMore,
        });
        if (localMatch) {
          const localAssistantMsg: AiChatMessage = {
            id: `a-local-${Date.now()}`,
            role: 'assistant',
            text: localMatch.reply,
            mode: activeMode,
            proposedChange: localMatch.proposedChange ?? null,
            canExplainMore: Boolean(localMatch.canExplainMore),
            feedback: null,
            error: null,
            createdAt: new Date().toISOString(),
          };
          const saved = commitMessagesToThread(
            [...baseMessages, localAssistantMsg],
            activeMode,
            workingThread,
            userDisplayText,
          );
          maybeRefreshThreadSummary(saved);
          return;
        }
      }

      // 2. Disable answer cache for all my_data queries, explanations, formulas, and recommendations.
      // Only allow session cache for generic non-data concept questions, keyed by full live signature.
      const isExplanationOrDataReply =
        attachmentsToSend.length > 0 ||
        activeMode === 'my_data' ||
        detectAiQuickActionFromPrompt(textToSend) !== null ||
        /(explain|formula|recommend|advice|analysis|profit|loss|break|mos|margin|cost|price|what if|اشرح|قوانين|معادل|توصي|نصيح|ربح|خسار|تعادل|هامش|تكلف|سعر|ماذا لو|erklären|formel|empfehl|gewinn)/i.test(
          textToSend,
        );

      const priorMsgs = baseMessages.slice(0, -1);
      const lastTurnSig =
        priorMsgs.length > 0
          ? priorMsgs[priorMsgs.length - 1].text.slice(0, 80)
          : '';
      const cacheKey = [
        activeMode,
        textToSend.trim().toLowerCase(),
        analysisSignature,
        lastTurnSig,
        options?.explainMore ? 'more' : 'concise',
        externalFileName || '',
      ].join('::');

      if (!options?.retryUserMessageId && !isExplanationOrDataReply) {
        const cached = responseCacheRef.current.get(cacheKey);
        if (cached) {
          const cachedMsg: AiChatMessage = {
            id: `a-cache-${Date.now()}`,
            role: 'assistant',
            text: cached.reply?.trim() || '',
            mode: activeMode,
            usedSkill: cached.usedSkill ?? null,
            whatIfRows: Array.isArray(cached.whatIfRows)
              ? cached.whatIfRows
              : null,
            offerPdfExport: Boolean(cached.offerPdfExport),
            excelImportPreview: cached.excelImportPreview ?? null,
            groundingLinks: Array.isArray(cached.groundingLinks)
              ? cached.groundingLinks
              : [],
            canExplainMore: Boolean(cached.canExplainMore),
            missingFields: Array.isArray(cached.missingFields)
              ? cached.missingFields
              : [],
            proposedChange: cached.proposedChange ?? null,
            feedback: null,
            error: null,
            createdAt: new Date().toISOString(),
          };
          const saved = commitMessagesToThread(
            [...baseMessages, cachedMsg],
            activeMode,
            workingThread,
            userDisplayText,
          );
          maybeRefreshThreadSummary(saved);
          return;
        }
      }

      // 3. Stream response word-by-word from Gemini via SSE with instant typing bubble
      const controller = new AbortController();
      abortRef.current = controller;
      setSending(true);

      const initialStreamMsg: AiChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: '',
        mode: activeMode,
        isStreaming: true,
        feedback: null,
        error: null,
        createdAt: new Date().toISOString(),
      };
      streamingMsgRef.current = initialStreamMsg;
      streamingBaseRef.current = {
        baseMessages,
        mode: activeMode,
        thread: workingThread,
        title: userDisplayText,
      };
      setStreamingMsg(initialStreamMsg);

      const enabledSkillIds = (
        Object.entries(activeSkills) as [AiSkillId, boolean][]
      )
        .filter(([, enabled]) => enabled)
        .map(([id]) => id);

      const focusedContextData = buildFocusedContextData(textToSend, activeMode);

      const finalizeAssistantPayload = (payload: AiAssistPayload) => {
        if (
          !options?.retryUserMessageId &&
          !isExplanationOrDataReply &&
          payload.reply?.trim()
        ) {
          if (responseCacheRef.current.size >= 40) {
            const firstKey = responseCacheRef.current.keys().next().value;
            if (firstKey) responseCacheRef.current.delete(firstKey);
          }
          responseCacheRef.current.set(cacheKey, payload);
        }

        const assistantMsg: AiChatMessage = {
          id: initialStreamMsg.id,
          role: 'assistant',
          text:
            payload.reply?.trim() ||
            streamingMsgRef.current?.text.trim() ||
            '',
          mode: activeMode,
          usedSkill: payload.usedSkill ?? null,
          whatIfRows: Array.isArray(payload.whatIfRows)
            ? payload.whatIfRows
            : null,
          offerPdfExport: Boolean(payload.offerPdfExport),
          excelImportPreview: payload.excelImportPreview ?? null,
          groundingLinks: Array.isArray(payload.groundingLinks)
            ? payload.groundingLinks
            : [],
          canExplainMore: Boolean(payload.canExplainMore),
          missingFields: Array.isArray(payload.missingFields)
            ? payload.missingFields
            : [],
          proposedChange: payload.proposedChange ?? null,
          isStreaming: false,
          feedback: null,
          error: null,
          createdAt: new Date().toISOString(),
        };

        streamingMsgRef.current = null;
        streamingBaseRef.current = null;
        setStreamingMsg(null);

        const saved = commitMessagesToThread(
          [...baseMessages, assistantMsg],
          activeMode,
          workingThread,
          userDisplayText,
        );
        maybeRefreshThreadSummary(saved);
      };

      const commitError = (message: string, errorCode?: string) => {
        if (errorCode === 'AI_NOT_CONFIGURED') {
          setAiStatus({
            available: false,
            model: 'gemini-4-hydrogen',
            missingEnvVars: ['GEMINI_API_KEY'],
          });
        }
        streamingMsgRef.current = null;
        streamingBaseRef.current = null;
        setStreamingMsg(null);
        const errMsg: AiChatMessage = {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: message,
          mode: activeMode,
          error: message,
          createdAt: new Date().toISOString(),
        };
        commitMessagesToThread(
          [...baseMessages, errMsg],
          activeMode,
          workingThread,
          userDisplayText,
        );
      };

      try {
        const res = await fetch('/api/ai/assist', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({
            mode: activeMode,
            language,
            screen: activeScreen,
            prompt: textToSend,
            externalText: attachedText,
            ...(attachmentsToSend.length > 0
              ? {
                  attachments: attachmentsToSend.map((a) => ({
                    name: a.name,
                    mimeType: a.mimeType,
                    dataBase64: a.dataBase64,
                  })),
                }
              : {}),
            contextData: focusedContextData,
            enabledSkills: enabledSkillIds,
            explainMore: Boolean(options?.explainMore),
            stream: true,
            chatSummary: workingThread?.summary || '',
            userMemory: userMemory || undefined,
            history: baseMessages.slice(-6).map((m) => ({
              role: m.role,
              text: m.text,
            })),
          }),
        });

        const contentType = res.headers.get('content-type') || '';

        if (!res.ok) {
          const rawErr = await res.text();
          let errPayload: AiAssistPayload = {};
          try {
            errPayload = JSON.parse(rawErr) as AiAssistPayload;
          } catch {
            errPayload = {};
          }
          commitError(
            errPayload.message || `${t.errorPrefix} (${res.status})`,
            errPayload.errorCode,
          );
          return;
        }

        if (contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let doneHandled = false;

          const processEventBlock = (block: string) => {
            const lines = block.split(/\r?\n/);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            const rawData = dataLines.join('\n');
            if (!rawData) return;

            let parsed: Record<string, unknown> = {};
            try {
              parsed = JSON.parse(rawData) as Record<string, unknown>;
            } catch {
              return;
            }

            if (eventName === 'delta' && typeof parsed.text === 'string') {
              const deltaText = parsed.text;
              setStreamingMsg((prev) => {
                const updated = prev
                  ? { ...prev, text: prev.text + deltaText }
                  : { ...initialStreamMsg, text: deltaText };
                streamingMsgRef.current = updated;
                return updated;
              });
            } else if (eventName === 'reset') {
              setStreamingMsg((prev) => {
                const updated = prev ? { ...prev, text: '' } : initialStreamMsg;
                streamingMsgRef.current = updated;
                return updated;
              });
            } else if (eventName === 'done') {
              doneHandled = true;
              finalizeAssistantPayload(parsed as AiAssistPayload);
            } else if (eventName === 'error') {
              doneHandled = true;
              commitError(
                (typeof parsed.message === 'string' && parsed.message) ||
                  t.errorPrefix,
                typeof parsed.errorCode === 'string'
                  ? parsed.errorCode
                  : undefined,
              );
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let sepIdx = buffer.indexOf('\n\n');
            while (sepIdx !== -1) {
              const block = buffer.slice(0, sepIdx).trim();
              buffer = buffer.slice(sepIdx + 2);
              if (block) processEventBlock(block);
              sepIdx = buffer.indexOf('\n\n');
            }
          }
          buffer += decoder.decode();
          if (buffer.trim()) {
            processEventBlock(buffer.trim());
          }

          if (!doneHandled && streamingMsgRef.current) {
            if (streamingMsgRef.current.text.trim()) {
              finalizeAssistantPayload({
                reply: streamingMsgRef.current.text,
                canExplainMore: !options?.explainMore,
              });
            } else {
              commitError(t.errorPrefix);
            }
          }
          return;
        }

        // Standard JSON fallback
        const rawText = await res.text();
        let payload: AiAssistPayload = {};
        if (rawText) {
          try {
            payload = JSON.parse(rawText) as AiAssistPayload;
          } catch {
            payload = {};
          }
        }
        finalizeAssistantPayload(payload);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return;
        }
        const errText = `${t.errorPrefix} ${err instanceof Error ? err.message : ''}`.trim();
        commitError(errText);
      } finally {
        abortRef.current = null;
        streamingMsgRef.current = null;
        streamingBaseRef.current = null;
        setStreamingMsg(null);
        setSending(false);
      }
    },
    [
      mode,
      prompt,
      pendingAttachments,
      externalFileSummary,
      externalFileName,
      sending,
      activeThread,
      commitMessagesToThread,
      maybeRefreshThreadSummary,
      onUpdateMemory,
      language,
      analysis,
      currency,
      userName,
      evaluated,
      analysisSignature,
      activeScreen,
      activeSkills,
      buildFocusedContextData,
      userMemory,
      t.explainMore,
      t.errorPrefix,
      t.uploadFile,
    ],
  );

  const handleFeedback = (msgId: string, vote: 'up' | 'down') => {
    if (!activeThread) return;
    const nextMessages = activeThread.messages.map((m) =>
      m.id === msgId
        ? { ...m, feedback: m.feedback === vote ? null : vote }
        : m,
    );
    commitMessagesToThread(
      nextMessages,
      activeThread.mode,
      activeThread,
      activeThread.title,
    );
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    const clean = text
      .replace(/:::formula-card\s*/g, '')
      .replace(/^\s*:::\s*$/gm, '')
      .replace(/^(?:title|eqLabel|eq|subLabel|sub|resLabel|res):\s*/gm, '')
      .replace(/\[\[frac:([^|\]]+)\|([^\]]+)\]\]/g, '($1 ÷ $2)')
      .replace(/\*\*/g, '');
    try {
      await navigator.clipboard.writeText(clean);
    } catch {
      // Clipboard fallback ignored
    }
    setCopiedMsgId(msgId);
    window.setTimeout(() => {
      setCopiedMsgId((curr) => (curr === msgId ? null : curr));
    }, 1800);
  };

  const handleSubmitQuickFill = (msg: AiChatMessage) => {
    const vals = quickFillValues[msg.id] ?? {};
    const parseNum = (raw?: string): number | null => {
      if (!raw || !raw.trim()) return null;
      const n = Number(raw.trim());
      return Number.isFinite(n) && n >= 0 ? n : null;
    };

    const price = parseNum(vals.sellingPricePerUnit) ?? analysis.sellingPricePerUnit;
    const variable =
      parseNum(vals.variableCostPerUnit) ?? evaluated.effectiveVariableCost;
    const fixed = parseNum(vals.fixedCosts) ?? evaluated.effectiveFixedCosts;
    const expected =
      parseNum(vals.expectedUnits) ?? analysis.expectedUnitsToSell;

    if (price === null || price <= 0 || variable === null || fixed === null) {
      return;
    }

    const proposal: AiProposedScenarioValues = {
      actionType:
        msg.mode === 'external' ? 'open_new_analysis' : 'apply_to_analysis',
      label:
        msg.mode === 'external' ? t.modeExternal : t.modeMyData,
      sellingPricePerUnit: price,
      variableCostPerUnit: variable,
      fixedCosts: fixed,
      expectedUnitsToSell: expected,
      expectedMonthlyUnits: expected,
    };

    if (msg.mode === 'my_data') {
      onApplyAiProposal(proposal);
    }

    const ev = evaluateProposalMetrics(analysis, proposal, language, currency);
    const summaryLine =
      ev.breakEvenUnits !== null
        ? `**${t.metricBep}:** ${formatNumber(ev.breakEvenUnits, 2)} ${c.units}`
        : c.bepShort;

    const assistantMsg: AiChatMessage = {
      id: `a-calc-${Date.now()}`,
      role: 'assistant',
      text: summaryLine,
      mode: msg.mode,
      proposedChange: proposal,
      missingFields: [],
      createdAt: new Date().toISOString(),
    };

    if (activeThread) {
      commitMessagesToThread(
        [...activeThread.messages, assistantMsg],
        msg.mode,
        activeThread,
        activeThread.title,
      );
    }
  };

  const handleExternalFileChange = async (file: File | null) => {
    if (!file) return;
    try {
      const sheets = await readSpreadsheetFile(file);
      if (sheets.length === 0) return;
      const first = sheets[0];
      const kv = detectKeyValueImport(first.rows, first.name);
      const headers = first.rows[0] ?? [];
      const dataRows = first.rows.slice(1, 25);
      const guessedMapping = guessColumnMapping(headers);
      const preview = first.rows
        .slice(0, 20)
        .map((r) => r.join(' | '))
        .join('\n');
      const summary = [
        `File: ${file.name} (Sheet: ${first.name})`,
        kv ? `Detected fields: ${JSON.stringify(kv)}` : '',
        `Rows:\n${preview}`,
      ]
        .filter(Boolean)
        .join('\n');
      setExternalFileName(file.name);
      setExternalFileSummary(summary);
      setExternalSpreadsheetMeta({
        fileName: file.name,
        sheetName: first.name,
        headers,
        rows: dataRows,
        detectedKeyValue: kv,
        guessedMapping,
      });
      setMode('external');
      if (!prompt.trim()) {
        setPrompt(t.chipsExternal[1]);
      }
    } catch {
      setExternalFileName(file.name);
      setExternalFileSummary(`File uploaded: ${file.name}`);
      setExternalSpreadsheetMeta(null);
    }
  };

  const transcribeRecordedAudio = useCallback(
    async (base64: string, mimeType: string) => {
      setRecordingState('transcribing');
      setVoiceError(null);
      try {
        const res = await fetch('/api/ai/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: base64,
            mimeType,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          text?: string;
          errorCode?: string;
          message?: string;
        };
        if (!res.ok) {
          if (data.errorCode === 'RECORDING_TOO_SHORT') {
            pendingAudioRetryRef.current = null;
            setVoiceError({ message: t.voiceTooShort, canRetry: false });
          } else {
            setVoiceError({
              message: data.message || t.voiceNetworkError,
              canRetry: true,
            });
          }
          setRecordingState('idle');
          return;
        }
        const transcript = (data.text || '').trim();
        if (!transcript) {
          pendingAudioRetryRef.current = null;
          setVoiceError({ message: t.voiceTooShort, canRetry: false });
          setRecordingState('idle');
          return;
        }
        pendingAudioRetryRef.current = null;
        setVoiceError(null);
        setPrompt((prev) => {
          const base = prev.trim();
          return base ? `${base} ${transcript}` : transcript;
        });
        setRecordingState('idle');
        window.setTimeout(() => textareaRef.current?.focus(), 40);
      } catch {
        setVoiceError({ message: t.voiceNetworkError, canRetry: true });
        setRecordingState('idle');
      }
    },
    [t.voiceNetworkError, t.voiceTooShort],
  );

  const showShortVoiceNotice = useCallback((message: string) => {
    if (voiceNoticeTimerRef.current !== null) {
      window.clearTimeout(voiceNoticeTimerRef.current);
      voiceNoticeTimerRef.current = null;
    }
    setVoiceError({ message, canRetry: false });
    voiceNoticeTimerRef.current = window.setTimeout(() => {
      setVoiceError((cur) => (cur && cur.message === message ? null : cur));
      voiceNoticeTimerRef.current = null;
    }, 3000);
  }, []);

  const reportMicGetUserMediaError = useCallback(
    (err: unknown) => {
      const rawErr = err as { name?: unknown; message?: unknown } | undefined;
      const errName =
        typeof rawErr?.name === 'string' && rawErr.name.trim()
          ? rawErr.name.trim()
          : err instanceof TypeError
            ? 'TypeError'
            : 'Error';
      const errMsg =
        typeof rawErr?.message === 'string' && rawErr.message.trim()
          ? rawErr.message.trim()
          : err
            ? String(err)
            : '';

      console.error('[BreakPoint Mic] getUserMedia failed:', {
        name: errName,
        message: errMsg,
        error: err,
      });

      if (voiceNoticeTimerRef.current !== null) {
        window.clearTimeout(voiceNoticeTimerRef.current);
        voiceNoticeTimerRef.current = null;
      }

      const techDetail = errMsg ? `${errName}: ${errMsg}` : errName;
      let plainExplanation: string | null = null;
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        plainExplanation = t.micErrNotAllowed;
      } else if (
        errName === 'NotFoundError' ||
        errName === 'DevicesNotFoundError'
      ) {
        plainExplanation = t.micErrNotFound;
      } else if (
        errName === 'NotReadableError' ||
        errName === 'TrackStartError'
      ) {
        plainExplanation = t.micErrNotReadable;
      } else if (errName === 'SecurityError' || errName === 'TypeError') {
        plainExplanation = t.micErrSecurity;
      }

      const combined = plainExplanation
        ? `${plainExplanation} (${techDetail})`
        : techDetail;
      setVoiceError({ message: combined, canRetry: false });
    },
    [
      t.micErrNotAllowed,
      t.micErrNotFound,
      t.micErrNotReadable,
      t.micErrSecurity,
    ],
  );

  const stopVoiceRecording = useCallback(
    (cancel: boolean) => {
      recordingCancelledRef.current = cancel;
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          mediaRecorderRef.current = null;
          stopMediaTracks();
          setRecordingState('idle');
        }
      } else if (wavRecorderRef.current) {
        const { chunks, sampleRate } = wavRecorderRef.current;
        const durationMs = Date.now() - recordingStartAtRef.current;
        stopMediaTracks();

        if (cancel) {
          setRecordingState('idle');
        } else if (durationMs < 400 || chunks.length === 0) {
          setRecordingState('idle');
          showShortVoiceNotice(t.voiceTooShort);
        } else {
          const wavBlob = encodeFloat32AsWavBlob(chunks, sampleRate);
          void blobToBase64(wavBlob)
            .then((base64) => {
              pendingAudioRetryRef.current = { base64, mimeType: 'audio/wav' };
              return transcribeRecordedAudio(base64, 'audio/wav');
            })
            .catch(() => {
              setRecordingState('idle');
              setVoiceError({ message: t.voiceNetworkError, canRetry: false });
            });
        }
      } else {
        stopMediaTracks();
        setRecordingState('idle');
      }
      setRecordingSeconds(0);
    },
    [
      showShortVoiceNotice,
      stopMediaTracks,
      t.voiceNetworkError,
      t.voiceTooShort,
      transcribeRecordedAudio,
    ],
  );

  const startRecordingTimer = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
    }
    recordingTimerRef.current = window.setInterval(() => {
      const secs = Math.floor(
        (Date.now() - recordingStartAtRef.current) / 1000,
      );
      if (secs >= MAX_RECORDING_SECONDS) {
        setRecordingSeconds(MAX_RECORDING_SECONDS);
        stopVoiceRecording(false);
        return;
      }
      setRecordingSeconds(secs);
    }, 250);
  }, [stopVoiceRecording]);

  const startWavFallbackRecording = useCallback(
    (stream: MediaStream, preCreatedCtx?: AudioContext | null) => {
      const AudioCtxCtor =
        typeof window !== 'undefined'
          ? window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext
          : undefined;
      if (!AudioCtxCtor && !preCreatedCtx) {
        stopMediaTracks();
        setRecordingState('idle');
        showShortVoiceNotice(
          isEmbeddedInAppBrowser() ? t.voiceOpenInChromeSafari : t.voiceNotAllowed,
        );
        return;
      }
      try {
        const audioCtx = preCreatedCtx ?? new AudioCtxCtor!();
        void audioCtx.resume().catch(() => {});
        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        const gain = audioCtx.createGain();
        gain.gain.value = 0;
        const chunks: Float32Array[] = [];

        processor.onaudioprocess = (ev) => {
          const input = ev.inputBuffer.getChannelData(0);
          chunks.push(new Float32Array(input));
        };

        source.connect(processor);
        processor.connect(gain);
        gain.connect(audioCtx.destination);

        wavRecorderRef.current = {
          audioCtx,
          source,
          processor,
          gain,
          chunks,
          sampleRate: audioCtx.sampleRate || 44100,
        };
        recordingCancelledRef.current = false;
        recordingStartAtRef.current = Date.now();
        setRecordingSeconds(0);
        setRecordingState('recording');
        startRecordingTimer();
      } catch {
        void preCreatedCtx?.close().catch(() => {});
        stopMediaTracks();
        setRecordingState('idle');
        showShortVoiceNotice(
          isEmbeddedInAppBrowser() ? t.voiceOpenInChromeSafari : t.voiceNotAllowed,
        );
      }
    },
    [
      showShortVoiceNotice,
      startRecordingTimer,
      stopMediaTracks,
      t.voiceNotAllowed,
      t.voiceOpenInChromeSafari,
    ],
  );

  const handleMicButtonClick = useCallback(() => {
    if (recordingState === 'transcribing') return;
    if (recordingState === 'recording') {
      stopVoiceRecording(false);
      return;
    }

    // Call getUserMedia synchronously as the first action inside the tap handler
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      reportMicGetUserMediaError(
        new TypeError(
          typeof window !== 'undefined' && window.isSecureContext === false
            ? 'Insecure context (HTTPS required)'
            : 'navigator.mediaDevices.getUserMedia is unavailable',
        ),
      );
      return;
    }

    let streamPromise: Promise<MediaStream>;
    try {
      streamPromise = navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (syncErr) {
      reportMicGetUserMediaError(syncErr);
      return;
    }

    // If MediaRecorder is missing (older iPhone Safari), create AudioContext synchronously on tap
    let preCreatedCtx: AudioContext | null = null;
    if (typeof MediaRecorder === 'undefined' && typeof window !== 'undefined') {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtxCtor) {
        try {
          preCreatedCtx = new AudioCtxCtor();
          void preCreatedCtx.resume().catch(() => {});
        } catch {
          preCreatedCtx = null;
        }
      }
    }

    // Stop active TTS playback so the mic won't capture it
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      ttsSessionRef.current += 1;
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
    }

    if (voiceNoticeTimerRef.current !== null) {
      window.clearTimeout(voiceNoticeTimerRef.current);
      voiceNoticeTimerRef.current = null;
    }
    setVoiceError(null);
    pendingAudioRetryRef.current = null;

    void streamPromise
      .then((stream) => {
        if (stream.getAudioTracks().length === 0) {
          stream.getTracks().forEach((tr) => tr.stop());
          void preCreatedCtx?.close().catch(() => {});
          setRecordingState('idle');
          showShortVoiceNotice(t.voiceNoMic);
          return;
        }

        mediaStreamRef.current = stream;

        if (typeof MediaRecorder === 'undefined') {
          startWavFallbackRecording(stream, preCreatedCtx);
          return;
        }

        void preCreatedCtx?.close().catch(() => {});

        const chosenMime = pickSupportedAudioMimeType();
        let recorder: MediaRecorder;
        try {
          recorder = chosenMime
            ? new MediaRecorder(stream, { mimeType: chosenMime })
            : new MediaRecorder(stream);
        } catch {
          startWavFallbackRecording(stream);
          return;
        }

        audioChunksRef.current = [];
        recordingCancelledRef.current = false;
        recordingStartAtRef.current = Date.now();
        setRecordingSeconds(0);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onerror = () => {
          stopMediaTracks();
          mediaRecorderRef.current = null;
          setRecordingState('idle');
          setVoiceError({ message: t.voiceNetworkError, canRetry: false });
        };

        recorder.onstop = () => {
          const durationMs = Date.now() - recordingStartAtRef.current;
          const isSafariUa =
            typeof navigator !== 'undefined' &&
            /Safari/i.test(navigator.userAgent) &&
            !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS/i.test(navigator.userAgent);
          const fallbackMime = isSafariUa ? 'audio/mp4' : 'audio/webm';
          const realMime =
            recorder.mimeType ||
            audioChunksRef.current[0]?.type ||
            chosenMime ||
            fallbackMime;
          const mimeType = realMime.split(';')[0].trim() || fallbackMime;
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          mediaRecorderRef.current = null;
          stopMediaTracks();

          if (recordingCancelledRef.current) {
            setRecordingState('idle');
            return;
          }

          const blob = new Blob(chunks, { type: realMime || mimeType });
          if (durationMs < 400 || blob.size < 250) {
            setRecordingState('idle');
            showShortVoiceNotice(t.voiceTooShort);
            return;
          }

          void blobToBase64(blob)
            .then((base64) => {
              pendingAudioRetryRef.current = { base64, mimeType };
              return transcribeRecordedAudio(base64, mimeType);
            })
            .catch(() => {
              setRecordingState('idle');
              setVoiceError({ message: t.voiceNetworkError, canRetry: false });
            });
        };

        mediaRecorderRef.current = recorder;
        setRecordingState('recording');
        try {
          recorder.start(500);
        } catch {
          try {
            recorder.start();
          } catch {
            mediaRecorderRef.current = null;
            startWavFallbackRecording(stream);
            return;
          }
        }
        startRecordingTimer();
      })
      .catch((err: unknown) => {
        void preCreatedCtx?.close().catch(() => {});
        stopMediaTracks();
        setRecordingState('idle');
        reportMicGetUserMediaError(err);
      });
  }, [
    recordingState,
    reportMicGetUserMediaError,
    showShortVoiceNotice,
    startRecordingTimer,
    startWavFallbackRecording,
    stopMediaTracks,
    stopVoiceRecording,
    t.voiceNetworkError,
    t.voiceNoMic,
    t.voiceTooShort,
    transcribeRecordedAudio,
  ]);

  const handleRetryVoiceTranscribe = () => {
    const pending = pendingAudioRetryRef.current;
    if (!pending) return;
    void transcribeRecordedAudio(pending.base64, pending.mimeType);
  };

  const handleToggleReadAloud = useCallback(
    async (msgId: string, rawText: string) => {
      setTtsNotice(null);
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
        setTtsNotice({ msgId, text: t.readAloudUnsupported });
        return;
      }

      if (speakingMsgId === msgId) {
        ttsSessionRef.current += 1;
        window.speechSynthesis.cancel();
        setSpeakingMsgId(null);
        return;
      }

      const isArMsg = containsArabic(rawText) || language === 'ar';
      const spokenText = prepareTextForSpeech(rawText, isArMsg);
      if (!spokenText) return;

      const targetPrefix = containsArabic(spokenText)
        ? 'ar'
        : language === 'de'
          ? 'de'
          : 'en';

      const voices = await loadSpeechVoices();
      const matchingVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix)) ??
        null;

      if (!matchingVoice) {
        setTtsNotice({ msgId, text: t.readAloudNoVoice });
        return;
      }

      ttsSessionRef.current += 1;
      const mySession = ttsSessionRef.current;
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.voice = matchingVoice;
      utterance.lang = matchingVoice.lang;
      utterance.onend = () => {
        if (ttsSessionRef.current === mySession) {
          setSpeakingMsgId(null);
        }
      };
      utterance.onerror = () => {
        if (ttsSessionRef.current === mySession) {
          setSpeakingMsgId(null);
        }
      };

      setSpeakingMsgId(msgId);
      window.speechSynthesis.speak(utterance);
    },
    [language, speakingMsgId, t.readAloudNoVoice, t.readAloudUnsupported],
  );

  const handleMultimodalFilesAdded = useCallback(
    async (filesInput: File[]) => {
      if (filesInput.length === 0) return;
      setAttachmentError(null);
      setAttachMenuOpen(false);

      const sheets = filesInput.filter(isSpreadsheetFile);
      const mediaOrPdf = filesInput.filter((f) => !isSpreadsheetFile(f));

      if (sheets.length > 0 && mediaOrPdf.length === 0) {
        await handleExternalFileChange(sheets[0]);
        return;
      }

      const availableSlots = MAX_ATTACHMENT_COUNT - pendingAttachments.length;
      if (availableSlots <= 0) {
        setAttachmentError(t.attachMaxFilesErr);
        return;
      }

      let errorMsg: string | null = null;
      const toProcess: { file: File; mime: AllowedAttachmentMime }[] = [];

      for (const file of mediaOrPdf) {
        const mime = normalizeAttachmentMime(file);
        if (!mime) {
          errorMsg = t.attachUnsupportedErr;
          continue;
        }
        if (file.size > MAX_ATTACHMENT_BYTES) {
          errorMsg = `${file.name}: ${t.attachMaxSizeErr}`;
          continue;
        }
        if (toProcess.length >= availableSlots) {
          errorMsg = t.attachMaxFilesErr;
          break;
        }
        toProcess.push({ file, mime });
      }

      if (toProcess.length > 0) {
        const created: PendingAttachment[] = [];
        for (const item of toProcess) {
          try {
            const dataBase64 = await blobToBase64(item.file);
            if (!dataBase64) continue;
            const previewUrl = item.mime.startsWith('image/')
              ? URL.createObjectURL(item.file)
              : undefined;
            created.push({
              id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              name: item.file.name || (item.mime === 'application/pdf' ? 'document.pdf' : 'image'),
              mimeType: item.mime,
              size: item.file.size,
              dataBase64,
              previewUrl,
            });
          } catch {
            errorMsg = t.attachUnsupportedErr;
          }
        }
        if (created.length > 0) {
          setPendingAttachments((prev) =>
            [...prev, ...created].slice(0, MAX_ATTACHMENT_COUNT),
          );
        }
      }

      if (errorMsg) {
        setAttachmentError(errorMsg);
      }
    },
    [
      handleExternalFileChange,
      pendingAttachments.length,
      t.attachMaxFilesErr,
      t.attachMaxSizeErr,
      t.attachUnsupportedErr,
    ],
  );

  const handleRemovePendingAttachment = (id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((x) => x.id !== id);
    });
    setAttachmentError(null);
  };

  const handleComposerPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const imageFiles: File[] = [];
    if (dt.items) {
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i];
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
    } else if (dt.files && dt.files.length > 0) {
      for (let i = 0; i < dt.files.length; i++) {
        imageFiles.push(dt.files[i]);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      const named = imageFiles.map((f, idx) => {
        if (f.name && f.name !== 'image.png') return f;
        const ext = f.type.includes('jpeg')
          ? 'jpg'
          : f.type.includes('webp')
            ? 'webp'
            : 'png';
        return new File([f], `pasted-image-${idx + 1}.${ext}`, {
          type: f.type || 'image/png',
        });
      });
      void handleMultimodalFilesAdded(named);
    }
  };

  const handleDrawerDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOverDrawer(true);
  };

  const handleDrawerDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrawerDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOverDrawer(false);
    }
  };

  const handleDrawerDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files || e.dataTransfer.files.length === 0) {
      dragDepthRef.current = 0;
      setIsDragOverDrawer(false);
      return;
    }
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOverDrawer(false);
    void handleMultimodalFilesAdded(Array.from(e.dataTransfer.files));
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const isCoarse =
      typeof window !== 'undefined' &&
      window.matchMedia('(pointer: coarse)').matches;
    if (!isCoarse && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!sending) void sendRequest();
    }
  };

  const handleDragStart = (e: PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
    setDragOffsetY(0);
  };

  const handleDragMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = Math.max(0, e.clientY - dragStartYRef.current);
    setDragOffsetY(delta);
  };

  const handleDragEnd = () => {
    if (dragStartYRef.current === null) return;
    if (dragOffsetY > 85) {
      setDragOffsetY(0);
      dragStartYRef.current = null;
      onClose();
      return;
    }
    setDragOffsetY(0);
    dragStartYRef.current = null;
  };

  const handleNewChat = () => {
    stopGeneration();
    manualNewChatRef.current = true;
    onSelectThread(null);
    setPrompt('');
    setExternalFileName(null);
    setExternalFileSummary('');
    setExternalSpreadsheetMeta(null);
    pendingAttachments.forEach((a) => {
      if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    });
    setPendingAttachments([]);
    setAttachmentError(null);
    setVoiceError(null);
    setHistoryOpen(false);
    setSkillsOpen(false);
    setModeMenuOpen(false);
    setAttachMenuOpen(false);
  };

  const handleClearCurrentChat = () => {
    stopGeneration();
    manualNewChatRef.current = true;
    if (activeThread) {
      onDeleteThread(activeThread.id);
    }
    onSelectThread(null);
    setPrompt('');
  };

  const handleClearMemoryAction = () => {
    responseCacheRef.current.clear();
    onClearMemory?.();
    setMemoryClearedNotice(true);
    window.setTimeout(() => setMemoryClearedNotice(false), 2200);
  };

  const handleModeSelect = (nextMode: AiMode) => {
    setMode(nextMode);
    setModeMenuOpen(false);
  };

  const isAvailable = aiStatus?.available === true;
  const activeModeLabel =
    mode === 'general'
      ? t.modeGeneral
      : mode === 'my_data'
        ? t.modeMyData
        : t.modeExternal;

  const suggestedChips = useMemo(
    () =>
      buildSmartSuggestionChips({
        language,
        mode,
        evaluated,
        historyCount: history.length,
        fallbackGeneral: t.chipsGeneral,
        fallbackExternal: t.chipsExternal,
      }),
    [language, mode, evaluated, history.length, t.chipsGeneral, t.chipsExternal],
  );

  const hasSendContent =
    Boolean(prompt.trim()) ||
    pendingAttachments.length > 0 ||
    (mode === 'external' && Boolean(externalFileSummary));

  const mobileSheetStyle =
    viewportHeight !== null
      ? { maxHeight: `${Math.max(320, viewportHeight)}px`, transform: dragOffsetY ? `translateY(${dragOffsetY}px)` : undefined }
      : { transform: dragOffsetY ? `translateY(${dragOffsetY}px)` : undefined };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={t.title}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 p-0 backdrop-blur-sm sm:items-stretch sm:justify-end"
        >
          <motion.div
            initial={{ y: 28, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 28, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            onDragEnter={handleDrawerDragEnter}
            onDragOver={handleDrawerDragOver}
            onDragLeave={handleDrawerDragLeave}
            onDrop={handleDrawerDrop}
            style={mobileSheetStyle}
            className="relative flex h-[96dvh] w-full flex-col overflow-hidden rounded-t-[24px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl sm:h-full sm:w-[460px] sm:rounded-none sm:rounded-s-[24px] sm:border-y-0 sm:border-e-0 md:w-[480px]"
          >
            {isDragOverDrawer && (
              <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-[#0B0B0B]/75 px-6 text-center backdrop-blur-xs">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#B6E21E] text-[#0B0B0B]">
                  <ImageIcon className="h-6 w-6" />
                </div>
                <p className="text-[13.5px] font-semibold text-white">
                  {t.attachDropHint}
                </p>
              </div>
            )}
            {/* Unified Liquid-Glass Header + Mobile Drag Handle */}
            <header className="liquid-glass relative shrink-0 rounded-t-[24px] border-x-0 border-t-0 sm:rounded-tl-[24px] sm:rounded-tr-none">
              {/* Mobile Drag Handle (Swipe down to close) */}
              <div
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
                className="flex cursor-grab touch-none justify-center pt-2.5 pb-1 sm:hidden"
              >
                <span className="h-1 w-10 rounded-full bg-white/35" />
              </div>

              <div className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/15 text-[#B6E21E] sm:h-9 sm:w-9">
                    <Sparkles className="h-4 w-4" />
                  </span>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-[clamp(0.875rem,3.4vw,0.9375rem)] font-semibold tracking-tight text-white">
                        {t.title}
                      </h2>
                    </div>

                    {/* Persistent Mode Switcher Chip */}
                    <button
                      type="button"
                      onClick={() => {
                        setModeMenuOpen((p) => !p);
                        setHistoryOpen(false);
                      }}
                      className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded-full border border-white/25 bg-white/12 px-2 py-0.5 text-[10.5px] font-semibold text-white transition-colors hover:border-[#B6E21E] hover:bg-white/20 sm:px-2.5 sm:text-[11px]"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#B6E21E]" />
                      <span className="truncate">{activeModeLabel}</span>
                      <ChevronDown className="h-3 w-3 shrink-0 text-white/80" />
                    </button>
                  </div>
                </div>

                {/* Action Controls + Skills Settings + Always-Visible Close (X) */}
                <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSkillsOpen((p) => !p);
                      setHistoryOpen(false);
                      setModeMenuOpen(false);
                    }}
                    title={t.skillsSettingsTitle}
                    aria-label={t.skillsSettingsTitle}
                    className={`flex h-8 w-8 items-center justify-center rounded-full border transition-all active:scale-95 sm:h-9 sm:w-9 ${
                      skillsOpen
                        ? 'border-[#B6E21E] bg-[#B6E21E] text-[#0B0B0B]'
                        : 'border-white/25 bg-white/12 text-white hover:bg-white/22'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setHistoryOpen((p) => !p);
                      setSkillsOpen(false);
                      setModeMenuOpen(false);
                    }}
                    title={t.savedChats}
                    aria-label={t.savedChats}
                    className={`relative flex h-8 w-8 items-center justify-center rounded-full border transition-all active:scale-95 sm:h-9 sm:w-9 ${
                      historyOpen
                        ? 'border-[#B6E21E] bg-[#B6E21E] text-[#0B0B0B]'
                        : 'border-white/25 bg-white/12 text-white hover:bg-white/22'
                    }`}
                  >
                    <History className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    {threads.length > 0 && (
                      <span className="absolute -top-0.5 -end-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#B6E21E] px-1 text-[9.5px] font-bold text-[#0B0B0B]">
                        {threads.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleNewChat}
                    title={t.newChat}
                    aria-label={t.newChat}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/12 text-white transition-all hover:bg-white/22 active:scale-95 sm:h-9 sm:w-9"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </button>

                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearCurrentChat}
                      title={t.clear}
                      aria-label={t.clear}
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/12 text-white/90 transition-all hover:bg-white/22 hover:text-[#FF6B63] active:scale-95 sm:h-9 sm:w-9"
                    >
                      <Trash2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onClose}
                    aria-label={c.close}
                    className="liquid-glass-interactive flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center rounded-full border border-white/30 bg-white/18 text-white hover:bg-white/28 sm:min-h-[44px] sm:min-w-[44px]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Popover Mode Selector Menu (when tapping mode chip anytime) */}
              <AnimatePresence>
                {modeMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.14 }}
                    className="absolute inset-x-3 top-[calc(100%+6px)] z-20 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2 text-[var(--text-primary)] shadow-2xl"
                  >
                    {(
                      [
                        {
                          id: 'general' as AiMode,
                          title: t.modeGeneral,
                          desc: t.modeGeneralDesc,
                          Icon: BookOpen,
                        },
                        {
                          id: 'my_data' as AiMode,
                          title: t.modeMyData,
                          desc: t.modeMyDataDesc,
                          Icon: BarChart3,
                        },
                        {
                          id: 'external' as AiMode,
                          title: t.modeExternal,
                          desc: t.modeExternalDesc,
                          Icon: FileSpreadsheet,
                        },
                      ]
                    ).map(({ id, title, desc, Icon }) => {
                      const active = mode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handleModeSelect(id)}
                          className={`flex w-full items-start gap-2.5 rounded-[16px] p-2.5 text-start transition-all ${
                            active
                              ? 'liquid-glass-btn text-white'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-input)]'
                          }`}
                        >
                          <Icon
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              active ? 'text-[#B6E21E]' : ''
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12.5px] font-semibold">
                              {title}
                            </p>
                            <p
                              className={`text-[11px] leading-snug ${
                                active
                                  ? 'text-white/80'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </header>

            {/* Linked Analysis Live Quick Actions Bar (always at top of chat body) */}
            {!skillsOpen && !historyOpen && (
              <div className="shrink-0 space-y-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                  {multiProductBreakEven ? (
                    <>
                      <div className="flex min-w-0 items-center gap-1.5 text-[var(--text-secondary)]">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            multiProductBreakEven.isValid ? 'bg-[#22C55E]' : 'bg-amber-500'
                          }`}
                        />
                        <span className="truncate font-semibold text-[var(--text-primary)]">
                          {COPY[language].multiProduct.title}
                        </span>
                      </div>
                      <span dir="ltr" className="font-num truncate text-[10.5px] text-[var(--text-muted)]">
                        {multiProductBreakEven.fixedCosts !== null
                          ? `FC ${formatExactCurrency(multiProductBreakEven.fixedCosts, multiProductBreakEven.currency)} · `
                          : ''}
                        {multiProductBreakEven.products.length} · Mix {Number(multiProductBreakEven.mixTotalPct.toFixed(2))}%
                      </span>
                    </>
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-1.5 text-[var(--text-secondary)]">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            linkedSnap.hasCore ? 'bg-[#22C55E]' : 'bg-amber-500'
                          }`}
                        />
                        <span className="truncate font-semibold text-[var(--text-primary)]">
                          {linkedSnap.hasCore ? t.linkedAnalysisLabel : t.noLinkedAnalysis}
                        </span>
                      </div>
                      {linkedSnap.hasCore && (
                        <span dir="ltr" className="font-num truncate text-[10.5px] text-[var(--text-muted)]">
                          FC {formatExactCurrency(linkedSnap.fc!, linkedSnap.currency)} · R{' '}
                          {formatExactCurrency(linkedSnap.r!, linkedSnap.currency)} · VC{' '}
                          {formatExactCurrency(linkedSnap.vc!, linkedSnap.currency)}
                          {linkedSnap.q !== null ? ` · Q ${formatNumber(linkedSnap.q, 0)}` : ''}
                        </span>
                      )}
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setMode('my_data');
                      void sendRequest('my_data', getAiQuickActionPrompt('explain_formulas', language));
                    }}
                    className="liquid-glass-btn flex min-h-[38px] items-center justify-center gap-1.5 rounded-[14px] px-3 py-1.5 text-center text-[12px] font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-50"
                  >
                    <Calculator className="h-3.5 w-3.5 shrink-0 text-[#B6E21E]" />
                    <span className="truncate">{t.quickBtnFormulas}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setMode('my_data');
                      void sendRequest('my_data', getAiQuickActionPrompt('financial_recommendations', language));
                    }}
                    className="lime-sheen-btn flex min-h-[38px] items-center justify-center gap-1.5 rounded-[14px] bg-[#B6E21E] px-3 py-1.5 text-center text-[12px] font-semibold text-[#0B0B0B] transition-transform active:scale-[0.98] disabled:opacity-50"
                  >
                    <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#0B0B0B]" />
                    <span className="truncate">{t.quickBtnRecommendations}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {statusLoading && messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
                  <Loader2 className="h-6 w-6 animate-spin text-[var(--text-muted)]" />
                  <p className="text-[12.5px] text-[var(--text-secondary)]">
                    {t.checking}
                  </p>
                </div>
              ) : !isAvailable && !skillsOpen && !historyOpen && messages.length === 0 ? (
                <div className="rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-input)] p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--semantic-loss)]" />
                    <div className="space-y-2">
                      <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                        {t.unavailableTitle}
                      </p>
                      <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                        {t.unavailableDesc}
                      </p>
                      <button
                        type="button"
                        onClick={() => void checkAiStatus()}
                        className="liquid-glass-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-[20px] px-3.5 text-[12px] font-semibold text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{t.retryCheck}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : skillsOpen ? (
                /* Assistant Skills Settings Screen (On/Off Toggles per Skill) */
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                        {t.skillsSettingsTitle}
                      </h3>
                      <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                        {t.skillsSettingsSubtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSkillsOpen(false)}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5 rtl:scale-x-[-1]" />
                      <span>{t.skillsBackToChat}</span>
                    </button>
                  </div>

                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)]/70 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    {t.skillsAllEnabledNote}
                  </div>

                  <div className="space-y-2.5">
                    {AI_SKILL_LIST.map((skill) => {
                      const isEnabled = activeSkills[skill.name];
                      const localized = t.skillLabels[skill.name];
                      return (
                        <div
                          key={skill.name}
                          className="flex items-start justify-between gap-3 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-input)]/60 p-3.5"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                                {localized.title}
                              </p>
                              <span
                                dir="ltr"
                                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-secondary)]"
                              >
                                {skill.name}
                              </span>
                            </div>
                            <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                              {localized.desc}
                            </p>
                            <p className="text-[10.5px] text-[var(--text-muted)]">
                              {t.skillsToolsLabel}:{' '}
                              <span dir="ltr" className="font-mono">
                                {skill.allowedTools.join(', ')}
                              </span>
                            </p>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={isEnabled}
                            aria-label={localized.title}
                            onClick={() => handleToggleSkill(skill.name)}
                            className={`relative mt-0.5 flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${
                              isEnabled
                                ? 'bg-[#B6E21E]'
                                : 'bg-[var(--border-strong)]/45'
                            }`}
                          >
                            <span
                              className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                                isEnabled
                                  ? isRtl
                                    ? '-translate-x-5'
                                    : 'translate-x-5'
                                  : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : historyOpen ? (
                /* Saved Per-User Chat History List */
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[12px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                      {t.savedChats}
                    </h3>
                    <div className="flex items-center gap-3">
                      {onClearMemory && (
                        <button
                          type="button"
                          onClick={handleClearMemoryAction}
                          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--semantic-loss)]"
                        >
                          <Eraser className="h-3 w-3" />
                          <span>
                            {memoryClearedNotice ? t.memoryCleared : t.clearMemory}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleNewChat}
                        className="text-[12px] font-semibold text-[var(--text-primary)] underline decoration-[#B6E21E] underline-offset-4"
                      >
                        {t.newChat}
                      </button>
                    </div>
                  </div>

                  {threads.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border-hairline)] p-6 text-center text-[12.5px] text-[var(--text-muted)]">
                      {t.noSavedChats}
                    </div>
                  ) : (
                    threads.map((th) => {
                      const isCurrent = th.id === activeThreadId;
                      return (
                        <div
                          key={th.id}
                          className={`flex items-center justify-between gap-2 rounded-[20px] border p-3 transition-colors ${
                            isCurrent
                              ? 'border-[#B6E21E] bg-[var(--bg-input)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-input)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectThread(th.id);
                              setMode(th.mode);
                              setHistoryOpen(false);
                            }}
                            className="min-w-0 flex-1 text-start"
                          >
                            <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                              {th.title || t.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                              {th.mode === 'general'
                                ? t.modeGeneral
                                : th.mode === 'my_data'
                                  ? t.modeMyData
                                  : t.modeExternal}{' '}
                              · {th.messages.length}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteThread(th.id)}
                            aria-label={c.remove}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--semantic-loss)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : messages.length === 0 ? (
                /* Initial Screen: Supervisor Greeting Bubble + 3 Mode Cards + Suggested Chips */
                <div className="space-y-4">
                  <div className="flex justify-start">
                    <div
                      dir={isRtl ? 'rtl' : 'ltr'}
                      className="max-w-[94%] rounded-[20px] rounded-es-md border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-3 text-start text-[13.5px] leading-relaxed text-[var(--text-primary)]"
                    >
                      {renderFormattedText(welcomeSupervisorMessage)}
                    </div>
                  </div>

                  {(userMemory?.typicalProduct ||
                    userMemory?.businessType ||
                    userMemory?.preferredLanguage ||
                    userMemory?.preferredCurrency ||
                    memoryClearedNotice) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)]/70 px-3 py-2 text-[11.5px]">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[var(--text-secondary)]">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#B6E21E]" />
                        <span className="font-semibold text-[var(--text-primary)]">
                          {memoryClearedNotice ? t.memoryCleared : t.memoryActive}:
                        </span>
                        {!memoryClearedNotice && (
                          <span className="truncate">
                            {[
                              userMemory?.typicalProduct,
                              userMemory?.businessType,
                              userMemory?.preferredCurrency,
                              userMemory?.preferredLanguage?.toUpperCase(),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </div>
                      {onClearMemory && !memoryClearedNotice && (
                        <button
                          type="button"
                          onClick={handleClearMemoryAction}
                          className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-muted)] hover:text-[var(--semantic-loss)]"
                        >
                          <Eraser className="h-3 w-3" />
                          <span>{t.clearMemory}</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div>
                    <h3 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
                      {t.chooseModeTitle}
                    </h3>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
                      {t.chooseModeSubtitle}
                    </p>
                  </div>

                  {/* 3 Large Mode Cards */}
                  <div className="space-y-2.5">
                    {(
                      [
                        {
                          id: 'general' as AiMode,
                          title: t.modeGeneral,
                          desc: t.modeGeneralDesc,
                          Icon: BookOpen,
                        },
                        {
                          id: 'my_data' as AiMode,
                          title: t.modeMyData,
                          desc: t.modeMyDataDesc,
                          Icon: BarChart3,
                        },
                        {
                          id: 'external' as AiMode,
                          title: t.modeExternal,
                          desc: t.modeExternalDesc,
                          Icon: FileSpreadsheet,
                        },
                      ]
                    ).map(({ id, title, desc, Icon }) => {
                      const active = mode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setMode(id)}
                          className={`group flex w-full items-start gap-3.5 rounded-[22px] p-4 text-start transition-all ${
                            active
                              ? 'liquid-glass-btn text-white'
                              : 'border border-[var(--border-hairline)] bg-[var(--bg-input)]/65 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                              active
                                ? 'bg-[#B6E21E] text-[#0B0B0B]'
                                : 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                            }`}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[14px] font-semibold tracking-tight">
                                {title}
                              </p>
                              {active && (
                                <span className="h-2 w-2 rounded-full bg-[#B6E21E]" />
                              )}
                            </div>
                            <p
                              className={`mt-1 text-[12px] leading-relaxed ${
                                active
                                  ? 'text-white/85'
                                  : 'text-[var(--text-secondary)]'
                              }`}
                            >
                              {desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Missing Data Notice when My Data mode active & no core inputs */}
                  {mode === 'my_data' && !evaluated.hasChartInputs && (
                    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
                      {t.noDataWarning}
                    </div>
                  )}

                  {/* Suggested Question Chips for Selected Mode */}
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap gap-2">
                      {suggestedChips.map((chip, idx) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => {
                            if (mode === 'external' && idx === 2) {
                              fileInputRef.current?.click();
                              return;
                            }
                            if (mode === 'external' && (idx === 0 || idx === 1)) {
                              textareaRef.current?.focus();
                              return;
                            }
                            void sendRequest(mode, chip);
                          }}
                          className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[#0B0B0B] hover:bg-[var(--bg-input)] dark:hover:border-[#B6E21E]"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 text-[11px] text-[var(--text-muted)]">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#84A80C] dark:text-[#B6E21E]" />
                      <span>{t.readOnlyNote}</span>
                    </div>
                  </div>
                </div>
              ) : (
                /* Conversation Messages */
                <div className="space-y-3.5">
                  {messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    const msgIsAr = containsArabic(msg.text);
                    if (isUser) {
                      return (
                        <div key={msg.id} className="flex justify-end">
                          <div
                            dir={msgIsAr ? 'rtl' : 'ltr'}
                            className="liquid-glass max-w-[85%] space-y-1.5 rounded-[20px] rounded-ee-md px-3.5 py-2.5 text-start text-[13.5px] leading-relaxed text-white"
                          >
                            {msg.attachmentNames && msg.attachmentNames.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {msg.attachmentNames.map((name, idx) => (
                                  <span
                                    key={`${msg.id}-att-${idx}`}
                                    className="inline-flex max-w-[200px] items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-medium text-white/95"
                                  >
                                    <Paperclip className="h-3 w-3 shrink-0 text-[#B6E21E]" />
                                    <span className="truncate">{name}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                            <div>{msg.text}</div>
                          </div>
                        </div>
                      );
                    }

                    if (msg.error) {
                      const prevUserMsg = [...messages]
                        .slice(
                          0,
                          messages.findIndex((x) => x.id === msg.id),
                        )
                        .reverse()
                        .find((x) => x.role === 'user');
                      return (
                        <div key={msg.id} className="flex justify-start">
                          <div className="max-w-[92%] space-y-2.5 rounded-[20px] border border-[var(--semantic-loss)]/35 bg-[var(--semantic-loss-soft)] px-3.5 py-3">
                            <p
                              dir={containsArabic(msg.error) ? 'rtl' : 'ltr'}
                              className="bp-selectable select-text text-start text-[12.5px] font-medium text-[var(--semantic-loss)]"
                            >
                              {msg.error}
                            </p>
                            {prevUserMsg && (
                              <button
                                type="button"
                                onClick={() =>
                                  void sendRequest(
                                    prevUserMsg.mode,
                                    prevUserMsg.text,
                                    { retryUserMessageId: prevUserMsg.id },
                                  )
                                }
                                className="liquid-glass-btn inline-flex min-h-[34px] items-center gap-1.5 rounded-[20px] px-3 text-[12px] font-semibold text-white"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                <span>{t.tryAgain}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    const evalCard = msg.proposedChange
                      ? evaluateProposalMetrics(
                          analysis,
                          msg.proposedChange,
                          language,
                          currency,
                        )
                      : null;
                    const wasApplied = Boolean(appliedProposalMsgIds[msg.id]);
                    const msgIndex = messages.findIndex((x) => x.id === msg.id);
                    const prevUserPromptForMsg =
                      msgIndex > 0
                        ? [...messages]
                            .slice(0, msgIndex)
                            .reverse()
                            .find((x) => x.role === 'user')?.text ?? ''
                        : '';

                    return (
                      <div key={msg.id} className="space-y-2">
                        <div className="flex justify-start">
                          <div className="max-w-[92%] space-y-3 rounded-[20px] rounded-es-md border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-3 text-[13.5px] leading-relaxed text-[var(--text-primary)]">
                            {msg.isStreaming && !msg.text ? (
                              <div className="flex items-center gap-2 py-0.5">
                                <span className="flex gap-1">
                                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--text-secondary)] [animation-delay:-0.2s]" />
                                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--text-secondary)] [animation-delay:-0.1s]" />
                                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--text-secondary)]" />
                                </span>
                                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                                  {t.thinking}
                                </span>
                              </div>
                            ) : msg.text ? (
                              <div
                                dir={msgIsAr ? 'rtl' : 'ltr'}
                                className="bp-selectable select-text text-start"
                              >
                                {renderFormattedText(msg.text)}
                                {msg.isStreaming && (
                                  <span className="ms-1 inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-[#B6E21E] align-middle" />
                                )}
                              </div>
                            ) : null}

                            {/* Used Skill Attribution Chip ("Skill: what_if") */}
                            {msg.usedSkill && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#B6E21E]" />
                                  <span>{t.skillBadgePrefix}:</span>
                                  <span
                                    dir="ltr"
                                    className="font-mono font-semibold text-[var(--text-primary)]"
                                  >
                                    {msg.usedSkill}
                                  </span>
                                </span>
                              </div>
                            )}

                            {/* What-If Before/After Deterministic Table Card */}
                            {msg.whatIfRows && msg.whatIfRows.length > 0 && (
                              <div className="bp-selectable select-text overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                                <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-input)]/70 px-3 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                                  {t.beforeAfterTitle}
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="w-full border-collapse text-[11.5px]">
                                    <thead>
                                      <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                                        <th className="px-2.5 py-1.5 text-start font-medium">
                                          {t.colMetric}
                                        </th>
                                        <th className="px-2.5 py-1.5 text-end font-medium">
                                          {t.colBefore}
                                        </th>
                                        <th className="px-2.5 py-1.5 text-end font-medium">
                                          {t.colAfter}
                                        </th>
                                        <th className="px-2.5 py-1.5 text-end font-medium">
                                          {t.colChange}
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--border-hairline)]">
                                      {msg.whatIfRows.map((row) => {
                                        const label =
                                          row.metric === 'bep_units'
                                            ? t.metricBep
                                            : row.metric === 'bep_revenue'
                                              ? COPY[language].scenarios.bepRevenue
                                              : row.metric === 'contribution_margin'
                                                ? t.metricContribution
                                                : row.metric === 'total_revenue'
                                                  ? t.metricRevenue
                                                  : row.metric === 'total_cost'
                                                    ? t.metricTotalCost
                                                    : row.metric === 'profit'
                                                      ? t.metricProfit
                                                      : t.metricMos;
                                        const fmtCell = (val: number | null) => {
                                          if (val === null) return '—';
                                          if (row.isPercent) {
                                            return `${formatNumber(val, 1)}%`;
                                          }
                                          if (row.isCurrency) {
                                            return formatCurrency(val, currency, {
                                              accountingNegative: true,
                                            });
                                          }
                                          return formatNumber(val, 1);
                                        };
                                        const deltaVal = row.delta;
                                        const isPositiveGood =
                                          row.metric === 'profit' ||
                                          row.metric === 'contribution_margin' ||
                                          row.metric === 'total_revenue' ||
                                          row.metric === 'mos_pct';
                                        const isGood =
                                          deltaVal !== null && deltaVal !== 0
                                            ? isPositiveGood
                                              ? deltaVal > 0
                                              : deltaVal < 0
                                            : null;
                                        return (
                                          <tr key={row.metric}>
                                            <td className="px-2.5 py-1.5 text-start font-medium text-[var(--text-secondary)]">
                                              {label}
                                            </td>
                                            <td className="font-num px-2.5 py-1.5 text-end text-[var(--text-secondary)]">
                                              {fmtCell(row.before)}
                                            </td>
                                            <td className="font-num px-2.5 py-1.5 text-end font-semibold text-[var(--text-primary)]">
                                              {fmtCell(row.after)}
                                            </td>
                                            <td
                                              className={`font-num px-2.5 py-1.5 text-end font-semibold ${
                                                isGood === true
                                                  ? 'text-[var(--semantic-profit)]'
                                                  : isGood === false
                                                    ? 'text-[var(--semantic-loss)]'
                                                    : 'text-[var(--text-muted)]'
                                              }`}
                                            >
                                              {deltaVal === null
                                                ? '—'
                                                : `${deltaVal > 0 ? '+' : ''}${fmtCell(deltaVal)}`}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}

                            {/* Report Writer PDF Export Action */}
                            {msg.offerPdfExport && (
                              <button
                                type="button"
                                onClick={() => {
                                  exportAnalysisToPdf(
                                    analysis,
                                    evaluated,
                                    currency,
                                    language,
                                  );
                                  setExportedPdfMsgIds((prev) => ({
                                    ...prev,
                                    [msg.id]: true,
                                  }));
                                }}
                                className={`flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-[20px] px-3 text-[12.5px] font-semibold ${
                                  exportedPdfMsgIds[msg.id]
                                    ? 'lime-sheen-btn bg-[#B6E21E] text-[#0B0B0B]'
                                    : 'liquid-glass-btn text-white'
                                }`}
                              >
                                {exportedPdfMsgIds[msg.id] ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>{t.exportPdfDone}</span>
                                  </>
                                ) : (
                                  <>
                                    <FileText className="h-3.5 w-3.5" />
                                    <span>{t.exportPdfBtn}</span>
                                  </>
                                )}
                              </button>
                            )}

                            {/* Excel Column Mapping Confirmation Card */}
                            {msg.excelImportPreview && (
                              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                                    {t.excelMapTitle}
                                  </span>
                                  {msg.excelImportPreview.rowCount > 0 && (
                                    <span className="font-num shrink-0 text-[10.5px] text-[var(--text-muted)]">
                                      {msg.excelImportPreview.rowCount} {t.excelRowsFound}
                                    </span>
                                  )}
                                </div>

                                <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                                  {(
                                    [
                                      ['FC', msg.excelImportPreview.mappedColumns.fc, msg.excelImportPreview.proposal.fixedCosts],
                                      ['R', msg.excelImportPreview.mappedColumns.r, msg.excelImportPreview.proposal.sellingPricePerUnit],
                                      ['VC', msg.excelImportPreview.mappedColumns.vc, msg.excelImportPreview.proposal.variableCostPerUnit],
                                      ['Volume', msg.excelImportPreview.mappedColumns.volume, msg.excelImportPreview.proposal.expectedUnitsToSell],
                                    ] as [string, string | null | undefined, number | null | undefined][]
                                  ).map(([code, colName, val]) => (
                                    <div
                                      key={code}
                                      className="flex items-center justify-between rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5"
                                    >
                                      <span dir="ltr" className="font-mono font-semibold text-[var(--text-secondary)]">
                                        {code}: <span className="font-sans font-normal text-[var(--text-muted)]">{colName || '—'}</span>
                                      </span>
                                      <span className="font-num font-bold text-[var(--text-primary)]">
                                        {val !== null && val !== undefined ? formatNumber(val, 0) : '—'}
                                      </span>
                                    </div>
                                  ))}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!msg.excelImportPreview) return;
                                    onOpenNewAnalysisFromAi(msg.excelImportPreview.proposal);
                                    onClose();
                                  }}
                                  className="lime-sheen-btn mt-3 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-[20px] bg-[#B6E21E] px-3 text-[12.5px] font-semibold text-[#0B0B0B]"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  <span>{t.excelConfirmBtn}</span>
                                </button>
                              </div>
                            )}

                            {/* Inline Missing-Input Quick Form */}
                            {msg.missingFields && msg.missingFields.length > 0 && (
                              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                                <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                                  {t.missingTitle}
                                </p>
                                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                                  {t.missingSubtitle}
                                </p>
                                <div className="mt-2.5 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                                  {(
                                    [
                                      ['sellingPricePerUnit', t.fieldPrice],
                                      ['variableCostPerUnit', t.fieldVariable],
                                      ['fixedCosts', t.fieldFixed],
                                      ['expectedUnits', t.fieldExpectedUnits],
                                    ] as [AiMissingFieldKey, string][]
                                  ).map(([fieldKey, label]) => {
                                    const shouldShow =
                                      msg.missingFields?.includes(fieldKey) ||
                                      fieldKey !== 'expectedUnits';
                                    if (!shouldShow) return null;
                                    const currentVal =
                                      quickFillValues[msg.id]?.[fieldKey] ??
                                      (msg.mode === 'my_data'
                                        ? fieldKey === 'sellingPricePerUnit' &&
                                          analysis.sellingPricePerUnit !== null
                                          ? String(analysis.sellingPricePerUnit)
                                          : fieldKey === 'variableCostPerUnit' &&
                                              evaluated.hasVariableInput
                                            ? String(evaluated.effectiveVariableCost)
                                            : fieldKey === 'fixedCosts' &&
                                                evaluated.hasFixedInput
                                              ? String(evaluated.effectiveFixedCosts)
                                              : ''
                                        : '');
                                    return (
                                      <label
                                        key={fieldKey}
                                        className="block space-y-1"
                                      >
                                        <span className="block truncate text-[10.5px] font-medium text-[var(--text-secondary)]">
                                          {label}
                                        </span>
                                        <input
                                          type="number"
                                          inputMode="decimal"
                                          min="0"
                                          step="any"
                                          value={currentVal}
                                          onChange={(e) => {
                                            const v = e.target.value;
                                            setQuickFillValues((prev) => ({
                                              ...prev,
                                              [msg.id]: {
                                                ...prev[msg.id],
                                                [fieldKey]: v,
                                              },
                                            }));
                                          }}
                                          placeholder="0"
                                          className="font-num min-h-[44px] w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 text-[16px] text-[var(--text-primary)]"
                                        />
                                      </label>
                                    );
                                  })}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleSubmitQuickFill(msg)}
                                  className="liquid-glass-btn mt-3 flex min-h-[38px] w-full items-center justify-center rounded-[20px] px-3 text-[12.5px] font-semibold text-white"
                                >
                                  {t.calculateNow}
                                </button>
                              </div>
                            )}

                            {/* Extracted Numbers Confirmation Card (from attached photo/PDF) */}
                            {msg.proposedChange &&
                              msg.proposedChange.isExtractionProposal &&
                              !dismissedExtractionMsgIds[msg.id] && (
                                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                                        {t.extractConfirmQuestion}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                                        {msg.proposedChange.label}
                                      </p>
                                    </div>
                                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#B6E21E]" />
                                  </div>

                                  <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11.5px]">
                                    {(
                                      [
                                        ['FC', msg.proposedChange.fixedCosts, true],
                                        ['R', msg.proposedChange.sellingPricePerUnit, true],
                                        ['VC', msg.proposedChange.variableCostPerUnit, true],
                                        [
                                          'Q',
                                          msg.proposedChange.expectedUnitsToSell ??
                                            msg.proposedChange.expectedMonthlyUnits,
                                          false,
                                        ],
                                        [t.metricProfit, msg.proposedChange.targetProfit, true],
                                      ] as [string, number | null | undefined, boolean][]
                                    )
                                      .filter(([, val]) => val !== null && val !== undefined)
                                      .map(([label, val, isCurr]) => (
                                        <div
                                          key={label}
                                          className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5"
                                        >
                                          <span className="truncate font-medium text-[var(--text-secondary)]">
                                            {label}
                                          </span>
                                          <span
                                            dir="ltr"
                                            className="font-num font-bold text-[var(--text-primary)]"
                                          >
                                            {isCurr
                                              ? formatCurrency(val!, currency)
                                              : formatNumber(val!, 0)}
                                          </span>
                                        </div>
                                      ))}
                                  </div>

                                  <div className="mt-3 flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!msg.proposedChange) return;
                                        onOpenNewAnalysisFromAi(msg.proposedChange);
                                        onClose();
                                      }}
                                      className="lime-sheen-btn flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-[20px] bg-[#B6E21E] px-3 text-[12.5px] font-semibold text-[#0B0B0B]"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                      <span>{t.extractUseBtn}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDismissedExtractionMsgIds((prev) => ({
                                          ...prev,
                                          [msg.id]: true,
                                        }))
                                      }
                                      className="flex min-h-[38px] items-center justify-center rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 text-[12.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    >
                                      {t.extractCancelBtn}
                                    </button>
                                  </div>
                                </div>
                              )}

                            {/* Deterministic Actionable Scenario / External Calculation Card */}
                            {msg.proposedChange &&
                              !msg.proposedChange.isExtractionProposal &&
                              evalCard && (
                              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                                    {msg.proposedChange.label}
                                  </span>
                                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#B6E21E]" />
                                </div>

                                <div className="mt-2.5 grid grid-cols-2 gap-2">
                                  <div className="rounded-lg bg-[var(--bg-input)] px-2.5 py-2">
                                    <p className="truncate text-[10px] font-medium text-[var(--text-muted)]">
                                      {t.metricBep}
                                    </p>
                                    <p className="font-num mt-0.5 text-[13px] font-bold text-[var(--text-primary)]">
                                      {evalCard.breakEvenUnits !== null ? (
                                        <UnitValue
                                          value={formatNumber(evalCard.breakEvenUnits, 2)}
                                          unit={c.unitsShort}
                                          language={language}
                                          unitClassName="text-[0.78em] font-medium text-[var(--text-muted)]"
                                        />
                                      ) : (
                                        '—'
                                      )}
                                    </p>
                                  </div>

                                  <div className="rounded-lg bg-[var(--bg-input)] px-2.5 py-2">
                                    <p className="truncate text-[10px] font-medium text-[var(--text-muted)]">
                                      {t.metricProfit}
                                    </p>
                                    <p
                                      dir="ltr"
                                      className={`font-num mt-0.5 text-[13px] font-bold ${
                                        evalCard.netProfit > 0.004
                                          ? 'text-[var(--semantic-profit)]'
                                          : evalCard.netProfit < -0.004
                                            ? 'text-[var(--semantic-loss)]'
                                            : 'text-[var(--semantic-breakeven)]'
                                      }`}
                                    >
                                      {evalCard.hasScenarioVolume
                                        ? formatCurrency(
                                            evalCard.netProfit,
                                            currency,
                                            { accountingNegative: true },
                                          )
                                        : '—'}
                                    </p>
                                  </div>

                                  <div className="rounded-lg bg-[var(--bg-input)] px-2.5 py-2">
                                    <p className="truncate text-[10px] font-medium text-[var(--text-muted)]">
                                      {t.metricMos}
                                    </p>
                                    <p className="font-num mt-0.5 text-[13px] font-bold text-[var(--text-primary)]">
                                      {evalCard.marginOfSafetyRatio !== null
                                        ? `${formatNumber(
                                            evalCard.marginOfSafetyRatio * 100,
                                            1,
                                          )}%`
                                        : '—'}
                                    </p>
                                  </div>

                                  <div className="rounded-lg bg-[var(--bg-input)] px-2.5 py-2">
                                    <p className="truncate text-[10px] font-medium text-[var(--text-muted)]">
                                      {t.metricMonths}
                                    </p>
                                    <p className="font-num mt-0.5 text-[13px] font-bold text-[var(--text-primary)]">
                                      {evalCard.monthsToBreakEven !== null
                                        ? formatNumber(
                                            evalCard.monthsToBreakEven,
                                            1,
                                          )
                                        : '—'}
                                    </p>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!msg.proposedChange) return;
                                    if (
                                      msg.proposedChange.actionType ===
                                      'open_new_analysis'
                                    ) {
                                      onOpenNewAnalysisFromAi(
                                        msg.proposedChange,
                                      );
                                      onClose();
                                    } else {
                                      onApplyAiProposal(msg.proposedChange);
                                      setAppliedProposalMsgIds((prev) => ({
                                        ...prev,
                                        [msg.id]: true,
                                      }));
                                    }
                                  }}
                                  className={`mt-3 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-[20px] px-3 text-[12.5px] font-semibold ${
                                    wasApplied
                                      ? 'lime-sheen-btn bg-[#B6E21E] text-[#0B0B0B]'
                                      : 'liquid-glass-btn text-white'
                                  }`}
                                >
                                  {msg.proposedChange.actionType ===
                                  'open_new_analysis' ? (
                                    <>
                                      <span>{t.openNewAnalysis}</span>
                                      <ArrowRight
                                        className={`h-3.5 w-3.5 ${
                                          isRtl ? 'scale-x-[-1]' : ''
                                        }`}
                                      />
                                    </>
                                  ) : wasApplied ? (
                                    <>
                                      <Check className="h-3.5 w-3.5" />
                                      <span>{t.applied}</span>
                                    </>
                                  ) : (
                                    <>
                                      <span>{t.applyToAnalysis}</span>
                                      <ArrowRight
                                        className={`h-3.5 w-3.5 ${
                                          isRtl ? 'scale-x-[-1]' : ''
                                        }`}
                                      />
                                    </>
                                  )}
                                </button>
                              </div>
                            )}

                            {/* Grounding Sources (only when Google Search ran) */}
                            {msg.groundingLinks && msg.groundingLinks.length > 0 && (
                              <div className="space-y-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2">
                                <p className="text-[10.5px] font-semibold text-[var(--text-muted)] uppercase">
                                  {t.sourcesLabel}
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {msg.groundingLinks.map((link) => (
                                    <a
                                      key={link.uri}
                                      href={link.uri}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[#B6E21E]"
                                    >
                                      <span className="max-w-[180px] truncate">
                                        {link.title}
                                      </span>
                                      <ExternalLink className="h-2.5 w-2.5 shrink-0 text-[var(--text-muted)]" />
                                    </a>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Copy + Read Aloud + Explain more + Thumbs Up / Down Controls */}
                            {!msg.isStreaming && (
                              <div className="space-y-1.5 pt-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-muted)]">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopyMessage(msg.id, msg.text)
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                                    >
                                      {copiedMsgId === msg.id ? (
                                        <>
                                          <Check className="h-3 w-3 text-[#84A80C] dark:text-[#B6E21E]" />
                                          <span>{t.copied}</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="h-3 w-3" />
                                          <span>{t.copy}</span>
                                        </>
                                      )}
                                    </button>

                                    {msg.text.trim() && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleToggleReadAloud(msg.id, msg.text)
                                        }
                                        aria-label={
                                          speakingMsgId === msg.id
                                            ? t.readAloudStop
                                            : t.readAloudStart
                                        }
                                        className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-medium transition-colors ${
                                          speakingMsgId === msg.id
                                            ? 'bg-[#B6E21E]/25 text-[#0B0B0B] dark:text-[#B6E21E]'
                                            : 'hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                                        }`}
                                      >
                                        {speakingMsgId === msg.id ? (
                                          <>
                                            <Square className="h-2.5 w-2.5 fill-current" />
                                            <span>{t.readAloudStop}</span>
                                          </>
                                        ) : (
                                          <>
                                            <Volume2 className="h-3 w-3" />
                                            <span>{t.readAloudStart}</span>
                                          </>
                                        )}
                                      </button>
                                    )}

                                    {msg.canExplainMore &&
                                      prevUserPromptForMsg &&
                                      !sending && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void sendRequest(
                                              msg.mode,
                                              prevUserPromptForMsg,
                                              { explainMore: true },
                                            )
                                          }
                                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[#B6E21E]"
                                        >
                                          <Sparkles className="h-3 w-3 text-[#84A80C] dark:text-[#B6E21E]" />
                                          <span>{t.explainMore}</span>
                                        </button>
                                      )}
                                  </div>

                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleFeedback(msg.id, 'up')}
                                      aria-label={t.helpful}
                                      className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                                        msg.feedback === 'up'
                                          ? 'bg-[#B6E21E]/25 text-[#0B0B0B] dark:text-[#B6E21E]'
                                          : 'hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                                      }`}
                                    >
                                      <ThumbsUp className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleFeedback(msg.id, 'down')}
                                      aria-label={t.notHelpful}
                                      className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                                        msg.feedback === 'down'
                                          ? 'bg-[var(--semantic-loss-soft)] text-[var(--semantic-loss)]'
                                          : 'hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                                      }`}
                                    >
                                      <ThumbsDown className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {ttsNotice && ttsNotice.msgId === msg.id && (
                                  <p className="flex items-center gap-1 text-[11px] font-medium text-[var(--semantic-breakeven)]">
                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                    <span>{ttsNotice.text}</span>
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Active Stop Control bar while streaming */}
                  {sending && (
                    <div className="flex items-center justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={stopGeneration}
                        className="liquid-glass-btn inline-flex min-h-[28px] items-center gap-1.5 rounded-[20px] px-3 text-[11px] font-semibold text-white"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        <span>{t.stop}</span>
                      </button>
                    </div>
                  )}

                  {/* Quick Follow-Up Suggested Chips while chatting */}
                  {!sending && (
                    <div className="flex gap-1.5 overflow-x-auto pt-1 pb-0.5">
                      {suggestedChips.map((chip, idx) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => {
                            if (mode === 'external' && idx === 2) {
                              fileInputRef.current?.click();
                              return;
                            }
                            if (mode === 'external' && (idx === 0 || idx === 1)) {
                              textareaRef.current?.focus();
                              return;
                            }
                            void sendRequest(mode, chip);
                          }}
                          className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[#0B0B0B] hover:text-[var(--text-primary)] dark:hover:border-[#B6E21E]"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  )}

                  <div ref={listEndRef} />
                </div>
              )}
            </div>

            {/* Fixed Bottom Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendRequest();
              }}
              className="pb-safe shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5"
            >
              {/* Hidden File Inputs for Spreadsheet + Camera + Gallery + PDF */}
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xls,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  void handleExternalFileChange(file);
                  e.target.value = '';
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const list = e.target.files ? Array.from(e.target.files) : [];
                  void handleMultimodalFilesAdded(list);
                  e.target.value = '';
                }}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  const list = e.target.files ? Array.from(e.target.files) : [];
                  void handleMultimodalFilesAdded(list);
                  e.target.value = '';
                }}
              />
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  const list = e.target.files ? Array.from(e.target.files) : [];
                  void handleMultimodalFilesAdded(list);
                  e.target.value = '';
                }}
              />

              {/* External Data Bar (Spreadsheet Upload + Attached Chip) */}
              {mode === 'external' && (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={!isAvailable || sending}
                    className="inline-flex min-h-[30px] items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[#B6E21E] disabled:opacity-50"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>{t.uploadFile}</span>
                  </button>

                  {externalFileName && (
                    <span className="inline-flex max-w-[210px] items-center gap-1.5 rounded-full bg-[#B6E21E]/25 px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)]">
                      <span className="truncate">
                        {t.attachedFile}: {externalFileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setExternalFileName(null);
                          setExternalFileSummary('');
                          setExternalSpreadsheetMeta(null);
                        }}
                        aria-label={t.removeAttachment}
                        className="shrink-0 hover:opacity-75"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                </div>
              )}

              {/* Multimodal Attachment Preview Chips */}
              {pendingAttachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {pendingAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex max-w-[215px] items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] p-1.5 pe-2"
                    >
                      {att.previewUrl ? (
                        <img
                          src={att.previewUrl}
                          alt={att.name}
                          draggable={false}
                          className="h-9 w-9 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--semantic-loss-soft)] text-[var(--semantic-loss)]">
                          <FileText className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                          {att.name}
                        </p>
                        <p className="font-num text-[10px] text-[var(--text-muted)]">
                          {formatFileSize(att.size)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemovePendingAttachment(att.id)}
                        aria-label={t.removeAttachment}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Attachment Validation Error Banner */}
              {attachmentError && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--semantic-loss)]/35 bg-[var(--semantic-loss-soft)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--semantic-loss)]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{attachmentError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachmentError(null)}
                    aria-label={c.close}
                    className="shrink-0 hover:opacity-75"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Small Transcribing State */}
              {recordingState === 'transcribing' && (
                <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#84A80C] dark:text-[#B6E21E]" />
                  <span>{t.voiceTranscribing}</span>
                </div>
              )}

              <div className="flex items-end gap-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2 py-1.5 focus-within:border-[#B6E21E]">
                {/* "+" Multimodal Attachment Menu Button */}
                <div ref={attachMenuContainerRef} className="relative mb-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAttachMenuOpen((p) => !p)}
                    disabled={!isAvailable || sending}
                    title={t.attachAddLabel}
                    aria-label={t.attachAddLabel}
                    aria-expanded={attachMenuOpen}
                    className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                      attachMenuOpen
                        ? 'border-[#B6E21E] bg-[#B6E21E] text-[#0B0B0B]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[#B6E21E]'
                    } disabled:opacity-45`}
                  >
                    <Plus className="h-4 w-4" />
                  </button>

                  <AnimatePresence>
                    {attachMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.96 }}
                        transition={{ duration: 0.14 }}
                        className="absolute start-0 bottom-[calc(100%+8px)] z-30 w-52 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1.5 shadow-2xl"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setAttachMenuOpen(false);
                            cameraInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
                        >
                          <Camera className="h-4 w-4 shrink-0 text-[#84A80C] dark:text-[#B6E21E]" />
                          <span className="truncate">{t.attachCamera}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAttachMenuOpen(false);
                            galleryInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
                        >
                          <ImageIcon className="h-4 w-4 shrink-0 text-[#84A80C] dark:text-[#B6E21E]" />
                          <span className="truncate">{t.attachGallery}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAttachMenuOpen(false);
                            pdfInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
                        >
                          <FileText className="h-4 w-4 shrink-0 text-[#84A80C] dark:text-[#B6E21E]" />
                          <span className="truncate">{t.attachPdf}</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  dir={
                    prompt.trim()
                      ? containsArabic(prompt)
                        ? 'rtl'
                        : 'ltr'
                      : isRtl
                        ? 'rtl'
                        : 'ltr'
                  }
                  value={prompt}
                  disabled={!isAvailable}
                  onFocus={() => {
                    window.setTimeout(() => {
                      listEndRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'end',
                      });
                    }, 120);
                  }}
                  onPaste={handleComposerPaste}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  enterKeyHint="send"
                  placeholder={
                    mode === 'external'
                      ? t.placeholderExternal
                      : t.placeholderAsk
                  }
                  className="max-h-28 min-h-[44px] flex-1 resize-none bg-transparent px-1 py-2 text-[16px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-50"
                />

                {/* Microphone Voice Input Button */}
                <button
                  type="button"
                  onClick={handleMicButtonClick}
                  disabled={
                    !isAvailable ||
                    sending ||
                    recordingState === 'transcribing'
                  }
                  title={
                    recordingState === 'recording' ? t.stop : t.voiceStart
                  }
                  aria-label={
                    recordingState === 'recording' ? t.stop : t.voiceStart
                  }
                  data-mic-state={recordingState}
                  className={`mb-0.5 flex h-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                    recordingState === 'recording'
                      ? 'gap-1.5 border border-red-500/45 bg-red-500/15 px-2.5 text-red-600 dark:text-red-400'
                      : recordingState === 'transcribing'
                        ? 'w-9 bg-[#B6E21E]/25 text-[var(--text-primary)]'
                        : 'w-9 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                  } disabled:opacity-45`}
                >
                  {recordingState === 'transcribing' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : recordingState === 'recording' ? (
                    <>
                      <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-500" />
                      <span
                        dir="ltr"
                        className="font-num text-[11.5px] font-bold tabular-nums"
                      >
                        {formatElapsedTimer(recordingSeconds)}
                      </span>
                    </>
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>

                {sending ? (
                  <button
                    type="button"
                    onClick={stopGeneration}
                    aria-label={t.stop}
                    className="liquid-glass-btn mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={
                      !isAvailable ||
                      !hasSendContent ||
                      recordingState === 'recording' ||
                      recordingState === 'transcribing'
                    }
                    aria-label={t.send}
                    className={`mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      hasSendContent &&
                      isAvailable &&
                      recordingState === 'idle'
                        ? 'lime-sheen-btn bg-[#B6E21E] text-[#0B0B0B] shadow-xs'
                        : 'liquid-glass-chip text-white opacity-45'
                    }`}
                  >
                    <Send className="h-4 w-4 rtl:scale-x-[-1]" />
                  </button>
                )}
              </div>

              {voiceError && (
                <div className="mt-1.5 flex items-start justify-between gap-2 px-1 text-[11px] leading-snug font-medium text-[var(--semantic-loss)]">
                  <span className="bp-selectable min-w-0 flex-1 select-text break-words">
                    {voiceError.message}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {voiceError.canRetry && (
                      <button
                        type="button"
                        onClick={handleRetryVoiceTranscribe}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-input)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-primary)]"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>{t.voiceRetry}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setVoiceError(null);
                        pendingAudioRetryRef.current = null;
                      }}
                      aria-label={c.close}
                      className="mt-0.5 shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
