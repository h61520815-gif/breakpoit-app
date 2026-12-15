export type AiSkillId =
  | 'explain_breakeven'
  | 'what_if'
  | 'compare_periods'
  | 'report_writer'
  | 'import_excel';

export type AiToolName =
  | 'calculate_breakeven'
  | 'run_what_if'
  | 'compare_saved_periods'
  | 'prepare_report_export'
  | 'map_excel_columns'
  | 'request_missing_inputs'
  | 'propose_extracted_numbers';

export interface AiSkillDefinition {
  name: AiSkillId;
  /** Short one-line description exposed during Turn 1 routing so the assistant decides whether to load full instructions. */
  description: string;
  /** Step-by-step execution instructions loaded lazily only after load_skill(name) is invoked. */
  instructions: string;
  /** Whitelisted tools this skill is permitted to invoke. */
  allowedTools: AiToolName[];
}

export type AiEnabledSkillsMap = Record<AiSkillId, boolean>;

export const DEFAULT_ENABLED_SKILLS: AiEnabledSkillsMap = {
  explain_breakeven: true,
  what_if: true,
  compare_periods: true,
  report_writer: true,
  import_excel: true,
};

export const AI_SKILLS_REGISTRY: Record<AiSkillId, AiSkillDefinition> = {
  explain_breakeven: {
    name: 'explain_breakeven',
    description:
      'Use when explaining break-even results, formulas, Margin of Safety, or why break-even is high.',
    allowedTools: ['calculate_breakeven', 'request_missing_inputs'],
    instructions: [
      'SKILL: explain_breakeven',
      'Goal: Explain the live open analysis break-even results step by step using strictly verified calculator outputs.',
      'Steps:',
      '1. Inspect LIVE SCREEN INPUTS (activeAnalysis.inputs) for fixedCosts (FC), sellingPricePerUnit (R), variableCostPerUnit (VC), expectedUnitsToSell (Q), expectedMonthlyUnits, and targetProfit. NEVER take numbers from earlier chat turns or history.',
      '2. Start the very first line of your reply with the exact verification line ("Data used: FC = ..., R = ..., VC = ..., Q = ..." or localized equivalent).',
      '3. If FC, R, or VC is missing/null, state clearly which exact field is missing, call request_missing_inputs with those missing keys, and never invent a number.',
      '4. Otherwise, call calculate_breakeven with the exact live numbers so ALL metrics come from the calculator tool (never mental math).',
      '5. Present each formula in a mobile-friendly stacked card or block (title, equation, substitution in the exact same order, bold result), writing EVERY division as a stacked vertical fraction [[frac:numerator|denominator]] (never "/") and keeping numbers/symbols LTR, followed by a short step-by-step accounting interpretation.',
    ].join('\n'),
  },

  what_if: {
    name: 'what_if',
    description:
      'Use when testing % or numeric changes to price, variable cost, fixed cost, or volume and showing before/after results.',
    allowedTools: ['run_what_if', 'request_missing_inputs'],
    instructions: [
      'SKILL: what_if',
      'Goal: Simulate changes to unit price, variable cost per unit, fixed costs, or expected volume using the deterministic calculator tool and show a before/after table.',
      'Steps:',
      '1. Read base values strictly from LIVE SCREEN INPUTS (activeAnalysis.inputs) unless explicit base numbers are in the latest user message. If base price, variable cost, or fixed costs are missing, name the exact missing field, call request_missing_inputs, and stop concisely.',
      '2. Start your reply with the exact verification line ("Data used: FC = ..., R = ..., VC = ..., Q = ..." or localized equivalent).',
      '3. Parse the requested changes (percentages or explicit new values) and ALWAYS call run_what_if. Never compute before/after metrics in your head.',
      '4. Present a crisp markdown Before / After comparison table (Metric | Before | After | Change) using ONLY the exact numbers returned by run_what_if, followed by 1-2 short takeaways.',
      '5. Keep answers in the exact language of the user message.',
    ].join('\n'),
  },

  compare_periods: {
    name: 'compare_periods',
    description:
      'Use when comparing saved analyses across months, quarters, or years and summarizing trends.',
    allowedTools: ['compare_saved_periods'],
    instructions: [
      'SKILL: compare_periods',
      'Goal: Compare the user’s saved analyses across periods using exact calculator outputs and summarize the financial trend.',
      'Steps:',
      '1. Call compare_saved_periods (optionally filtering by periodIds if the user named specific analyses, otherwise leave empty to compare recent saved periods).',
      '2. If fewer than 2 saved periods are available, explain clearly and invite the user to save at least 2 periods.',
      '3. Present a clean markdown comparison table across periods (Period | Model | BEP Units | Revenue | Total Cost | Profit | Margin of Safety %) using ONLY the tool output.',
      '4. Follow the table with a short written trend summary covering: profit & revenue trajectory, break-even movement, strongest/weakest period, and overall combined result.',
    ].join('\n'),
  },

  report_writer: {
    name: 'report_writer',
    description:
      'Use when generating an executive or presentation-ready break-even summary with insights, recommendations, and PDF export.',
    allowedTools: [
      'calculate_breakeven',
      'prepare_report_export',
      'request_missing_inputs',
    ],
    instructions: [
      'SKILL: report_writer',
      'Goal: Produce a concise, presentation-ready summary grounded in calculator numbers and enable one-click PDF export.',
      'Steps:',
      '1. Check Active BreakPoint Context JSON for core inputs. If price, variable cost, or fixed costs are missing, call request_missing_inputs.',
      '2. Call calculate_breakeven on the active inputs so every reported KPI is verified by the calculator tool.',
      '3. Call prepare_report_export with format "pdf" and a concise report title so the UI attaches the PDF Export button under your summary.',
      '4. Structure your reply cleanly for slides/executive reading:',
      '   - Title',
      '   - Key Numbers (Break-Even Units & Sales, Price, Variable Cost/Unit, Fixed Costs, Profit, Margin of Safety)',
      '   - 3 Insights (strictly grounded in the tool numbers)',
      '   - 2 Actionable Recommendations',
      '   - Brief line pointing to the PDF Export button below.',
    ].join('\n'),
  },

  import_excel: {
    name: 'import_excel',
    description:
      'Use when mapping an uploaded or pasted .xls/.xlsx/.csv sheet to FC, R, VC, Volume and confirming before creating a new analysis.',
    allowedTools: ['map_excel_columns', 'calculate_breakeven'],
    instructions: [
      'SKILL: import_excel',
      'Goal: Read uploaded or pasted spreadsheet rows, map columns to FC, R, VC, and Volume, ask the user to confirm the mapping, and prepare a new analysis.',
      'Steps:',
      '1. Check External Pasted/Uploaded Data (or user prompt) for spreadsheet headers/rows. If no file or tabular text was provided yet, politely instruct the user to upload a .xls/.xlsx/.csv file using the attachment button or paste rows.',
      '2. Call map_excel_columns to deterministically inspect headers and sample rows and detect mappings for FC (Fixed Cost), R (Unit Price / Revenue per Unit), VC (Variable Cost per Unit), Volume (Expected Units / Monthly Sales), and optional Period/Target Profit.',
      '3. Present the proposed column mapping (e.g. FC <- Column X, R <- Column Y, VC <- Column Z, Volume <- Column W) and preview the extracted sample values.',
      '4. Explicitly ask the user to confirm the mapping (and point out the confirmation card button below to fill & open the new analysis).',
    ].join('\n'),
  },
};

export const AI_SKILL_LIST: AiSkillDefinition[] = Object.values(AI_SKILLS_REGISTRY);

export function isValidSkillId(value: unknown): value is AiSkillId {
  return typeof value === 'string' && value in AI_SKILLS_REGISTRY;
}

export function normalizeEnabledSkills(raw: unknown): AiEnabledSkillsMap {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ENABLED_SKILLS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    explain_breakeven:
      typeof obj.explain_breakeven === 'boolean' ? obj.explain_breakeven : true,
    what_if: typeof obj.what_if === 'boolean' ? obj.what_if : true,
    compare_periods:
      typeof obj.compare_periods === 'boolean' ? obj.compare_periods : true,
    report_writer:
      typeof obj.report_writer === 'boolean' ? obj.report_writer : true,
    import_excel:
      typeof obj.import_excel === 'boolean' ? obj.import_excel : true,
  };
}
