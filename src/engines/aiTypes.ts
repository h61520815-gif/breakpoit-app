import { CurrencyCode, Language } from '../utils/formatters';
import { AiSkillId } from './aiSkills';

export type AiMode = 'general' | 'my_data' | 'external';

export type AiMissingFieldKey =
  | 'sellingPricePerUnit'
  | 'variableCostPerUnit'
  | 'fixedCosts'
  | 'expectedUnits';

export interface AiGroundingLink {
  title: string;
  uri: string;
}

export interface AiUserMemory {
  preferredLanguage?: Language;
  preferredCurrency?: CurrencyCode;
  typicalProduct?: string;
  businessType?: string;
  updatedAt?: string;
}

export interface AiProposedScenarioValues {
  actionType: 'apply_to_analysis' | 'open_new_analysis';
  label: string;
  isExtractionProposal?: boolean;
  fixedCosts?: number | null;
  variableCostPerUnit?: number | null;
  sellingPricePerUnit?: number | null;
  expectedUnitsToSell?: number | null;
  expectedMonthlyUnits?: number | null;
  targetProfit?: number | null;
}

export interface AiWhatIfComparisonRow {
  metric:
    | 'bep_units'
    | 'bep_revenue'
    | 'contribution_margin'
    | 'total_revenue'
    | 'total_cost'
    | 'profit'
    | 'mos_pct';
  before: number | null;
  after: number | null;
  delta: number | null;
  isCurrency?: boolean;
  isPercent?: boolean;
}

export interface AiExcelImportPreview {
  fileName?: string;
  sheetName?: string;
  rowCount: number;
  mappedColumns: {
    fc?: string | null;
    r?: string | null;
    vc?: string | null;
    volume?: string | null;
    period?: string | null;
    targetProfit?: string | null;
  };
  proposal: AiProposedScenarioValues;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mode: AiMode;
  usedSkill?: AiSkillId | null;
  whatIfRows?: AiWhatIfComparisonRow[] | null;
  offerPdfExport?: boolean;
  excelImportPreview?: AiExcelImportPreview | null;
  groundingLinks?: AiGroundingLink[];
  canExplainMore?: boolean;
  isStreaming?: boolean;
  feedback?: 'up' | 'down' | null;
  proposedChange?: AiProposedScenarioValues | null;
  missingFields?: AiMissingFieldKey[];
  attachmentNames?: string[];
  error?: string | null;
  createdAt: string;
}

export interface AiChatThread {
  id: string;
  analysisId?: string | null;
  mode: AiMode;
  title: string;
  summary?: string;
  summaryMessageCount?: number;
  messages: AiChatMessage[];
  createdAt: string;
  updatedAt: string;
}
