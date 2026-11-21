import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  executeWithRetryAndFallback,
  ResilienceExhaustedError,
} from './src/lib/geminiResilience';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_TEXT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_TEXT_MODEL = 'gemini-3.1-flash-lite';

interface FirebaseClientConfig {
  projectId: string;
  apiKey: string;
}

let firebaseClientConfig: FirebaseClientConfig | null = null;
try {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    firebaseClientConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseClientConfig;
  }
} catch (err) {
  console.warn('Could not read firebase-applet-config.json on server:', err);
}

class HttpStatusError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function getGenAI(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new HttpStatusError(
      'GEMINI_API_KEY is not configured. Please verify your key in Settings > Secrets.',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseGeminiError(err: unknown): {
  status: number;
  message: string;
  retryable: boolean;
  isTimeout?: boolean;
  origin?: 'backend_timeout' | 'gemini_rate_limit' | 'gemini_unavailable' | 'gemini_error';
} {
  if (err instanceof ResilienceExhaustedError) {
    return {
      status: err.status,
      message: err.message,
      retryable: err.status === 503 || err.status === 429,
      isTimeout: err.origin === 'backend_timeout',
      origin: err.origin,
    };
  }
  if (err instanceof HttpStatusError) {
    return {
      status: err.status,
      message: err.message,
      retryable: err.status === 503 || err.status === 429,
    };
  }

  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown AI error');
  const lower = raw.toLowerCase();
  const explicitStatus =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : null;
  const isTimeoutFlag =
    typeof err === 'object' &&
    err !== null &&
    'isTimeout' in err &&
    Boolean((err as { isTimeout?: unknown }).isTimeout);

  if (explicitStatus === 404 || lower.includes('404') || lower.includes('not_found') || lower.includes('not found')) {
    return {
      status: 404,
      message: 'The requested Gemini model or route is currently unavailable (HTTP 404). Please retry or verify model configuration.',
      retryable: false,
      origin: 'gemini_error',
    };
  }
  if (isTimeoutFlag || lower.includes('timed out') || lower.includes('timeout') || lower.includes('aborterror')) {
    return {
      status: 503,
      message: 'Gemini request timed out (HTTP 503).',
      retryable: true,
      isTimeout: true,
      origin: 'backend_timeout',
    };
  }
  if (
    explicitStatus === 503 ||
    explicitStatus === 502 ||
    explicitStatus === 504 ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('econnreset')
  ) {
    return {
      status: 503,
      message: 'Gemini AI service is temporarily busy or unreachable (HTTP 503). Please try again shortly.',
      retryable: true,
      origin: 'gemini_unavailable',
    };
  }
  if (explicitStatus === 429 || lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'AI rate limit reached (HTTP 429). Please wait a moment and click Retry.',
      retryable: true,
      origin: 'gemini_rate_limit',
    };
  }
  if (
    explicitStatus === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      message: 'Gemini API key was rejected (HTTP 403). Please check GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
      origin: 'gemini_error',
    };
  }

  return {
    status: explicitStatus && explicitStatus >= 400 && explicitStatus < 600 ? explicitStatus : 500,
    message: raw || 'Failed to generate AI response.',
    retryable: explicitStatus === 500,
    origin: 'gemini_error',
  };
}

async function generateContentWithResilience(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  fallbackModel?: string,
  options?: {
    timeoutMs?: number;
    totalBudgetMs?: number;
    maxAttemptsPerModel?: number;
    useLowThinkingForPrimary?: boolean;
  }
) {
  const models = fallbackModel && params.model !== fallbackModel
    ? [params.model, fallbackModel]
    : [params.model];

  const { value } = await executeWithRetryAndFallback({
    models,
    maxAttemptsPerModel: options?.maxAttemptsPerModel ?? 2,
    baseDelayMs: 850,
    maxDelayMs: 6500,
    timeoutMs: options?.timeoutMs ?? 28000,
    totalBudgetMs: options?.totalBudgetMs ?? 80000,
    isRetryableError: parseGeminiError,
    runAttempt: async ({ model, signal }) => {
      const existingConfig = params.config ?? {};
      const nextConfig =
        options?.useLowThinkingForPrimary && model === PRIMARY_TEXT_MODEL
          ? {
              ...existingConfig,
              abortSignal: signal,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            }
          : {
              ...existingConfig,
              abortSignal: signal,
            };

      return ai.models.generateContent({
        ...params,
        model,
        config: nextConfig,
      });
    },
    onAttemptLog: ({ model, attemptForModel, outcome, status, delayMs, latencyMs }) => {
      if (outcome !== 'success') {
        console.warn(
          `[Gemini resilience] model=${model} attempt=${attemptForModel} outcome=${outcome} status=${status ?? 'n/a'} latencyMs=${latencyMs}${
            delayMs ? ` nextDelayMs=${delayMs}` : ''
          }`
        );
      }
    },
  });

  return value;
}

// Lightweight token verification cache (60s TTL) using Firebase Auth REST lookup
const verifiedTokenCache = new Map<string, { uid: string; expiresAt: number }>();

async function verifyIdToken(idToken: string): Promise<string | null> {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4096) {
    return null;
  }
  const cached = verifiedTokenCache.get(idToken);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.uid;
  }
  if (!firebaseClientConfig?.apiKey) {
    return null;
  }
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseClientConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) {
      return null;
    }
    const data = (await resp.json()) as { users?: Array<{ localId?: string }> };
    const uid = data.users?.[0]?.localId;
    if (!uid) {
      return null;
    }
    verifiedTokenCache.set(idToken, { uid, expiresAt: Date.now() + 60_000 });
    return uid;
  } catch {
    return null;
  }
}

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const uid = await verifyIdToken(token);
  if (!uid) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }
  (req as Request & { uid?: string }).uid = uid;
  next();
}

const VALID_CATEGORIES = [
  'Food & Dining',
  'Rent & Bills',
  'Housing',
  'Utilities',
  'Transportation',
  'Healthcare',
  'Education',
  'Entertainment',
  'Shopping',
  'Travel',
  'Subscriptions',
  'Transfers',
  'Salary',
  'Income',
  'Investments',
  'Other',
];

const VALID_EVENT_KINDS = [
  'income_delta',
  'income_multiplier',
  'expense_delta',
  'one_time_outflow',
  'one_time_inflow',
  'loan_addition',
  'debt_extra_payment',
  'savings_contribution',
  'investment_contribution',
] as const;

const VALID_SCENARIO_TYPES = [
  'expense_adjustment',
  'income_change',
  'job_loss',
  'job_transition',
  'major_purchase',
  'loan_or_debt',
  'debt_repayment',
  'savings_or_investment',
  'relocation_or_housing',
  'education_or_family',
  'medical_emergency',
  'retirement_planning',
  'subscription_optimization',
  'compound_multi_event',
  'custom',
] as const;

function buildDeterministicSummaryText(ctx: Record<string, unknown> | undefined): string {
  if (!ctx) return 'No profile or ledger data provided.';
  const currency = String(ctx.currency ?? 'INR');
  const num = (k: string) => (typeof ctx[k] === 'number' ? Number(ctx[k]) : 0);
  const netCash = num('projectedMonthlyIncome') - num('monthlyExpenses');
  const activeDebts = Array.isArray(ctx.activeDebts) ? ctx.activeDebts : [];
  return [
    `Verified Deterministic Ledger Summary (${currency}):`,
    `- Liquid Total Balance: ${num('totalBalance')}`,
    `- Liabilities / Debt: ${num('liabilities')} across ${num('liabilityCount')} obligation(s) (${activeDebts.length} itemized debt account(s))`,
    `- Net Worth (Balance minus Liabilities): ${num('netWorth')}`,
    `- Expected Monthly Salary (Profile): ${num('expectedMonthlySalary')}`,
    `- Actual Bank Credits Recorded This Cycle: ${num('actualRecordedIncomeThisCycle')}`,
    `- Projected Monthly Income: ${num('projectedMonthlyIncome')}`,
    `- Monthly Expenses: ${num('monthlyExpenses')} (Prior month: ${num('previousMonthExpenses')}, Delta: ${num('expenseDeltaPct')}%)`,
    `- Monthly Net Cash Flow: ${netCash}`,
    `- Safe to Spend: ${num('safeToSpend')} (~${num('dailySafeAllowance')}/day)`,
    `- Savings Rate: ${num('savingsRatePct')}%`,
    `- Financial Health Score: ${num('healthScore')}/100`,
    `- Emergency Fund: ${num('emergencyFund')} (${num('emergencyRunwayMonths')} months runway)`,
    `- Monthly Recurring Obligations: ${num('monthlyRecurringCommitments')} (Subscriptions: ${num('monthlySubscriptionSpend')})`,
  ].join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'clearbalance',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      firebaseConfigured: Boolean(firebaseClientConfig?.apiKey && firebaseClientConfig?.projectId),
      hmrEnabled: process.env.DISABLE_HMR !== 'true',
      models: {
        primary: PRIMARY_TEXT_MODEL,
        fallback: FALLBACK_TEXT_MODEL,
      },
    });
  });

  // 1. Universal Natural-Language What-If Scenario Interpreter (multi-phase & clarification-aware)
  app.post('/api/ai/parse-whatif', requireAuth, async (req, res) => {
    try {
      const { promptText, financialContext } = req.body as {
        promptText?: unknown;
        financialContext?: Record<string, unknown>;
      };

      if (typeof promptText !== 'string' || !promptText.trim() || promptText.length > 1200) {
        res.status(400).json({ error: 'Please describe a What-If scenario in 1–1200 characters.' });
        return;
      }

      const ai = getGenAI();
      const summary = buildDeterministicSummaryText(financialContext);
      const categoriesJson = JSON.stringify(financialContext?.categoryBreakdown ?? []);
      const recurringJson = JSON.stringify(financialContext?.recurringObligations ?? []);
      const debtsJson = JSON.stringify(financialContext?.activeDebts ?? []);
      const goalsJson = JSON.stringify(financialContext?.goals ?? []);

      const response = await generateContentWithResilience(
        ai,
        {
          model: PRIMARY_TEXT_MODEL,
          contents: `Convert this personal finance "What-If" scenario into structured multi-event simulation parameters using the user's verified financial records. Do NOT perform final long-term balance forecasts—only extract clean structured events and assumptions so our deterministic calculation engine computes exact numbers.

${summary}
Category Spend Breakdown: ${categoriesJson}
Active Recurring / Subscriptions: ${recurringJson}
Active Debt Accounts: ${debtsJson}
Active Goals: ${goalsJson}

User Scenario Prompt:
"${promptText.trim()}"

STRICT INTERPRETATION RULES:
1. CLARIFICATION CHECK: If the scenario lacks essential numbers/terms needed to model responsibly—for example:
   - "Purchase a vehicle using savings and a loan" without vehicle cost or down-payment/loan split
   - "Help me save money", "Buy something", "Change my finances" without amount/percentage/category
   then set clarificationNeeded = true, write a concise clarificationQuestion, provide 3 complete clickable suggestedClarifications matching the user's currency, and set events = []. Do NOT invent user purchase prices or loan amounts.
2. Otherwise set clarificationNeeded = false, clarificationQuestion = "".
3. MULTI-EVENT / SEQUENTIAL TIMELINE: Model compound scenarios by emitting multiple ordered items in events[]:
   - For "lose my job for 4 months, spend 20,000 on relocation and then get a new job with 15% lower salary":
     * Event 1: kind="income_multiplier", percentage=-100, startMonth=1, durationMonths=4
     * Event 2: kind="one_time_outflow", oneTimeAmount=20000, startMonth=1, durationMonths=1
     * Event 3: kind="income_multiplier", percentage=-15, startMonth=5, durationMonths=999
   - For vehicle/home purchase using savings + loan with numbers:
     * Event 1: kind="one_time_outflow", oneTimeAmount=<downPayment>, startMonth=1, durationMonths=1
     * Event 2: kind="loan_addition", loanPrincipal=<loanAmount>, loanApr=<aprPercent or 9.5 if omitted>, loanTenureMonths=<months or 60 if omitted>, startMonth=1, durationMonths=<tenureMonths>
   - For "Reduce dining by 30%": kind="expense_delta", monthlyAmount=<negative 30% of Food & Dining spend>, startMonth=1, durationMonths=999, category="Food & Dining".
   - For "Cancel 2 subscriptions": kind="expense_delta", monthlyAmount=<negative sum of active unused/top subscriptions>, category="Subscriptions".
   - For "Save an additional 8,000 monthly": kind="savings_contribution", monthlyAmount=8000, startMonth=1, durationMonths=999.
   - For "Invest X monthly / retirement": kind="investment_contribution", monthlyAmount=X, and set annualReturnRatePct (e.g. 8) and annualInflationRatePct (e.g. 5 for multi-year retirement).
   - For "Repay multiple debts" (when debts exist): kind="debt_extra_payment", monthlyAmount=<specified extra payment or reasonable surplus allocation listed in missingAssumptions>, durationMonths=999.
4. durationMonths = 999 means permanent/ongoing through entire horizon; use exact positive integer for finite durations (e.g., 4 for 4 months, 60 for 5-year loan).
5. horizonMonths: default 24 (or 36–60 if loan/retirement tenure is longer, clamped 1..360).
6. Fill assumptionsUsed with clear bullet points of every baseline or rule applied, and missingAssumptions for any minor defaulted parameters (like APR if omitted).
7. Also populate legacy scalar fields (incomeDeltaMonthly, expenseDeltaMonthly, additionalMonthlySavings, oneTimePurchaseAmount, targetCategory) consistently for backward compatibility.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                clarificationNeeded: { type: Type.BOOLEAN },
                clarificationQuestion: { type: Type.STRING },
                suggestedClarifications: { type: Type.ARRAY, items: { type: Type.STRING } },
                scenarioType: { type: Type.STRING },
                title: { type: Type.STRING },
                horizonMonths: { type: Type.NUMBER },
                annualReturnRatePct: { type: Type.NUMBER },
                annualInflationRatePct: { type: Type.NUMBER },
                assumptionsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
                missingAssumptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                interpretationNote: { type: Type.STRING },
                events: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      kind: { type: Type.STRING },
                      startMonth: { type: Type.NUMBER },
                      durationMonths: { type: Type.NUMBER },
                      monthlyAmount: { type: Type.NUMBER },
                      percentage: { type: Type.NUMBER },
                      oneTimeAmount: { type: Type.NUMBER },
                      loanPrincipal: { type: Type.NUMBER },
                      loanApr: { type: Type.NUMBER },
                      loanTenureMonths: { type: Type.NUMBER },
                      category: { type: Type.STRING },
                      recurring: { type: Type.BOOLEAN },
                    },
                    required: ['label', 'kind', 'startMonth', 'durationMonths'],
                  },
                },
                incomeDeltaMonthly: { type: Type.NUMBER },
                expenseDeltaMonthly: { type: Type.NUMBER },
                additionalMonthlySavings: { type: Type.NUMBER },
                oneTimePurchaseAmount: { type: Type.NUMBER },
                targetCategory: { type: Type.STRING },
              },
              required: [
                'clarificationNeeded',
                'clarificationQuestion',
                'scenarioType',
                'title',
                'horizonMonths',
                'events',
                'assumptionsUsed',
                'interpretationNote',
              ],
            },
          },
        },
        FALLBACK_TEXT_MODEL
      );

      const parsed = JSON.parse(response.text ?? '{}') as Record<string, unknown>;
      const rawEvents = Array.isArray(parsed.events) ? parsed.events : [];
      const sanitizedEvents = rawEvents.slice(0, 12).map((rawEv, idx) => {
        const ev = (rawEv && typeof rawEv === 'object' ? rawEv : {}) as Record<string, unknown>;
        const kindStr = String(ev.kind ?? 'expense_delta');
        const kind = (VALID_EVENT_KINDS as readonly string[]).includes(kindStr)
          ? kindStr
          : 'expense_delta';
        const catStr = String(ev.category ?? 'Other');
        const category = VALID_CATEGORIES.includes(catStr) ? catStr : 'Other';
        return {
          id: `ai_ev_${idx + 1}`,
          label: String(ev.label || 'Scenario Change').slice(0, 100),
          kind,
          startMonth: Math.min(240, Math.max(1, Math.round(Number(ev.startMonth) || 1))),
          durationMonths: Math.min(999, Math.max(1, Math.round(Number(ev.durationMonths) || 999))),
          monthlyAmount: Number(ev.monthlyAmount) || 0,
          percentage: Number(ev.percentage) || 0,
          oneTimeAmount: Math.max(0, Number(ev.oneTimeAmount) || 0),
          loanPrincipal: Math.max(0, Number(ev.loanPrincipal) || 0),
          loanApr: Math.min(50, Math.max(0, Number(ev.loanApr) || 0)),
          loanTenureMonths: Math.min(360, Math.max(0, Math.round(Number(ev.loanTenureMonths) || 0))),
          category,
          recurring: ev.recurring !== undefined ? Boolean(ev.recurring) : kind !== 'one_time_outflow' && kind !== 'one_time_inflow',
        };
      });

      const rawScenarioType = String(parsed.scenarioType ?? 'custom');
      const scenarioType = (VALID_SCENARIO_TYPES as readonly string[]).includes(rawScenarioType)
        ? rawScenarioType
        : 'custom';

      res.json({
        clarificationNeeded: Boolean(parsed.clarificationNeeded),
        clarificationQuestion: String(parsed.clarificationQuestion || '').slice(0, 280),
        suggestedClarifications: Array.isArray(parsed.suggestedClarifications)
          ? parsed.suggestedClarifications.slice(0, 4).map((s) => String(s).slice(0, 160))
          : [],
        scenarioType,
        title: String(parsed.title || promptText.trim()).slice(0, 100),
        startDate: new Date().toISOString().slice(0, 10),
        horizonMonths: Math.min(360, Math.max(1, Math.round(Number(parsed.horizonMonths) || 24))),
        annualReturnRatePct: Math.min(30, Math.max(0, Number(parsed.annualReturnRatePct) || 0)),
        annualInflationRatePct: Math.min(20, Math.max(0, Number(parsed.annualInflationRatePct) || 0)),
        assumptionsUsed: Array.isArray(parsed.assumptionsUsed)
          ? parsed.assumptionsUsed.slice(0, 8).map((s) => String(s).slice(0, 200))
          : [],
        missingAssumptions: Array.isArray(parsed.missingAssumptions)
          ? parsed.missingAssumptions.slice(0, 6).map((s) => String(s).slice(0, 200))
          : [],
        events: sanitizedEvents,
        incomeDeltaMonthly: Number(parsed.incomeDeltaMonthly) || 0,
        expenseDeltaMonthly: Number(parsed.expenseDeltaMonthly) || 0,
        additionalMonthlySavings: Math.max(0, Number(parsed.additionalMonthlySavings) || 0),
        oneTimePurchaseAmount: Math.max(0, Number(parsed.oneTimePurchaseAmount) || 0),
        targetCategory: VALID_CATEGORIES.includes(String(parsed.targetCategory))
          ? String(parsed.targetCategory)
          : 'Other',
        interpretationNote: String(parsed.interpretationNote || 'Scenario modeled against your live profile.').slice(0, 320),
      });
    } catch (err) {
      const parsed = parseGeminiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // 2. Bank Statement / SMS / PDF / Image OCR Parser with Strict Validation & No Fabrication
  app.post('/api/ai/parse-statement', requireAuth, async (req, res) => {
    try {
      const { textContent, fileBase64, mimeType, sourceType, learnedRules, extractionOnly } = req.body as {
        textContent?: unknown;
        fileBase64?: unknown;
        mimeType?: unknown;
        sourceType?: unknown;
        extractionOnly?: unknown;
        learnedRules?: Array<{ merchantPattern: string; category: string }>;
      };

      const source = typeof sourceType === 'string' && ['csv', 'pdf', 'sms', 'image'].includes(sourceType)
        ? sourceType
        : 'csv';

      const normalizedMime =
        typeof mimeType === 'string'
          ? mimeType.trim().toLowerCase() === 'image/jpg'
            ? 'image/jpeg'
            : mimeType.trim().toLowerCase()
          : '';

      const isImageInput = source === 'image' || normalizedMime === 'image/png' || normalizedMime === 'image/jpeg';
      const isOcrExtractionOnly = isImageInput || Boolean(extractionOnly);

      const rulesNote =
        !isOcrExtractionOnly && Array.isArray(learnedRules) && learnedRules.length > 0
          ? `Apply these learned user rules first:\n${learnedRules
              .slice(0, 40)
              .map((r) => `- "${r.merchantPattern}" => ${r.category}`)
              .join('\n')}`
          : '';

      const promptText = isImageInput
        ? `Perform fast, accurate OCR table extraction ONLY on this bank statement image (PNG/JPEG). Do NOT spend effort categorizing or guessing missing values—client normalization handles categories and rules afterwards.

STRICT VERIFICATION & ANTI-FABRICATION RULES:
1. If NOT a bank statement/passbook/transaction ledger, or if too blurry/dark/cropped/corrupted to read rows reliably, set isFinancialDocument=false, isImageOnlyOrUnreadable=true (if blurry/unreadable), rejectionReason (short clear explanation), transactions=[].
2. NEVER invent missing dates, amounts, payees, or reference numbers. Leave missing string "" and unreadable number -1 (or 0). If a visible row has smudged/cropped/ambiguous fields, list them in uncertainFields (["date","merchant","debit","credit","amount","type","reference","availableBalance"]), lower confidence (<80), and add a short uncertainNote.
3. Extract metadata ONLY if visibly printed (use -1 for missing numeric fields, "" for missing text): openingBalance, closingBalance, availableBalance, totalCredits, totalDebits, statementPeriod, imageQuality ("clear"|"fair"|"poor_blurry"), imageQualityNote.
4. For each visible transaction row:
   - merchant: exact description/narration text (max 120 chars; "" if illegible)
   - date: YYYY-MM-DD ("" if illegible — never invent)
   - debit: positive debit/withdrawal or 0
   - credit: positive credit/deposit or 0
   - amount: positive txn amount (matching debit or credit; 0 if illegible)
   - type: "income" for credits/deposits, "expense" for debits/withdrawals
   - reference: UTR/Ref/Cheque/UPI ID if printed, else ""
   - availableBalance: row running balance if printed, else -1
   - confidence: integer 20-99
   - uncertainFields: array of uncertain field names
   - uncertainNote: brief explanation if uncertain, else ""`
        : `Inspect this uploaded ${source.toUpperCase()} document or text and determine if it is a genuine financial bank statement, ledger export, or bank transaction SMS report.

CRITICAL VERIFICATION RULES (DO NOT FABRICATE TRANSACTIONS):
1. If the document is a resume, essay, product manual, article, random text, arbitrary numbers/dates without financial ledger context, blank/empty file, or an unreadable/blank scan, you MUST set:
   - isFinancialDocument: false
   - isImageOnlyOrUnreadable: true (only if it appears to be a scanned image with illegible/missing text, else false)
   - rejectionReason: a clear specific reason such as "Uploaded document appears to be unrelated to financial statements", "No transaction table found", "No valid debit or credit records detected", or "Document contains scanned/unreadable pages without selectable transaction data"
   - transactions: []
2. ONLY when actual debit/credit bank transactions or ledger rows exist, set isFinancialDocument: true and extract them:
   - merchant: clean merchant or payee name (max 80 chars)
   - date: YYYY-MM-DD format (if year missing, assume ${new Date().getFullYear()})
   - debit: positive debit amount or 0
   - credit: positive credit amount or 0
   - amount: positive number (no currency symbols)
   - type: "income" or "expense"
   - category: strictly one of ${VALID_CATEGORIES.join(', ')}
   - confidence: integer 60-99
   - isRecurring: boolean
   - reference: optional transaction ref / UTR / UPI ID if present, else ""
   - availableBalance: running balance if present else -1
   - uncertainFields: []
   - uncertainNote: ""
   - notes: short 1-line memo (max 100 chars)

${rulesNote}`;

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (typeof fileBase64 === 'string' && fileBase64.length > 0 && normalizedMime) {
        const allowedMime = ['application/pdf', 'image/png', 'image/jpeg', 'text/csv', 'text/plain'];
        if (!allowedMime.includes(normalizedMime)) {
          res.status(400).json({ error: 'Unsupported file type. Upload CSV, PDF, TXT, PNG, JPG, or JPEG.' });
          return;
        }

        const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
        if (cleanBase64.length > 14 * 1024 * 1024) {
          res.status(400).json({ error: 'Uploaded file exceeds maximum allowed payload size (10 MB raw).' });
          return;
        }

        if (normalizedMime === 'image/png' || normalizedMime === 'image/jpeg') {
          let decoded: Buffer;
          try {
            decoded = Buffer.from(cleanBase64, 'base64');
          } catch {
            res.status(400).json({ error: 'Corrupted base64 image payload.' });
            return;
          }

          if (decoded.length < 64) {
            res.status(400).json({ error: 'Uploaded image is empty or corrupted (too few bytes).' });
            return;
          }
          if (decoded.length > 10 * 1024 * 1024) {
            res.status(400).json({ error: 'Uploaded image exceeds the 10 MB limit.' });
            return;
          }

          const isPngBytes =
            decoded[0] === 0x89 &&
            decoded[1] === 0x50 &&
            decoded[2] === 0x4e &&
            decoded[3] === 0x47 &&
            decoded[4] === 0x0d &&
            decoded[5] === 0x0a &&
            decoded[6] === 0x1a &&
            decoded[7] === 0x0a;
          const isJpegBytes = decoded[0] === 0xff && decoded[1] === 0xd8 && decoded[2] === 0xff;

          if (normalizedMime === 'image/png' && !isPngBytes) {
            res.status(400).json({ error: 'Invalid or spoofed PNG file: binary signature does not match PNG.' });
            return;
          }
          if (normalizedMime === 'image/jpeg' && !isJpegBytes) {
            res.status(400).json({ error: 'Invalid or spoofed JPEG file: binary signature does not match JPG/JPEG.' });
            return;
          }
        }

        parts.push({
          inlineData: {
            mimeType: normalizedMime,
            data: cleanBase64,
          },
        });
      }

      if (parts.length === 0 && (typeof textContent !== 'string' || textContent.trim().length === 0)) {
        res.status(400).json({ error: 'Uploaded file or text is empty. No transactions detected in this document.' });
        return;
      }

      if (typeof textContent === 'string' && textContent.trim().length > 0) {
        parts.push({ text: `${promptText}\n\nData:\n${textContent.slice(0, 45000)}` });
      } else {
        parts.push({ text: promptText });
      }

      const transactionItemProperties = isImageInput
        ? {
            merchant: { type: Type.STRING },
            date: { type: Type.STRING },
            debit: { type: Type.NUMBER },
            credit: { type: Type.NUMBER },
            amount: { type: Type.NUMBER },
            type: { type: Type.STRING },
            confidence: { type: Type.INTEGER },
            reference: { type: Type.STRING },
            availableBalance: { type: Type.NUMBER },
            uncertainFields: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            uncertainNote: { type: Type.STRING },
          }
        : {
            merchant: { type: Type.STRING },
            date: { type: Type.STRING },
            debit: { type: Type.NUMBER },
            credit: { type: Type.NUMBER },
            amount: { type: Type.NUMBER },
            type: { type: Type.STRING },
            category: { type: Type.STRING },
            confidence: { type: Type.INTEGER },
            isRecurring: { type: Type.BOOLEAN },
            reference: { type: Type.STRING },
            availableBalance: { type: Type.NUMBER },
            uncertainFields: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            uncertainNote: { type: Type.STRING },
            notes: { type: Type.STRING },
          };

      const transactionRequiredFields = isImageInput
        ? ['merchant', 'date', 'amount', 'type', 'confidence', 'reference']
        : ['merchant', 'date', 'amount', 'type', 'category', 'confidence', 'isRecurring', 'reference', 'notes'];

      const ai = getGenAI();
      const response = await generateContentWithResilience(
        ai,
        {
          model: PRIMARY_TEXT_MODEL,
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                isFinancialDocument: { type: Type.BOOLEAN },
                isImageOnlyOrUnreadable: { type: Type.BOOLEAN },
                rejectionReason: { type: Type.STRING },
                metadata: {
                  type: Type.OBJECT,
                  properties: {
                    openingBalance: { type: Type.NUMBER },
                    closingBalance: { type: Type.NUMBER },
                    availableBalance: { type: Type.NUMBER },
                    totalCredits: { type: Type.NUMBER },
                    totalDebits: { type: Type.NUMBER },
                    statementPeriod: { type: Type.STRING },
                    imageQuality: { type: Type.STRING },
                    imageQualityNote: { type: Type.STRING },
                  },
                },
                transactions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: transactionItemProperties,
                    required: transactionRequiredFields,
                  },
                },
              },
              required: ['isFinancialDocument', 'isImageOnlyOrUnreadable', 'rejectionReason', 'transactions'],
            },
          },
        },
        FALLBACK_TEXT_MODEL,
        isImageInput
          ? {
              timeoutMs: 42000,
              totalBudgetMs: 100000,
              maxAttemptsPerModel: 2,
              useLowThinkingForPrimary: true,
            }
          : {
              timeoutMs: 28000,
              totalBudgetMs: 75000,
              maxAttemptsPerModel: 2,
              useLowThinkingForPrimary: true,
            }
      );

      const parsed = JSON.parse(response.text ?? '{"isFinancialDocument":false,"transactions":[]}') as {
        isFinancialDocument?: boolean;
        isImageOnlyOrUnreadable?: boolean;
        rejectionReason?: string;
        metadata?: {
          openingBalance?: number;
          closingBalance?: number;
          availableBalance?: number;
          totalCredits?: number;
          totalDebits?: number;
          statementPeriod?: string;
          imageQuality?: string;
          imageQualityNote?: string;
        };
        transactions?: Array<{
          merchant?: string;
          date?: string;
          debit?: number;
          credit?: number;
          amount?: number;
          type?: string;
          category?: string;
          confidence?: number;
          isRecurring?: boolean;
          reference?: string;
          availableBalance?: number;
          uncertainFields?: string[];
          uncertainNote?: string;
          notes?: string;
        }>;
      };

      const sanitized = (parsed.transactions ?? [])
        .filter((t) => {
          if (!t) return false;
          if (isImageInput) {
            // Keep rows that have at least some extracted content or explicit uncertain flag so user can review/edit
            return Boolean(String(t.merchant ?? '').trim()) || Number(t.amount) > 0;
          }
          return Boolean(t.merchant && Number(t.amount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(t.date)));
        })
        .map((t) => {
          const debitVal = typeof t.debit === 'number' && Number.isFinite(t.debit) && t.debit > 0 ? Number(t.debit.toFixed(2)) : 0;
          const creditVal = typeof t.credit === 'number' && Number.isFinite(t.credit) && t.credit > 0 ? Number(t.credit.toFixed(2)) : 0;
          const baseAmt = typeof t.amount === 'number' && Number.isFinite(t.amount) && t.amount > 0 ? Number(t.amount.toFixed(2)) : 0;
          const resolvedAmount = baseAmt > 0 ? baseAmt : creditVal > 0 ? creditVal : debitVal;
          const resolvedType =
            t.type === 'income' || (creditVal > 0 && debitVal === 0) ? 'income' : 'expense';
          const availBal =
            typeof t.availableBalance === 'number' && Number.isFinite(t.availableBalance) && t.availableBalance >= 0
              ? Number(t.availableBalance.toFixed(2))
              : undefined;
          const dateStr = typeof t.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date.trim()) ? t.date.trim() : '';
          const uncertainFields = Array.isArray(t.uncertainFields)
            ? t.uncertainFields.map((f) => String(f).trim()).filter(Boolean).slice(0, 8)
            : [];

          return {
            merchant: String(t.merchant ?? '').trim().slice(0, 120),
            date: dateStr,
            debit: debitVal > 0 ? debitVal : resolvedType === 'expense' ? resolvedAmount : 0,
            credit: creditVal > 0 ? creditVal : resolvedType === 'income' ? resolvedAmount : 0,
            amount: resolvedAmount,
            type: resolvedType,
            category: VALID_CATEGORIES.includes(String(t.category)) ? String(t.category) : 'Other',
            confidence: Math.min(100, Math.max(20, Math.round(Number(t.confidence) || 80))),
            isRecurring: Boolean(t.isRecurring),
            reference: String(t.reference ?? '').trim().slice(0, 80),
            ...(availBal !== undefined ? { availableBalance: availBal } : {}),
            ...(uncertainFields.length > 0 ? { uncertainFields } : {}),
            ...(typeof t.uncertainNote === 'string' && t.uncertainNote.trim()
              ? { uncertainNote: t.uncertainNote.trim().slice(0, 200) }
              : {}),
            notes: String(t.notes ?? '').slice(0, 300),
          };
        });

      const optMetaNum = (n: unknown) =>
        typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : undefined;

      const sanitizedMetadata = parsed.metadata
        ? {
            ...(optMetaNum(parsed.metadata.openingBalance) !== undefined
              ? { openingBalance: optMetaNum(parsed.metadata.openingBalance) }
              : {}),
            ...(optMetaNum(parsed.metadata.closingBalance) !== undefined
              ? { closingBalance: optMetaNum(parsed.metadata.closingBalance) }
              : {}),
            ...(optMetaNum(parsed.metadata.availableBalance) !== undefined
              ? { availableBalance: optMetaNum(parsed.metadata.availableBalance) }
              : {}),
            ...(optMetaNum(parsed.metadata.totalCredits) !== undefined
              ? { totalCredits: optMetaNum(parsed.metadata.totalCredits) }
              : {}),
            ...(optMetaNum(parsed.metadata.totalDebits) !== undefined
              ? { totalDebits: optMetaNum(parsed.metadata.totalDebits) }
              : {}),
            ...(typeof parsed.metadata.statementPeriod === 'string' && parsed.metadata.statementPeriod.trim()
              ? { statementPeriod: parsed.metadata.statementPeriod.trim().slice(0, 80) }
              : {}),
            ...(parsed.metadata.imageQuality === 'clear' ||
            parsed.metadata.imageQuality === 'fair' ||
            parsed.metadata.imageQuality === 'poor_blurry'
              ? { imageQuality: parsed.metadata.imageQuality }
              : {}),
            ...(typeof parsed.metadata.imageQualityNote === 'string' && parsed.metadata.imageQualityNote.trim()
              ? { imageQualityNote: parsed.metadata.imageQualityNote.trim().slice(0, 200) }
              : {}),
          }
        : undefined;

      const isFinancial = Boolean(parsed.isFinancialDocument) && sanitized.length > 0;
      const rejectionReason = !isFinancial
        ? String(
            parsed.rejectionReason ||
              (parsed.isImageOnlyOrUnreadable
                ? 'Uploaded statement image is unreadable, blurry, or lacks legible transaction rows.'
                : 'No transaction table or valid debit/credit records detected.')
          ).slice(0, 260)
        : '';

      res.json({
        isFinancialDocument: isFinancial,
        isImageOnlyOrUnreadable: Boolean(parsed.isImageOnlyOrUnreadable),
        rejectionReason,
        transactions: isFinancial ? sanitized : [],
        ...(sanitizedMetadata ? { metadata: sanitizedMetadata } : {}),
      });
    } catch (err) {
      const parsed = parseGeminiError(err);
      console.error('Parse statement error:', parsed.status, parsed.origin ?? 'gemini_error');
      res.status(parsed.status).json({
        error: parsed.message,
        origin: parsed.origin ?? 'gemini_error',
      });
    }
  });

  // 3. Smart Insight & Drift Nudges Generator
  app.post('/api/ai/insight', requireAuth, async (req, res) => {
    try {
      const { financialContext } = req.body as { financialContext?: Record<string, unknown> };
      const ai = getGenAI();
      const contextJson = JSON.stringify(financialContext ?? {}, null, 2).slice(0, 12000);

      const response = await generateContentWithResilience(
        ai,
        {
          model: PRIMARY_TEXT_MODEL,
          contents: `Analyze this user's real financial state and produce 1 concise Smart Insight and up to 3 actionable Spending Drift Nudges grounded strictly in the numbers provided.\n\nData:\n${contextJson}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                smartInsight: { type: Type.STRING },
                nudges: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      category: { type: Type.STRING },
                      message: { type: Type.STRING },
                      severity: { type: Type.STRING },
                      deviationPercent: { type: Type.NUMBER },
                    },
                    required: ['title', 'category', 'message', 'severity', 'deviationPercent'],
                  },
                },
              },
              required: ['smartInsight', 'nudges'],
            },
          },
        },
        FALLBACK_TEXT_MODEL
      );

      const parsed = JSON.parse(response.text ?? '{}') as {
        smartInsight?: string;
        nudges?: Array<{
          title: string;
          category: string;
          message: string;
          severity: string;
          deviationPercent: number;
        }>;
      };
      res.json({
        smartInsight: parsed.smartInsight ?? '',
        nudges: Array.isArray(parsed.nudges) ? parsed.nudges.slice(0, 4) : [],
      });
    } catch (err) {
      const parsed = parseGeminiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // 4. Anomaly Explanation Helper (strictly explains deterministic anomalies, never invents fraud)
  app.post('/api/ai/explain-anomalies', requireAuth, async (req, res) => {
    try {
      const { anomalies, currency } = req.body as {
        anomalies?: Array<{
          id: string;
          title: string;
          merchant: string;
          category: string;
          amount: number;
          date: string;
          anomalyType: string;
          reason: string;
        }>;
        currency?: string;
      };

      if (!Array.isArray(anomalies) || anomalies.length === 0) {
        res.json({ explanations: [] });
        return;
      }

      const ai = getGenAI();
      const inputJson = JSON.stringify(anomalies.slice(0, 10));
      const response = await generateContentWithResilience(
        ai,
        {
          model: PRIMARY_TEXT_MODEL,
          contents: `Provide a calm, objective 1-2 sentence explanation for each deterministically detected spending anomaly below (Currency: ${String(currency ?? 'INR')}).
CRITICAL: Do NOT invent extra numbers, do NOT claim confirmed fraud — frame neutrally as why the transaction stands out from baseline and what to verify (e.g. duplicate billing or one-off planned spend).

Detected Anomalies:
${inputJson}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                explanations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      explanation: { type: Type.STRING },
                    },
                    required: ['id', 'explanation'],
                  },
                },
              },
              required: ['explanations'],
            },
          },
        },
        FALLBACK_TEXT_MODEL
      );

      const parsed = JSON.parse(response.text ?? '{"explanations":[]}') as {
        explanations?: Array<{ id: string; explanation: string }>;
      };
      res.json({
        explanations: Array.isArray(parsed.explanations) ? parsed.explanations : [],
      });
    } catch (err) {
      const parsed = parseGeminiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // 5. Financial Scam & Phishing Safety Assistant (strictly static text/URL inspection — never fetches links)
  app.post('/api/ai/analyze-scam', requireAuth, async (req, res) => {
    try {
      const { inputText } = req.body as { inputText?: unknown };
      if (typeof inputText !== 'string' || !inputText.trim() || inputText.length > 4000) {
        res.status(400).json({ error: 'Please paste a message, payment prompt, or URL between 1 and 4000 characters.' });
        return;
      }

      const ai = getGenAI();
      const response = await generateContentWithResilience(
        ai,
        {
          model: PRIMARY_TEXT_MODEL,
          contents: `Perform a strictly STATIC security & fraud inspection of the user-provided text, SMS, UPI prompt, email, or URL below.
CRITICAL SAFETY RULES:
- Do NOT fetch, crawl, or access any URLs. Base analysis solely on lexical patterns, URI structures, social-engineering tactics, urgency hooks, credential/OTP harvesting requests, remote-access app lures (e.g., AnyDesk, TeamViewer), lookalike domains, and UPI collect-request deception.
- Frame findings conservatively: "Low" risk does NOT guarantee legitimacy; always note verification steps with official bank channels.

User Input to Inspect:
"""
${inputText.trim()}
"""`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                riskLevel: { type: Type.STRING },
                confidence: { type: Type.INTEGER },
                indicators: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      severity: { type: Type.STRING },
                      detail: { type: Type.STRING },
                    },
                    required: ['label', 'severity', 'detail'],
                  },
                },
                explanation: { type: Type.STRING },
                recommendedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
                limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['riskLevel', 'confidence', 'indicators', 'explanation', 'recommendedActions', 'limitations'],
            },
          },
        },
        FALLBACK_TEXT_MODEL
      );

      const parsed = JSON.parse(response.text ?? '{}') as {
        riskLevel?: string;
        confidence?: number;
        indicators?: Array<{ label?: string; severity?: string; detail?: string }>;
        explanation?: string;
        recommendedActions?: string[];
        limitations?: string[];
      };

      const validLevels = ['Low', 'Medium', 'High', 'Critical'] as const;
      const riskLevel = (validLevels as readonly string[]).includes(String(parsed.riskLevel))
        ? String(parsed.riskLevel)
        : 'Medium';

      const validSeverities = ['low', 'medium', 'high'] as const;
      const indicators = Array.isArray(parsed.indicators)
        ? parsed.indicators.slice(0, 8).map((ind) => ({
            label: String(ind.label || 'Pattern indicator').slice(0, 80),
            severity: (validSeverities as readonly string[]).includes(String(ind.severity))
              ? String(ind.severity)
              : 'medium',
            detail: String(ind.detail || '').slice(0, 220),
          }))
        : [];

      res.json({
        riskLevel,
        confidence: Math.min(99, Math.max(40, Math.round(Number(parsed.confidence) || 75))),
        indicators,
        explanation: String(parsed.explanation || 'Static text and pattern analysis completed.').slice(0, 500),
        recommendedActions: Array.isArray(parsed.recommendedActions)
          ? parsed.recommendedActions.slice(0, 6).map((s) => String(s).slice(0, 180))
          : ['Verify independently using your bank or service provider’s official app or helpline.'],
        limitations: Array.isArray(parsed.limitations)
          ? parsed.limitations.slice(0, 5).map((s) => String(s).slice(0, 200))
          : ['Static text inspection does not visit external URLs or verify live domain WHOIS/TLS certificates.'],
      });
    } catch (err) {
      const parsed = parseGeminiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // 6. Smart Budget Planner AI Intelligence (strictly grounded in user's verified budget & transaction figures)
  app.post('/api/ai/budget-intelligence', requireAuth, async (req, res) => {
    try {
      const { budgetContext } = req.body as {
        budgetContext?: Record<string, unknown>;
      };

      if (!budgetContext || typeof budgetContext !== 'object') {
        res.status(400).json({ error: 'Budget context payload is required.' });
        return;
      }

      const ai = getGenAI();
      const contextJson = JSON.stringify(budgetContext).slice(0, 12000);

      const response = await generateContentWithResilience(
        ai,
        {
          model: PRIMARY_TEXT_MODEL,
          contents: `Analyze this user's real persisted monthly budget performance and recorded spending data. Produce practical, grounded budgeting suggestions.

CRITICAL GROUNDING RULES:
- Use ONLY the numbers present in Budget Context below. NEVER invent transactions, merchant names, or balances.
- If recordedTransactionsCount is 0 or totalSpent is 0, explicitly acknowledge that actual spending is 0 and provide planning guidance only, without fabricating past spending.
- Keep recommendations concrete, concise, and tailored to the user's currency (${String(budgetContext.currency ?? 'INR')}).
- Clearly frame outputs as advisory recommendations.

Budget Context:
${contextJson}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                recommendations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      category: { type: Type.STRING },
                      action: { type: Type.STRING },
                      estimatedMonthlySavings: { type: Type.NUMBER },
                    },
                    required: ['title', 'category', 'action', 'estimatedMonthlySavings'],
                  },
                },
                suggestedAllocations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      category: { type: Type.STRING },
                      suggestedLimit: { type: Type.NUMBER },
                      rationale: { type: Type.STRING },
                    },
                    required: ['category', 'suggestedLimit', 'rationale'],
                  },
                },
                comparisonNotes: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['summary', 'recommendations', 'suggestedAllocations', 'comparisonNotes'],
            },
          },
        },
        FALLBACK_TEXT_MODEL
      );

      const parsed = JSON.parse(response.text ?? '{}') as {
        summary?: string;
        recommendations?: Array<{
          title?: string;
          category?: string;
          action?: string;
          estimatedMonthlySavings?: number;
        }>;
        suggestedAllocations?: Array<{
          category?: string;
          suggestedLimit?: number;
          rationale?: string;
        }>;
        comparisonNotes?: string[];
      };

      res.json({
        source: 'gemini',
        summary: String(parsed.summary || 'AI budget analysis completed based on your recorded ledger.').slice(0, 400),
        recommendations: Array.isArray(parsed.recommendations)
          ? parsed.recommendations.slice(0, 5).map((r) => ({
              title: String(r.title || 'Budget adjustment').slice(0, 100),
              category: String(r.category || 'Overall').slice(0, 50),
              action: String(r.action || '').slice(0, 280),
              estimatedMonthlySavings: Math.max(0, Math.round(Number(r.estimatedMonthlySavings) || 0)),
            }))
          : [],
        suggestedAllocations: Array.isArray(parsed.suggestedAllocations)
          ? parsed.suggestedAllocations.slice(0, 6).map((a) => ({
              category: VALID_CATEGORIES.includes(String(a.category)) ? String(a.category) : 'Other',
              suggestedLimit: Math.max(0, Math.round(Number(a.suggestedLimit) || 0)),
              rationale: String(a.rationale || '').slice(0, 200),
            }))
          : [],
        comparisonNotes: Array.isArray(parsed.comparisonNotes)
          ? parsed.comparisonNotes.slice(0, 5).map((n) => String(n).slice(0, 220))
          : [],
        disclaimer: 'AI-generated recommendations based on your persisted budget and transaction figures. Advisory only.',
      });
    } catch (err) {
      const parsed = parseGeminiError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  // Ensure unmatched /api/* routes return JSON 404 rather than HTML SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found (HTTP 404).' });
  });

  const server = http.createServer(app);
  server.requestTimeout = 125000;
  server.headersTimeout = 65000;

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ClearBalance server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ClearBalance server:', err);
  process.exit(1);
});
