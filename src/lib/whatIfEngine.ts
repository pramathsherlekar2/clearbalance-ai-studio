import {
  DebtAccount,
  FinancialGoal,
  RecurringPayment,
  TransactionCategory,
  UserProfile,
} from '../types/finance';
import {
  ComputedFinancialModel,
  computeFinancialHealthScore,
  formatCurrency,
  formatDisplayDate,
} from './formatters';

export type WhatIfScenarioType =
  | 'expense_adjustment'
  | 'income_change'
  | 'job_loss'
  | 'job_transition'
  | 'major_purchase'
  | 'loan_or_debt'
  | 'debt_repayment'
  | 'savings_or_investment'
  | 'relocation_or_housing'
  | 'education_or_family'
  | 'medical_emergency'
  | 'retirement_planning'
  | 'subscription_optimization'
  | 'compound_multi_event'
  | 'custom';

export type ScenarioEventKind =
  | 'income_delta'
  | 'income_multiplier'
  | 'expense_delta'
  | 'one_time_outflow'
  | 'one_time_inflow'
  | 'loan_addition'
  | 'debt_extra_payment'
  | 'savings_contribution'
  | 'investment_contribution';

export interface ScenarioEventItem {
  id: string;
  label: string;
  kind: ScenarioEventKind;
  startMonth: number; // 1-indexed month from simulation start
  durationMonths: number; // >= 1; 999 = ongoing through entire horizon
  monthlyAmount: number;
  percentage: number; // e.g., -100 = 100% job loss, -15 = 15% cut, +20 = 20% raise
  oneTimeAmount: number;
  loanPrincipal: number;
  loanApr: number;
  loanTenureMonths: number;
  category: TransactionCategory | 'General';
  recurring: boolean;
}

export interface WhatIfStructuredScenario {
  title: string;
  scenarioType: WhatIfScenarioType;
  startDate: string; // YYYY-MM-DD
  horizonMonths: number; // User-selected analysis horizon (e.g., 12, 24, 60)
  annualReturnRatePct: number; // Hypothetical investment return rate (%)
  annualInflationRatePct: number; // Hypothetical expense inflation rate (%)
  events: ScenarioEventItem[];
  assumptionsUsed: string[];
  missingAssumptions: string[];
  interpretationNote: string;
  // Backward-compatible summary scalars
  incomeDeltaMonthly: number;
  expenseDeltaMonthly: number;
  additionalMonthlySavings: number;
  oneTimePurchaseAmount: number;
  targetCategory?: TransactionCategory | 'General';
  clarificationNeeded?: boolean;
  clarificationQuestion?: string;
  suggestedClarifications?: string[];
}

export interface ScenarioCheckpoint {
  monthIndex: number;
  label: string;
  isoMonth: string;
  baselineIncome: number;
  baselineExpenses: number;
  baselineNetCashFlow: number;
  baselineBalance: number;
  scenarioIncome: number;
  scenarioExpenses: number;
  scenarioNetCashFlow: number;
  scenarioBalance: number;
  emergencyFundRemaining: number;
  debtRemaining: number;
  investmentValue: number;
  cumulativeNetDifference: number;
}

export interface GoalImpactItem {
  id: string;
  title: string;
  savedAmount: number;
  targetAmount: number;
  monthlyContributionBase: number;
  status: 'achievable' | 'accelerated' | 'delayed' | 'at_risk' | 'completed';
  originalTargetDate: string;
  originalMonthsLeft: number;
  projectedCompletionDate: string;
  projectedMonthsLeft: number;
  delayMonths: number; // positive = delayed, negative = accelerated
  additionalMonthlyNeeded: number;
}

export interface WhatIfProjectionResult {
  scenario: WhatIfStructuredScenario;
  horizonMonths: number;
  // Baseline references
  baseIncome: number;
  baseExpenses: number;
  baseMonthlySavings: number;
  // End/active-phase monthly rates
  projectedIncome: number;
  projectedExpenses: number;
  projectedMonthlySavings: number;
  peakMonthlyExpense: number;
  lowestMonthlyIncome: number;
  // Impacts
  monthlySavingsImpact: number;
  annualCashImpact: number;
  horizonNetImpact: number;
  totalAdditionalCostOrSavings: number;
  projectedBalance6Mo: number;
  projectedBalance12Mo: number;
  projectedBalance24Mo: number;
  projectedBalanceHorizon: number;
  baselineBalanceHorizon: number;
  projectedInvestmentValue: number;
  // Resilience & Debt
  emergencyFundBefore: number;
  emergencyFundMin: number;
  emergencyFundAfter: number;
  runwayBeforeMonths: number;
  runwayAfterMonths: number;
  cashShortfallMonths: number;
  peakCashShortfall: number;
  existingDebtTotal: number;
  existingDebtPaidDownBaseline: number;
  existingDebtPaidDownScenario: number;
  existingDebtRemainingAfter: number;
  existingDebtInterestSaved: number;
  newLoanPrincipal: number;
  newLoanMonthlyEmi: number;
  newLoanTotalInterest: number;
  totalDebtAfterHorizon: number;
  riskLevel: 'low' | 'moderate' | 'high';
  riskIndicators: string[];
  // Health Score
  healthScoreBefore: number;
  healthScoreAfter: number;
  healthScoreDelta: number;
  // Goals
  goalImpacts: GoalImpactItem[];
  primaryGoalTitle: string;
  originalGoalDateText: string;
  revisedGoalDateText: string;
  goalMonthsSaved: number;
  // Series & Checkpoints
  checkpoints: ScenarioCheckpoint[];
  monthlySeries: ScenarioCheckpoint[];
  // Explanations & Coaching
  consequences: string[];
  recommendations: string[];
  calculationExplanation: string;
  dataLimitations: string[];
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  a: 1,
  an: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  eighteen: 18,
  twenty: 20,
  twentyfour: 24,
  all: 99,
};

function makeEventId(prefix: string, idx: number): string {
  return `ev_${prefix}_${idx}`;
}

export function computeLoanEmi(principal: number, annualAprPct: number, tenureMonths: number): number {
  const p = Math.max(0, Number(principal) || 0);
  const n = Math.max(1, Math.round(Number(tenureMonths) || 12));
  if (p <= 0) return 0;
  const r = Math.max(0, Number(annualAprPct) || 0) / 100 / 12;
  if (r === 0) return Math.round(p / n);
  const factor = Math.pow(1 + r, n);
  return Math.round((p * r * factor) / (factor - 1));
}

export function buildAmortizationTotals(
  principal: number,
  annualAprPct: number,
  tenureMonths: number
): { monthlyEmi: number; totalPayment: number; totalInterest: number } {
  const p = Math.max(0, Number(principal) || 0);
  const n = Math.max(1, Math.round(Number(tenureMonths) || 12));
  const emi = computeLoanEmi(p, annualAprPct, n);
  const totalPayment = emi * n;
  const totalInterest = Math.max(0, totalPayment - p);
  return { monthlyEmi: emi, totalPayment, totalInterest };
}

function parseScaledNumber(rawNum: string, suffix?: string): number {
  let val = Number(rawNum.replace(/,/g, ''));
  if (!Number.isFinite(val)) return 0;
  const s = (suffix ?? '').toLowerCase();
  if (s === 'k') val *= 1_000;
  else if (s === 'l' || s === 'lac' || s === 'lacs' || s === 'lakh' || s === 'lakhs') val *= 100_000;
  else if (s === 'cr' || s === 'crore' || s === 'crores') val *= 10_000_000;
  else if (s === 'm' || s === 'mn' || s === 'million') val *= 1_000_000;
  return Math.round(val);
}

/**
 * Extracts monetary amount tokens while ignoring percentages, durations (4 months, 5 years),
 * and item counts ("2 subscriptions").
 */
export function parseAmountToken(text: string): number | null {
  const regex =
    /(₹|rs\.?|inr|\$|€|£)?\s*([\d,]+(?:\.\d+)?)(?:\s*(k|l|lakh|lakhs|lac|lacs|cr|crore|crores|m|mn|million)(?![a-z]))?/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const hasCurrency = Boolean(match[1]);
    const hasScale = Boolean(match[3]);
    const after = text.slice(match.index + match[0].length).trimStart();
    if (!hasCurrency && !hasScale) {
      if (
        /^%|^(?:percent|pct|months?|mos?|years?|yrs?|days?|weeks?|subscriptions?|debts?|loans?|items?)\b/i.test(
          after
        )
      ) {
        continue;
      }
      // Also avoid capturing "month 5"
      const before = text.slice(0, match.index).trimEnd();
      if (/\b(?:month|year|step|phase)\s*$/i.test(before)) {
        continue;
      }
    }
    const val = parseScaledNumber(match[2], match[3]);
    if (val > 0) return val;
  }
  return null;
}

function parseDurationMonths(text: string): number | null {
  const m = text.match(
    /\b(?:for|over|next|within)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen|\d+)\s*(months?|mos?|years?|yrs?)\b/i
  );
  if (!m) return null;
  const tok = m[1].toLowerCase();
  const rawCount = WORD_NUMBERS[tok] ?? Number(tok);
  if (!Number.isFinite(rawCount) || rawCount <= 0) return null;
  const isYears = /^y/i.test(m[2]);
  return Math.min(360, Math.round(rawCount * (isYears ? 12 : 1)));
}

function parseStartDelayMonths(text: string): number | null {
  const m = text.match(
    /\b(?:after|in|wait|starting(?:\s+(?:in|at))?|from\s+month)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)?\s*(months?|mos?|years?|yrs?)?\b/i
  );
  if (!m || !m[1]) return null;
  const tok = m[1].toLowerCase();
  const rawCount = WORD_NUMBERS[tok] ?? Number(tok);
  if (!Number.isFinite(rawCount) || rawCount <= 0) return null;
  const unit = m[2] ?? '';
  if (!unit && !/month/i.test(m[0])) return null;
  const isYears = /^y/i.test(unit);
  return Math.min(240, Math.round(rawCount * (isYears ? 12 : 1)) + (/month/i.test(m[0]) && !unit ? 0 : 1));
}

function detectCategoryFromPrompt(lower: string): {
  category: TransactionCategory | 'General';
  fallbackBaseline: number;
} {
  if (/dining|food|swiggy|zomato|restaurant|grocer|eat|coffee/i.test(lower)) {
    return { category: 'Food & Dining', fallbackBaseline: 10000 };
  }
  if (/rent|housing|bill|utility|electricity|relocat|mortgage|lease/i.test(lower)) {
    return { category: 'Rent & Bills', fallbackBaseline: 15000 };
  }
  if (/shopping|amazon|clothes|retail|gadget|apparel|laptop|phone|furniture/i.test(lower)) {
    return { category: 'Shopping', fallbackBaseline: 6000 };
  }
  if (/travel|uber|flight|commute|fuel|holiday|cab|car|bike|vehicle|trip|vacation/i.test(lower)) {
    return { category: 'Travel', fallbackBaseline: 5000 };
  }
  if (/subscription|netflix|spotify|streaming|adobe|youtube|prime|membership/i.test(lower)) {
    return { category: 'Subscriptions', fallbackBaseline: 2500 };
  }
  if (/invest|sip|mutual\s*fund|etf|retire|equity|pf|nps/i.test(lower)) {
    return { category: 'Investments', fallbackBaseline: 8000 };
  }
  return { category: 'General', fallbackBaseline: 10000 };
}

function monthlyEquivalent(r: RecurringPayment): number {
  if (r.frequency === 'Yearly') return r.amount / 12;
  if (r.frequency === 'Quarterly') return r.amount / 3;
  return r.amount;
}

function splitCompoundClauses(prompt: string): string[] {
  // Preserve "savings and a loan" or "Netflix and Spotify" inside single clause
  const normalized = prompt
    .replace(/\band\s+then\b/gi, ' ||THEN|| ')
    .replace(/\bthen\b/gi, ' ||THEN|| ')
    .replace(/\s*;\s*/g, ' ||SEP|| ')
    .replace(/,\s*(?=[a-z])/gi, ' ||SEP|| ')
    .replace(/\s+\b(?:plus|while|also)\b\s+/gi, ' ||SEP|| ');

  const firstPass = normalized
    .split(/\s*\|\|(?:THEN|SEP)\|\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const result: string[] = [];
  const actionLead =
    /^(?:and\s+)?(?:if\s+i\s+)?(?:spend|pay|get|lose|reduce|cut|decrease|lower|increase|raise|hike|buy|purchase|save|invest|cancel|pause|stop|repay|pay\s+off|take|add|move|relocate|earn)/i;

  for (const seg of firstPass) {
    // Further split on " and " only when right side starts with a distinct financial action verb
    const andParts = seg.split(/\s+\band\b\s+/i);
    if (andParts.length > 1) {
      let buf = andParts[0];
      for (let i = 1; i < andParts.length; i++) {
        if (actionLead.test(andParts[i].trim())) {
          result.push(buf.trim());
          buf = andParts[i].trim();
        } else {
          buf = `${buf} and ${andParts[i]}`;
        }
      }
      if (buf.trim()) result.push(buf.trim());
    } else {
      result.push(seg);
    }
  }
  return result;
}

export function deriveLegacyScalars(
  events: ScenarioEventItem[],
  baseIncome: number
): Pick<
  WhatIfStructuredScenario,
  'incomeDeltaMonthly' | 'expenseDeltaMonthly' | 'additionalMonthlySavings' | 'oneTimePurchaseAmount' | 'targetCategory'
> {
  let incomeDeltaMonthly = 0;
  let expenseDeltaMonthly = 0;
  let additionalMonthlySavings = 0;
  let oneTimePurchaseAmount = 0;
  let targetCategory: TransactionCategory | 'General' = 'General';

  for (const ev of events) {
    if (ev.category && ev.category !== 'General') {
      targetCategory = ev.category;
    }
    if (ev.startMonth <= 1) {
      if (ev.kind === 'income_delta') incomeDeltaMonthly += ev.monthlyAmount;
      else if (ev.kind === 'income_multiplier') {
        incomeDeltaMonthly += Math.round((baseIncome * ev.percentage) / 100);
      } else if (ev.kind === 'expense_delta') {
        expenseDeltaMonthly += ev.monthlyAmount;
      } else if (ev.kind === 'loan_addition') {
        expenseDeltaMonthly += computeLoanEmi(ev.loanPrincipal, ev.loanApr, ev.loanTenureMonths);
      } else if (ev.kind === 'savings_contribution') {
        additionalMonthlySavings += ev.monthlyAmount;
      }
    }
    if (ev.kind === 'one_time_outflow') {
      oneTimePurchaseAmount += ev.oneTimeAmount;
    }
  }

  return {
    incomeDeltaMonthly: Math.round(incomeDeltaMonthly),
    expenseDeltaMonthly: Math.round(expenseDeltaMonthly),
    additionalMonthlySavings: Math.round(additionalMonthlySavings),
    oneTimePurchaseAmount: Math.round(oneTimePurchaseAmount),
    targetCategory,
  };
}

export function shiftScenarioByMonths(
  scenario: WhatIfStructuredScenario,
  deltaMonths: number
): WhatIfStructuredScenario {
  const shift = Math.max(0, Math.round(deltaMonths));
  const shiftedEvents = scenario.events.map((ev) => ({
    ...ev,
    startMonth: ev.startMonth + shift,
  }));
  const maxEventHorizon = shiftedEvents.reduce((mx, ev) => {
    const end = ev.durationMonths >= 999 ? ev.startMonth + 12 : ev.startMonth + ev.durationMonths - 1;
    return Math.max(mx, end);
  }, scenario.horizonMonths);
  return {
    ...scenario,
    title: `${scenario.title} (Delayed +${shift}m)`.slice(0, 120),
    horizonMonths: Math.min(360, Math.max(scenario.horizonMonths, maxEventHorizon)),
    events: shiftedEvents,
    assumptionsUsed: [
      ...scenario.assumptionsUsed,
      `All scenario events delayed by ${shift} months compared to starting immediately.`,
    ],
  };
}

/**
 * Deterministic universal parser supporting single-variable, multi-phase, compound,
 * vehicle purchase + loan, debt repayment, retirement, and clarification detection.
 */
export function parseWhatIfPromptLocally(
  rawPrompt: string,
  model: ComputedFinancialModel,
  recurringPayments: RecurringPayment[] = [],
  debts: DebtAccount[] = [],
  profile: UserProfile | null = null
): WhatIfStructuredScenario | null {
  const prompt = rawPrompt.trim();
  if (!prompt) return null;
  const lower = prompt.toLowerCase();
  const todayIso = new Date().toISOString().slice(0, 10);
  const baseIncome = Math.max(0, model.monthlyIncome || profile?.monthlyIncome || 0);
  const activeDebts = debts.filter((d) => d.status !== 'paid_off' && d.outstandingBalance > 0);
  const totalDebtBalance =
    activeDebts.length > 0
      ? activeDebts.reduce((s, d) => s + d.outstandingBalance, 0)
      : model.liabilities;

  // 0. Guard against generic ambiguous prompts first
  const genericAmbiguous =
    /^(?:help me save(?: money)?|save more|spend less|improve(?: my)? finances?|change my finances?|what if i buy something|optimize my budget|financial plan)$/i.test(
      prompt
    );
  if (genericAmbiguous) {
    return {
      title: prompt.slice(0, 100),
      scenarioType: 'custom',
      startDate: todayIso,
      horizonMonths: 12,
      annualReturnRatePct: 0,
      annualInflationRatePct: 0,
      events: [],
      assumptionsUsed: [],
      missingAssumptions: ['Specific amount, percentage, or category change required'],
      interpretationNote: 'More detail is needed to simulate an exact financial scenario.',
      incomeDeltaMonthly: 0,
      expenseDeltaMonthly: 0,
      additionalMonthlySavings: 0,
      oneTimePurchaseAmount: 0,
      targetCategory: 'General',
      clarificationNeeded: true,
      clarificationQuestion:
        'Could you specify an amount, percentage, duration, or purchase cost (for example, "Reduce dining by 30%" or "Save an additional ₹8,000 monthly")?',
      suggestedClarifications: [
        'Reduce dining expenses by 30%',
        'Save an additional ₹8,000 monthly',
        'If I lose my job for 4 months',
        'Buy a car for ₹8,00,000 with ₹2,00,000 down payment and ₹6,00,000 loan at 9.5% for 5 years',
      ],
    };
  }

  // 1. Vehicle / Major Purchase combining Savings + Loan (check before splitting "savings and a loan")
  const mentionsVehicleOrMajorLoan =
    /\b(car|vehicle|bike|motorcycle|scooter|suv|ev|property|house|home|apartment|education|tuition)\b/i.test(
      lower
    ) && /\b(loan|emi|finance|mortgage|down\s*payment|savings)\b/i.test(lower);

  if (mentionsVehicleOrMajorLoan) {
    const downMatch = prompt.match(
      /(?:down\s*payment(?:\s+of)?|from\s+savings(?:\s+of)?|using\s+savings(?:\s+of)?|pay\s+upfront)\s*(?:of\s*)?((?:₹|rs\.?|inr|\$)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:k|l|lakh|lakhs|lac|lacs|cr|crore|m|mn))?)/i
    );
    const altDownMatch = prompt.match(
      /((?:₹|rs\.?|inr|\$)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:k|l|lakh|lakhs|lac|lacs|cr|crore|m|mn))?)\s*(?:from\s+savings|down\s*payment|upfront)/i
    );
    const loanMatch = prompt.match(
      /(?:loan(?:\s+of)?|borrow(?:ing)?)\s*(?:of\s*)?((?:₹|rs\.?|inr|\$)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:k|l|lakh|lakhs|lac|lacs|cr|crore|m|mn))?)/i
    );
    const altLoanMatch = prompt.match(
      /((?:₹|rs\.?|inr|\$)?\s*[\d,]+(?:\.\d+)?(?:\s*(?:k|l|lakh|lakhs|lac|lacs|cr|crore|m|mn))?)\s*(?:loan|financed|on\s+loan)/i
    );
    const aprMatch = prompt.match(/(\d+(?:\.\d+)?)\s*%\s*(?:apr|interest|p\.a\.|rate)?/i);
    const tenureMatch = prompt.match(/\b(?:for|over)?\s*(\d+)\s*(years?|yrs?|months?|mos?)\b/i);

    const firstPrice = parseAmountToken(prompt);
    const downVal = parseAmountToken(downMatch?.[1] || altDownMatch?.[1] || '') ?? 0;
    const loanVal = parseAmountToken(loanMatch?.[1] || altLoanMatch?.[1] || '') ?? 0;

    // If user gave no specific vehicle cost OR no loan/down numbers at all -> ask concise clarification!
    if (!firstPrice && downVal <= 0 && loanVal <= 0) {
      return {
        title: prompt.slice(0, 100),
        scenarioType: 'major_purchase',
        startDate: todayIso,
        horizonMonths: 24,
        annualReturnRatePct: 0,
        annualInflationRatePct: 0,
        events: [],
        assumptionsUsed: [],
        missingAssumptions: ['Vehicle price', 'Down payment from savings', 'Loan amount, interest rate & tenure'],
        interpretationNote: 'Missing purchase cost and loan financing terms.',
        incomeDeltaMonthly: 0,
        expenseDeltaMonthly: 0,
        additionalMonthlySavings: 0,
        oneTimePurchaseAmount: 0,
        targetCategory: 'Travel',
        clarificationNeeded: true,
        clarificationQuestion:
          'What is the vehicle price, how much will you pay upfront from savings, and what loan amount, interest rate (%), and tenure would you like to simulate?',
        suggestedClarifications: [
          'Buy a car for ₹8,00,000 with ₹2,00,000 from savings and a ₹6,00,000 loan at 9.5% for 5 years',
          'Buy a bike worth ₹1,80,000 with ₹50,000 from savings and a ₹1,30,000 loan at 11% for 3 years',
          'Buy a car for ₹12,00,000 with ₹3,00,000 down payment and ₹9,00,000 loan at 9% for 5 years',
        ],
      };
    }

    const totalCost =
      downVal > 0 && loanVal > 0
        ? Math.max(firstPrice ?? 0, downVal + loanVal)
        : firstPrice ?? downVal + loanVal;
    let effectiveDown = downVal;
    let effectiveLoan = loanVal;
    const assumptionsUsed: string[] = [];
    const missingAssumptions: string[] = [];

    if (effectiveDown <= 0 && effectiveLoan <= 0 && totalCost > 0) {
      effectiveDown = Math.round(totalCost * 0.2);
      effectiveLoan = totalCost - effectiveDown;
      missingAssumptions.push('Down payment split not specified; modeled 20% from savings and 80% financed.');
    } else if (effectiveDown > 0 && effectiveLoan <= 0 && totalCost > effectiveDown) {
      effectiveLoan = totalCost - effectiveDown;
    } else if (effectiveLoan > 0 && effectiveDown <= 0 && totalCost > effectiveLoan) {
      effectiveDown = totalCost - effectiveLoan;
    }

    const apr = aprMatch ? Number(aprMatch[1]) : 9.5;
    if (!aprMatch) {
      missingAssumptions.push('Interest rate omitted; assumed 9.5% annual APR.');
    }
    const tenureMonths = tenureMatch
      ? Math.min(360, Number(tenureMatch[1]) * (/^y/i.test(tenureMatch[2]) ? 12 : 1))
      : 60;
    if (!tenureMatch) {
      missingAssumptions.push('Loan tenure omitted; assumed 60 months (5 years).');
    }

    const emi = computeLoanEmi(effectiveLoan, apr, tenureMonths);
    assumptionsUsed.push(
      `Total purchase ${totalCost.toLocaleString()}: ${effectiveDown.toLocaleString()} paid upfront from savings + ${effectiveLoan.toLocaleString()} loan at ${apr}% APR over ${tenureMonths} months (EMI ${emi.toLocaleString()}/mo).`
    );

    const events: ScenarioEventItem[] = [];
    if (effectiveDown > 0) {
      events.push({
        id: makeEventId('down', 1),
        label: 'Upfront Down Payment (Savings)',
        kind: 'one_time_outflow',
        startMonth: 1,
        durationMonths: 1,
        monthlyAmount: 0,
        percentage: 0,
        oneTimeAmount: effectiveDown,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: 'Travel',
        recurring: false,
      });
    }
    if (effectiveLoan > 0) {
      events.push({
        id: makeEventId('loan', 2),
        label: 'Vehicle / Asset Loan EMI',
        kind: 'loan_addition',
        startMonth: 1,
        durationMonths: tenureMonths,
        monthlyAmount: emi,
        percentage: 0,
        oneTimeAmount: 0,
        loanPrincipal: effectiveLoan,
        loanApr: apr,
        loanTenureMonths: tenureMonths,
        category: 'Rent & Bills',
        recurring: true,
      });
    }

    const horizonMonths = Math.max(24, Math.min(60, tenureMonths));
    return {
      title: prompt.slice(0, 100),
      scenarioType: 'major_purchase',
      startDate: todayIso,
      horizonMonths,
      annualReturnRatePct: 0,
      annualInflationRatePct: 0,
      events,
      assumptionsUsed,
      missingAssumptions,
      interpretationNote: `Combines ${effectiveDown.toLocaleString()} upfront savings withdrawal with a ${effectiveLoan.toLocaleString()} loan (${emi.toLocaleString()}/mo EMI for ${tenureMonths} months).`,
      ...deriveLegacyScalars(events, baseIncome),
    };
  }

  // 2. Parse clauses sequentially for single or compound multi-event prompts
  const clauses = splitCompoundClauses(prompt);
  const events: ScenarioEventItem[] = [];
  const assumptionsUsed: string[] = [];
  const missingAssumptions: string[] = [];
  let cursorMonth = 1;
  let horizonMonths = 24;
  let annualReturnRatePct = 0;
  let annualInflationRatePct = 0;
  let scenarioType: WhatIfScenarioType = 'custom';
  let needsClarification = false;
  let clarificationQ = '';
  let clarificationSuggestions: string[] = [];

  for (let i = 0; i < clauses.length; i++) {
    const clause = clauses[i];
    const cLower = clause.toLowerCase();
    const pctMatch = cLower.match(/(\d+(?:\.\d+)?)\s*%/);
    const pct = pctMatch ? Number(pctMatch[1]) : null;
    const amount = parseAmountToken(clause);
    const duration = parseDurationMonths(cLower);
    const explicitStart = parseStartDelayMonths(cLower);

    const isReduce = /\b(reduce|cut|decrease|lower|trim|drop|slash|pause|cancel|stop|remove|end|less)\b/i.test(cLower);
    const isIncrease = /\b(increase|raise|boost|add|extra|hike|grow|higher|more)\b/i.test(cLower);

    // A. Job loss / unemployment
    if (/\b(lose\s+(?:my\s+)?job|job\s+loss|unemploy(?:ed|ment)|laid\s+off|no\s+income|salary\s+stops)\b/i.test(cLower)) {
      const dur = duration ?? 3;
      if (!duration) missingAssumptions.push('Unemployment duration omitted; assumed 3 months.');
      const start = explicitStart ?? cursorMonth;
      events.push({
        id: makeEventId('jobloss', i),
        label: `Job Loss / Zero Income (${dur} mo)`,
        kind: 'income_multiplier',
        startMonth: start,
        durationMonths: dur,
        monthlyAmount: 0,
        percentage: -100,
        oneTimeAmount: 0,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: 'Salary',
        recurring: true,
      });
      cursorMonth = start + dur;
      horizonMonths = Math.max(horizonMonths, cursorMonth + 12);
      scenarioType = clauses.length > 1 ? 'job_transition' : 'job_loss';
      assumptionsUsed.push(`Salary interrupted (-100%) from Month ${start} through Month ${start + dur - 1}.`);
      continue;
    }

    // B. New job / salary recovery / income raise or cut
    if (/\b(new\s+job|salary|income|pay|wage|bonus|freelance|earnings|side\s+hustle)\b/i.test(cLower)) {
      const start = explicitStart ?? (cursorMonth > 1 ? cursorMonth : 1);
      const dur = duration ?? 999;

      if (/\b(bonus|windfall|inheritance|one[- ]time)\b/i.test(cLower) && amount) {
        events.push({
          id: makeEventId('inflow', i),
          label: 'One-Time Bonus / Income Inflow',
          kind: 'one_time_inflow',
          startMonth: start,
          durationMonths: 1,
          monthlyAmount: 0,
          percentage: 0,
          oneTimeAmount: amount,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'Salary',
          recurring: false,
        });
        assumptionsUsed.push(`One-time income inflow of ${amount.toLocaleString()} in Month ${start}.`);
        continue;
      }

      if (pct !== null && pct > 0) {
        const signedPct = isReduce ? -pct : pct;
        events.push({
          id: makeEventId('incpct', i),
          label: `${signedPct < 0 ? `${Math.abs(signedPct)}% Lower Salary` : `+${signedPct}% Salary Raise`}`,
          kind: 'income_multiplier',
          startMonth: start,
          durationMonths: dur,
          monthlyAmount: 0,
          percentage: signedPct,
          oneTimeAmount: 0,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'Salary',
          recurring: true,
        });
        scenarioType = start > 1 ? 'job_transition' : 'income_change';
        assumptionsUsed.push(
          `Monthly income adjusted by ${signedPct > 0 ? '+' : ''}${signedPct}% starting Month ${start}.`
        );
        continue;
      }

      if (amount !== null && amount > 0) {
        const signedAmt = isReduce ? -amount : amount;
        events.push({
          id: makeEventId('incamt', i),
          label: `${signedAmt >= 0 ? 'Additional Monthly Income' : 'Monthly Income Reduction'}`,
          kind: 'income_delta',
          startMonth: start,
          durationMonths: dur,
          monthlyAmount: signedAmt,
          percentage: 0,
          oneTimeAmount: 0,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'Salary',
          recurring: true,
        });
        scenarioType = 'income_change';
        assumptionsUsed.push(
          `Monthly income changes by ${signedAmt >= 0 ? '+' : '-'}${Math.abs(signedAmt).toLocaleString()}/mo starting Month ${start}.`
        );
        continue;
      }
    }

    // C. Debt repayment / payoff multiple debts
    if (/\b(debt|debts|liabilit|credit\s*card|loan\s*payoff|pay\s*off\s*(?:my|all|multiple)?\s*(?:debt|loan)|repay)\b/i.test(cLower) && !/\b(take|new|borrow|get)\b/i.test(cLower)) {
      const start = explicitStart ?? 1;
      const isLumpSum = /\b(lump|one[- ]time|upfront|immediately)\b/i.test(cLower) && amount !== null;
      if (totalDebtBalance <= 0 && !amount) {
        needsClarification = true;
        clarificationQ =
          'No active debts are recorded in your Debt Planner yet. What total debt balance and extra monthly payment (or lump sum) would you like to simulate?';
        clarificationSuggestions = [
          'Repay ₹10,000 extra per month toward debts',
          'Make a ₹1,00,000 lump-sum debt prepayment',
        ];
        continue;
      }
      if (isLumpSum && amount) {
        events.push({
          id: makeEventId('debtlump', i),
          label: 'One-Time Debt Prepayment',
          kind: 'one_time_outflow',
          startMonth: start,
          durationMonths: 1,
          monthlyAmount: 0,
          percentage: 0,
          oneTimeAmount: amount,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'Rent & Bills',
          recurring: false,
        });
        events.push({
          id: makeEventId('debtextra', i),
          label: 'Debt Balance Reduction (Avalanche)',
          kind: 'debt_extra_payment',
          startMonth: start,
          durationMonths: 1,
          monthlyAmount: amount,
          percentage: 0,
          oneTimeAmount: 0,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'Rent & Bills',
          recurring: false,
        });
        scenarioType = 'debt_repayment';
        assumptionsUsed.push(`Applies ${amount.toLocaleString()} lump sum in Month ${start} to highest-APR debts first.`);
      } else {
        const surplus = Math.max(0, baseIncome - (model.monthlyExpenses || profile?.fixedExpenses || 0));
        const extraMonthly =
          amount ??
          (pct ? Math.round((Math.max(1000, totalDebtBalance) * pct) / 100) : Math.max(3000, Math.round(surplus * 0.5 || totalDebtBalance * 0.04)));
        if (!amount && !pct) {
          missingAssumptions.push(
            `Extra monthly debt payment not specified; assumed ${extraMonthly.toLocaleString()}/mo using Avalanche payoff (highest APR first).`
          );
        }
        events.push({
          id: makeEventId('debtpay', i),
          label: `Accelerated Multi-Debt Payoff (${activeDebts.length || 1} debt${activeDebts.length === 1 ? '' : 's'})`,
          kind: 'debt_extra_payment',
          startMonth: start,
          durationMonths: duration ?? 999,
          monthlyAmount: extraMonthly,
          percentage: 0,
          oneTimeAmount: 0,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'Rent & Bills',
          recurring: true,
        });
        scenarioType = 'debt_repayment';
        assumptionsUsed.push(
          `Directs ${extraMonthly.toLocaleString()}/mo extra toward ${activeDebts.length || 1} active debt(s), highest interest rate first.`
        );
      }
      continue;
    }

    // D. New Standalone Loan / EMI (e.g. "Take a ₹5,00,000 education loan at 8.5% for 4 years")
    if (/\b(loan|emi|borrow|mortgage)\b/i.test(cLower) && amount) {
      const aprMatch = cLower.match(/(\d+(?:\.\d+)?)\s*%/);
      const apr = aprMatch ? Number(aprMatch[1]) : 10;
      const dur = duration ?? 48;
      if (!aprMatch) missingAssumptions.push('Loan interest rate omitted; assumed 10% APR.');
      if (!duration) missingAssumptions.push('Loan tenure omitted; assumed 48 months.');
      const emi = computeLoanEmi(amount, apr, dur);
      events.push({
        id: makeEventId('newloan', i),
        label: `New Loan (${apr}% APR, ${dur}m)`,
        kind: 'loan_addition',
        startMonth: explicitStart ?? 1,
        durationMonths: dur,
        monthlyAmount: emi,
        percentage: 0,
        oneTimeAmount: 0,
        loanPrincipal: amount,
        loanApr: apr,
        loanTenureMonths: dur,
        category: 'Rent & Bills',
        recurring: true,
      });
      horizonMonths = Math.max(horizonMonths, Math.min(60, dur));
      scenarioType = 'loan_or_debt';
      assumptionsUsed.push(`Models ${amount.toLocaleString()} loan at ${apr}% APR over ${dur} months (EMI ${emi.toLocaleString()}/mo).`);
      continue;
    }

    // E. Subscription cancellations
    if (/\b(sub|subscription|subscriptions|streaming|netflix|spotify|adobe|prime|youtube)\b/i.test(cLower) && isReduce && !pctMatch && !amount) {
      const activeSubs = recurringPayments.filter((r) => r.kind === 'subscription' && r.status !== 'Paused');
      const namedMatches = activeSubs.filter((s) => cLower.includes(s.name.toLowerCase()));
      let savedSum = 0;
      let note = '';
      if (namedMatches.length > 0) {
        savedSum = Math.round(namedMatches.reduce((sum, s) => sum + monthlyEquivalent(s), 0));
        note = `Cancels ${namedMatches.map((m) => m.name).join(', ')} (${savedSum.toLocaleString()}/mo).`;
      } else {
        const countMatch = cLower.match(/\b(one|two|three|four|five|all|\d+)\s+(?:of\s+(?:my|the)\s+)?subscriptions?\b/i);
        const rawTok = countMatch?.[1]?.toLowerCase() ?? 'all';
        const n = WORD_NUMBERS[rawTok] ?? Math.max(1, Number(rawTok) || 2);
        if (activeSubs.length > 0) {
          const chosen = [...activeSubs]
            .sort((a, b) => (a.potentiallyUnused !== b.potentiallyUnused ? (a.potentiallyUnused ? -1 : 1) : monthlyEquivalent(b) - monthlyEquivalent(a)))
            .slice(0, Math.min(n, activeSubs.length));
          savedSum = Math.round(chosen.reduce((sum, s) => sum + monthlyEquivalent(s), 0));
          note = `Cancels ${chosen.length} subscription(s) (${chosen.map((c) => c.name).join(', ')}) saving ${savedSum.toLocaleString()}/mo.`;
        } else {
          const estCount = Math.min(5, n === 99 ? 2 : n);
          savedSum = Math.max(650 * estCount, Math.round(model.monthlySubscriptionTotal || 650 * estCount));
          note = `Models cancelling ${estCount} subscription(s) (~${savedSum.toLocaleString()}/mo estimated).`;
          missingAssumptions.push('No active subscriptions stored; estimated ~₹650/mo per subscription.');
        }
      }
      events.push({
        id: makeEventId('subcut', i),
        label: 'Subscription Cancellations',
        kind: 'expense_delta',
        startMonth: explicitStart ?? 1,
        durationMonths: duration ?? 999,
        monthlyAmount: -Math.max(1, savedSum),
        percentage: 0,
        oneTimeAmount: 0,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: 'Subscriptions',
        recurring: true,
      });
      scenarioType = 'subscription_optimization';
      assumptionsUsed.push(note);
      continue;
    }

    // F. Retirement / Monthly Investment Contribution
    if (/\b(invest|sip|mutual\s*fund|etf|retire|retirement|portfolio)\b/i.test(cLower)) {
      const monthlyAmt =
        amount ?? (pct ? Math.round((Math.max(10000, baseIncome) * pct) / 100) : null);
      if (monthlyAmt && monthlyAmt > 0) {
        const rateMatch = cLower.match(/at\s*(\d+(?:\.\d+)?)\s*%/i);
        const retPct = rateMatch ? Number(rateMatch[1]) : 8;
        annualReturnRatePct = Math.max(annualReturnRatePct, retPct);
        const dur = duration ?? (/\bretire/i.test(cLower) ? 120 : 999);
        if (/\bretire/i.test(cLower)) {
          horizonMonths = Math.max(horizonMonths, 60);
          annualInflationRatePct = Math.max(annualInflationRatePct, 5);
        }
        if (!rateMatch) {
          missingAssumptions.push(`Hypothetical ${retPct}% annual investment return assumed (not guaranteed).`);
        }
        events.push({
          id: makeEventId('invest', i),
          label: /\bretire/i.test(cLower) ? 'Retirement Investment Contribution' : 'Monthly Investment Contribution',
          kind: 'investment_contribution',
          startMonth: explicitStart ?? 1,
          durationMonths: dur,
          monthlyAmount: monthlyAmt,
          percentage: 0,
          oneTimeAmount: 0,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'Investments',
          recurring: true,
        });
        scenarioType = /\bretire/i.test(cLower) ? 'retirement_planning' : 'savings_or_investment';
        assumptionsUsed.push(
          `Invests ${monthlyAmt.toLocaleString()}/mo with hypothetical ${retPct}% annualized return (not guaranteed).`
        );
        continue;
      }
    }

    // G. Monthly Savings Contribution
    if (/\b(save|saving|savings|put aside)\b/i.test(cLower) && !isReduce) {
      const saveVal =
        amount ?? (pct ? Math.round((Math.max(10000, baseIncome) * pct) / 100) : null);
      if (saveVal && saveVal > 0) {
        events.push({
          id: makeEventId('save', i),
          label: 'Additional Monthly Savings',
          kind: 'savings_contribution',
          startMonth: explicitStart ?? 1,
          durationMonths: duration ?? 999,
          monthlyAmount: saveVal,
          percentage: 0,
          oneTimeAmount: 0,
          loanPrincipal: 0,
          loanApr: 0,
          loanTenureMonths: 0,
          category: 'General',
          recurring: true,
        });
        scenarioType = 'savings_or_investment';
        assumptionsUsed.push(`Redirects ${saveVal.toLocaleString()}/mo into dedicated savings by trimming discretionary spend.`);
        continue;
      }
    }

    // H. One-time outlays (relocation, medical emergency, wedding, marriage, laptop, appliance, education fee)
    const isLikelyOneTime =
      amount !== null &&
      !/\b(monthly|per month|every month|\/mo|rent|emi|salary|income)\b/i.test(cLower) &&
      (/\b(buy|purchase|spend|worth|relocat|moving|medical|hospital|surgery|emergency|wedding|marriage|tuition|laptop|phone|appliance|vacation|trip|repair|deposit)\b/i.test(
        cLower
      ) ||
        cursorMonth > 1);

    if (isLikelyOneTime && amount && amount > 0) {
      const start = /\brelocat/i.test(cLower) ? 1 : explicitStart ?? 1;
      const { category } = detectCategoryFromPrompt(cLower);
      const label = /\brelocat|moving/i.test(cLower)
        ? 'Relocation One-Time Cost'
        : /\bmedical|hospital|emergency/i.test(cLower)
          ? 'Medical Emergency Cost'
          : /\bwedding|marriage/i.test(cLower)
            ? 'Marriage / Family Outlay'
            : /\beducation|tuition/i.test(cLower)
              ? 'Education Expense'
              : 'One-Time Purchase';
      events.push({
        id: makeEventId('onetime', i),
        label,
        kind: 'one_time_outflow',
        startMonth: start,
        durationMonths: 1,
        monthlyAmount: 0,
        percentage: 0,
        oneTimeAmount: amount,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: category === 'General' ? 'Shopping' : category,
        recurring: false,
      });
      if (/\bmedical/i.test(cLower)) scenarioType = 'medical_emergency';
      else if (/\bwedding|marriage|education/i.test(cLower)) scenarioType = 'education_or_family';
      else if (/\brelocat/i.test(cLower)) scenarioType = 'relocation_or_housing';
      else if (scenarioType === 'custom') scenarioType = 'major_purchase';
      assumptionsUsed.push(`${label} of ${amount.toLocaleString()} applied in Month ${start}.`);
      continue;
    }

    // I. Category or general monthly expense adjustment (% or flat amount)
    const { category, fallbackBaseline } = detectCategoryFromPrompt(cLower);
    const categorySpend =
      category === 'General'
        ? Math.max(10000, model.monthlyExpenses || profile?.fixedExpenses || 10000)
        : model.categoryBreakdown.find((c) => c.category === category)?.amount || fallbackBaseline;

    if (pct !== null && pct > 0) {
      const delta = Math.round((categorySpend * pct) / 100);
      const signed = isIncrease && !isReduce ? delta : -delta;
      events.push({
        id: makeEventId('exppct', i),
        label: `${category} (${signed <= 0 ? '-' : '+'}${pct}%)`,
        kind: 'expense_delta',
        startMonth: explicitStart ?? 1,
        durationMonths: duration ?? 999,
        monthlyAmount: signed,
        percentage: signed <= 0 ? -pct : pct,
        oneTimeAmount: 0,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category,
        recurring: true,
      });
      scenarioType = category === 'Rent & Bills' ? 'relocation_or_housing' : 'expense_adjustment';
      assumptionsUsed.push(
        `${category} ${signed <= 0 ? 'reduced' : 'increased'} by ${pct}% (${Math.abs(signed).toLocaleString()}/mo against baseline ${categorySpend.toLocaleString()}).`
      );
      continue;
    }

    if (amount !== null && amount > 0) {
      const signed = isReduce ? -amount : amount;
      events.push({
        id: makeEventId('expamt', i),
        label: `${category} (${signed <= 0 ? '-' : '+'}${Math.abs(signed).toLocaleString()}/mo)`,
        kind: 'expense_delta',
        startMonth: explicitStart ?? 1,
        durationMonths: duration ?? 999,
        monthlyAmount: signed,
        percentage: 0,
        oneTimeAmount: 0,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category,
        recurring: true,
      });
      scenarioType = category === 'Rent & Bills' ? 'relocation_or_housing' : 'expense_adjustment';
      assumptionsUsed.push(
        `${signed <= 0 ? 'Reduces' : 'Increases'} monthly ${category} expenses by ${Math.abs(signed).toLocaleString()}/mo.`
      );
      continue;
    }
  }

  if (events.length === 0 || needsClarification) {
    const { category } = detectCategoryFromPrompt(lower);
    return {
      title: prompt.slice(0, 100),
      scenarioType: 'custom',
      startDate: todayIso,
      horizonMonths: 12,
      annualReturnRatePct: 0,
      annualInflationRatePct: 0,
      events: [],
      assumptionsUsed: [],
      missingAssumptions: ['Specific amount, percentage, duration, or financing split needed'],
      interpretationNote: 'More detail is needed to simulate an exact financial delta.',
      incomeDeltaMonthly: 0,
      expenseDeltaMonthly: 0,
      additionalMonthlySavings: 0,
      oneTimePurchaseAmount: 0,
      targetCategory: category,
      clarificationNeeded: true,
      clarificationQuestion:
        clarificationQ ||
        (category !== 'General'
          ? `How much would you like to adjust ${category} (e.g., by 20% or a specific monthly amount)?`
          : 'Could you specify an amount, percentage change, or duration (for example, "Reduce dining by 30%" or "Lose my job for 4 months")?'),
      suggestedClarifications:
        clarificationSuggestions.length > 0
          ? clarificationSuggestions
          : [
              'Reduce dining expenses by 30%',
              'If I lose my job for 4 months, spend ₹20,000 on relocation and get a new job at 15% lower salary',
              'Buy a car for ₹8,00,000 with ₹2,00,000 down payment and ₹6,00,000 loan at 9.5% for 5 years',
              'Save an additional ₹8,000 monthly',
            ],
    };
  }

  if (events.length > 1 && scenarioType !== 'job_transition' && scenarioType !== 'major_purchase') {
    scenarioType = 'compound_multi_event';
  }

  return {
    title: prompt.slice(0, 100),
    scenarioType,
    startDate: todayIso,
    horizonMonths,
    annualReturnRatePct,
    annualInflationRatePct,
    events,
    assumptionsUsed,
    missingAssumptions,
    interpretationNote: assumptionsUsed.join(' '),
    ...deriveLegacyScalars(events, baseIncome),
  };
}

/**
 * Normalizes a partial / legacy scenario (such as from Firestore savedScenarios or older Gemini responses)
 * into a full multi-event WhatIfStructuredScenario so every code path uses one deterministic engine.
 */
export function normalizeScenario(
  raw: Partial<WhatIfStructuredScenario>,
  baseIncome: number
): WhatIfStructuredScenario {
  const todayIso = new Date().toISOString().slice(0, 10);
  const events: ScenarioEventItem[] = Array.isArray(raw.events) ? [...raw.events] : [];

  if (events.length === 0 && !raw.clarificationNeeded) {
    let idx = 0;
    if (raw.incomeDeltaMonthly && raw.incomeDeltaMonthly !== 0) {
      events.push({
        id: makeEventId('norm_inc', idx++),
        label: raw.incomeDeltaMonthly >= 0 ? 'Income Increase' : 'Income Reduction',
        kind: 'income_delta',
        startMonth: 1,
        durationMonths: 999,
        monthlyAmount: raw.incomeDeltaMonthly,
        percentage: 0,
        oneTimeAmount: 0,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: 'Salary',
        recurring: true,
      });
    }
    if (raw.expenseDeltaMonthly && raw.expenseDeltaMonthly !== 0) {
      events.push({
        id: makeEventId('norm_exp', idx++),
        label: raw.expenseDeltaMonthly < 0 ? 'Expense Reduction' : 'Expense Addition',
        kind: 'expense_delta',
        startMonth: 1,
        durationMonths: 999,
        monthlyAmount: raw.expenseDeltaMonthly,
        percentage: 0,
        oneTimeAmount: 0,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: raw.targetCategory ?? 'General',
        recurring: true,
      });
    }
    if (raw.additionalMonthlySavings && raw.additionalMonthlySavings > 0) {
      events.push({
        id: makeEventId('norm_sav', idx++),
        label: 'Additional Monthly Savings',
        kind: 'savings_contribution',
        startMonth: 1,
        durationMonths: 999,
        monthlyAmount: raw.additionalMonthlySavings,
        percentage: 0,
        oneTimeAmount: 0,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: 'General',
        recurring: true,
      });
    }
    if (raw.oneTimePurchaseAmount && raw.oneTimePurchaseAmount > 0) {
      events.push({
        id: makeEventId('norm_one', idx++),
        label: 'One-Time Purchase / Outflow',
        kind: 'one_time_outflow',
        startMonth: 1,
        durationMonths: 1,
        monthlyAmount: 0,
        percentage: 0,
        oneTimeAmount: raw.oneTimePurchaseAmount,
        loanPrincipal: 0,
        loanApr: 0,
        loanTenureMonths: 0,
        category: raw.targetCategory ?? 'Shopping',
        recurring: false,
      });
    }
  }

  const horizonMonths = Math.min(360, Math.max(1, Math.round(raw.horizonMonths ?? 24)));
  const legacy = deriveLegacyScalars(events, baseIncome);

  return {
    title: raw.title?.trim() || 'Custom Financial Scenario',
    scenarioType: raw.scenarioType ?? (events.length > 1 ? 'compound_multi_event' : 'custom'),
    startDate: raw.startDate || todayIso,
    horizonMonths,
    annualReturnRatePct: Math.min(30, Math.max(0, Number(raw.annualReturnRatePct) || 0)),
    annualInflationRatePct: Math.min(20, Math.max(0, Number(raw.annualInflationRatePct) || 0)),
    events,
    assumptionsUsed: Array.isArray(raw.assumptionsUsed) ? raw.assumptionsUsed : [],
    missingAssumptions: Array.isArray(raw.missingAssumptions) ? raw.missingAssumptions : [],
    interpretationNote:
      raw.interpretationNote ||
      (events.length > 0
        ? `Models ${events.length} scenario change(s) over ${horizonMonths} months.`
        : 'Add or adjust events below to model your financial scenario.'),
    clarificationNeeded: raw.clarificationNeeded,
    clarificationQuestion: raw.clarificationQuestion,
    suggestedClarifications: raw.suggestedClarifications,
    ...legacy,
  };
}

interface SimDebtTracker {
  name: string;
  balance: number;
  apr: number;
  emi: number;
  paidOff: boolean;
}

function stepDebtsMonth(
  trackers: SimDebtTracker[],
  extraBudget: number
): { interestAccrued: number; regularEmiPaid: number; extraPaid: number; freedEmi: number } {
  let interestAccrued = 0;
  let regularEmiPaid = 0;
  let freedEmi = 0;

  // Step 1: Monthly interest + contractual EMI on active debts
  for (const d of trackers) {
    if (d.balance <= 0.01) {
      if (d.paidOff) freedEmi += d.emi;
      continue;
    }
    const monthlyRate = Math.max(0, d.apr) / 100 / 12;
    const interest = d.balance * monthlyRate;
    interestAccrued += interest;
    const due = d.balance + interest;
    const pay = Math.min(due, Math.max(d.emi, d.balance * 0.02));
    d.balance = Math.max(0, due - pay);
    regularEmiPaid += pay;
    if (d.balance <= 0.01) {
      d.balance = 0;
      d.paidOff = true;
    }
  }

  // Step 2: Avalanche extra payment (highest APR first)
  let remainingExtra = Math.max(0, extraBudget);
  let extraPaid = 0;
  if (remainingExtra > 0) {
    const byApr = [...trackers].filter((d) => d.balance > 0.01).sort((a, b) => b.apr - a.apr);
    for (const d of byApr) {
      if (remainingExtra <= 0) break;
      const pay = Math.min(d.balance, remainingExtra);
      d.balance = Math.max(0, d.balance - pay);
      remainingExtra -= pay;
      extraPaid += pay;
      if (d.balance <= 0.01) {
        d.balance = 0;
        d.paidOff = true;
      }
    }
  }

  return { interestAccrued, regularEmiPaid, extraPaid, freedEmi };
}

function addMonthsToDateIso(baseIso: string, monthsToAdd: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(baseIso) ? new Date(`${baseIso}T00:00:00`) : new Date();
  const d = new Date(base.getFullYear(), base.getMonth() + monthsToAdd, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function formatMonthYear(baseIso: string, monthOffset: number): { label: string; isoMonth: string } {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(baseIso) ? new Date(`${baseIso}T00:00:00`) : new Date();
  const d = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
  return {
    label: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
    isoMonth: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
  };
}

/**
 * Deterministic Month-by-Month Financial Projection Engine.
 * Zero random values, zero AI math hallucinations, grounded in real Firestore records.
 */
export function computeWhatIfProjection(
  rawScenario: WhatIfStructuredScenario,
  model: ComputedFinancialModel,
  profile: UserProfile | null,
  goals: FinancialGoal[],
  debts: DebtAccount[] = []
): WhatIfProjectionResult {
  const baseIncome = Math.max(0, model.monthlyIncome || profile?.monthlyIncome || 0);
  const baseExpenses =
    model.monthlyExpenses > 0
      ? model.monthlyExpenses
      : Math.max(profile?.fixedExpenses ?? 0, Math.round(model.monthlyRecurringTotal));
  const baseMonthlySavings = baseIncome - baseExpenses;

  const scenario = normalizeScenario(rawScenario, baseIncome);
  const horizonMonths = Math.min(360, Math.max(1, scenario.horizonMonths || 24));
  const simMonths = Math.max(24, horizonMonths);

  const emergencyFundBefore = Math.max(0, profile?.emergencyFund ?? 0);
  const totalLiquidStart = Math.max(model.totalBalance, emergencyFundBefore);
  const initialOperatingCash = Math.max(0, totalLiquidStart - emergencyFundBefore);

  // Build baseline & scenario existing debt trackers
  const activeDebts = debts.filter((d) => d.status !== 'paid_off' && d.outstandingBalance > 0);
  const makeInitialTrackers = (): SimDebtTracker[] => {
    if (activeDebts.length > 0) {
      return activeDebts.map((d) => ({
        name: d.name,
        balance: d.outstandingBalance,
        apr: d.interestRateApr,
        emi: d.emiAmount || d.minimumPayment || Math.max(500, Math.round(d.outstandingBalance * 0.03)),
        paidOff: false,
      }));
    }
    if ((model.liabilities || 0) > 0) {
      return [
        {
          name: 'Recorded Liabilities',
          balance: model.liabilities,
          apr: 11,
          emi: Math.max(1000, Math.round(model.liabilities * 0.03)),
          paidOff: false,
        },
      ];
    }
    return [];
  };

  const baseDebtTrackers = makeInitialTrackers();
  const scenDebtTrackers = makeInitialTrackers();
  const existingDebtTotal = baseDebtTrackers.reduce((s, d) => s + d.balance, 0);

  // New loans from scenario events
  interface NewLoanState {
    eventId: string;
    startMonth: number;
    tenureMonths: number;
    apr: number;
    emi: number;
    remainingPrincipal: number;
    totalInterestPaid: number;
  }
  const newLoans: NewLoanState[] = scenario.events
    .filter((ev) => ev.kind === 'loan_addition' && ev.loanPrincipal > 0)
    .map((ev) => ({
      eventId: ev.id,
      startMonth: ev.startMonth,
      tenureMonths: Math.max(1, ev.loanTenureMonths || 36),
      apr: Math.max(0, ev.loanApr || 0),
      emi: computeLoanEmi(ev.loanPrincipal, ev.loanApr, ev.loanTenureMonths),
      remainingPrincipal: ev.loanPrincipal,
      totalInterestPaid: 0,
    }));

  const newLoanPrincipal = newLoans.reduce((s, l) => s + l.remainingPrincipal, 0);
  const newLoanMonthlyEmi = newLoans.reduce((s, l) => s + l.emi, 0);
  const newLoanTotalInterest = newLoans.reduce(
    (s, l) => s + Math.max(0, l.emi * l.tenureMonths - l.remainingPrincipal),
    0
  );

  // Simulation state variables
  let bOperatingCash = initialOperatingCash;
  let bEmergencyFund = emergencyFundBefore;
  let sOperatingCash = initialOperatingCash;
  let sEmergencyFund = emergencyFundBefore;
  let sInvestmentBalance = 0;

  let bInterestCumulative = 0;
  let sInterestCumulative = 0;

  let emergencyFundMin = emergencyFundBefore;
  let cashShortfallMonths = 0;
  let peakCashShortfall = 0;
  let lowestMonthlyIncome = baseIncome;
  let peakMonthlyExpense = baseExpenses;

  const monthlyReturnRate = Math.max(0, scenario.annualReturnRatePct) / 100 / 12;
  const monthlyInflationRate = Math.max(0, scenario.annualInflationRatePct) / 100 / 12;

  const monthlySeries: ScenarioCheckpoint[] = [];

  for (let m = 1; m <= simMonths; m++) {
    const inflationFactor = monthlyInflationRate > 0 ? Math.pow(1 + monthlyInflationRate, m - 1) : 1;

    // 1. Baseline month step
    const bInc = baseIncome;
    const bExp = Math.round(baseExpenses * inflationFactor);
    const bDebtStep = stepDebtsMonth(baseDebtTrackers, 0);
    bInterestCumulative += bDebtStep.interestAccrued;
    const bNet = bInc - bExp + Math.round(bDebtStep.freedEmi);
    bOperatingCash += bNet;
    if (bOperatingCash < 0) {
      const need = Math.abs(bOperatingCash);
      const draw = Math.min(bEmergencyFund, need);
      bEmergencyFund -= draw;
      bOperatingCash += draw;
    }
    const bTotalBalance = Math.round(bOperatingCash + bEmergencyFund);

    // 2. Scenario month step
    let incDelta = 0;
    let expDelta = 0;
    let oneTimeOutflow = 0;
    let oneTimeInflow = 0;
    let debtExtraPay = 0;
    let savingsContrib = 0;
    let investContrib = 0;

    for (const ev of scenario.events) {
      const isOngoing = ev.durationMonths >= 999;
      const inRange = m >= ev.startMonth && (isOngoing || m < ev.startMonth + ev.durationMonths);
      if (!inRange) continue;

      if (ev.kind === 'income_delta') {
        incDelta += ev.monthlyAmount;
      } else if (ev.kind === 'income_multiplier') {
        incDelta += Math.round((baseIncome * ev.percentage) / 100);
      } else if (ev.kind === 'expense_delta') {
        expDelta += ev.monthlyAmount;
      } else if (ev.kind === 'one_time_outflow' && m === ev.startMonth) {
        oneTimeOutflow += ev.oneTimeAmount;
      } else if (ev.kind === 'one_time_inflow' && m === ev.startMonth) {
        oneTimeInflow += ev.oneTimeAmount;
      } else if (ev.kind === 'debt_extra_payment') {
        debtExtraPay += ev.monthlyAmount;
      } else if (ev.kind === 'savings_contribution') {
        // Explicit savings allocation lowers discretionary leakage (or shifts cash to reserved savings)
        savingsContrib += ev.monthlyAmount;
      } else if (ev.kind === 'investment_contribution') {
        investContrib += ev.monthlyAmount;
      }
    }

    // Amortize active new loans for month m
    let activeNewLoanEmi = 0;
    for (const loan of newLoans) {
      if (m >= loan.startMonth && m < loan.startMonth + loan.tenureMonths && loan.remainingPrincipal > 0.01) {
        const r = loan.apr / 100 / 12;
        const interest = loan.remainingPrincipal * r;
        const payment = Math.min(loan.remainingPrincipal + interest, loan.emi);
        loan.totalInterestPaid += interest;
        loan.remainingPrincipal = Math.max(0, loan.remainingPrincipal + interest - payment);
        activeNewLoanEmi += payment;
      }
    }

    const sInc = Math.max(0, Math.round(baseIncome + incDelta + oneTimeInflow));
    // Expense adjustments scale cleanly; savingsContrib reduces discretionary outflow if not double-cut
    const sRecurringExp = Math.max(
      0,
      Math.round(baseExpenses * inflationFactor + expDelta * inflationFactor - savingsContrib + activeNewLoanEmi)
    );
    const sTotalOutflow = sRecurringExp + oneTimeOutflow;

    // Step existing debts with optional extra avalanche payment
    const sDebtStep = stepDebtsMonth(scenDebtTrackers, debtExtraPay);
    sInterestCumulative += sDebtStep.interestAccrued;
    const actualDebtExtraOutflow = Math.round(sDebtStep.extraPaid);

    // Freed regular EMIs from early payoff increase positive monthly cash retention
    const sNetCashFlow = sInc - sTotalOutflow - actualDebtExtraOutflow + Math.round(sDebtStep.freedEmi);

    // Update investment balance (moves from cash flow/surplus into compounding portfolio)
    const effectiveInvestInflow = Math.max(0, investContrib);
    sInvestmentBalance = (sInvestmentBalance + effectiveInvestInflow) * (1 + monthlyReturnRate);

    // Net liquid change after setting aside investment principal (so total wealth = cash + reserve + investment)
    sOperatingCash += sNetCashFlow - effectiveInvestInflow;

    if (sOperatingCash < 0) {
      const deficit = Math.abs(sOperatingCash);
      const draw = Math.min(sEmergencyFund, deficit);
      sEmergencyFund -= draw;
      sOperatingCash += draw;
    }

    if (sOperatingCash < -0.5) {
      cashShortfallMonths += 1;
      peakCashShortfall = Math.max(peakCashShortfall, Math.abs(Math.round(sOperatingCash)));
    }
    emergencyFundMin = Math.min(emergencyFundMin, Math.round(sEmergencyFund));

    if (sInc < lowestMonthlyIncome) lowestMonthlyIncome = sInc;
    if (sTotalOutflow > peakMonthlyExpense) peakMonthlyExpense = sTotalOutflow;

    const existingDebtRem = Math.round(scenDebtTrackers.reduce((s, d) => s + d.balance, 0));
    const newLoanRem = Math.round(newLoans.reduce((s, l) => s + l.remainingPrincipal, 0));
    const totalDebtRem = existingDebtRem + newLoanRem;
    const sTotalBalance = Math.round(sOperatingCash + sEmergencyFund + sInvestmentBalance);

    const { label, isoMonth } = formatMonthYear(scenario.startDate, m);
    monthlySeries.push({
      monthIndex: m,
      label,
      isoMonth,
      baselineIncome: Math.round(bInc),
      baselineExpenses: Math.round(bExp),
      baselineNetCashFlow: Math.round(bNet),
      baselineBalance: bTotalBalance,
      scenarioIncome: sInc,
      scenarioExpenses: Math.round(sRecurringExp + actualDebtExtraOutflow),
      scenarioNetCashFlow: sNetCashFlow,
      scenarioBalance: sTotalBalance,
      emergencyFundRemaining: Math.round(sEmergencyFund),
      debtRemaining: totalDebtRem,
      investmentValue: Math.round(sInvestmentBalance),
      cumulativeNetDifference: Math.round(sTotalBalance - bTotalBalance),
    });
  }

  // Standard checkpoint months + custom horizon
  const checkpointSet = new Set([1, 3, 6, 12, 24]);
  if (horizonMonths <= simMonths) checkpointSet.add(horizonMonths);
  const checkpoints = Array.from(checkpointSet)
    .filter((idx) => idx >= 1 && idx <= monthlySeries.length)
    .sort((a, b) => a - b)
    .map((idx) => monthlySeries[idx - 1]);

  const cp6 = monthlySeries[5] ?? monthlySeries[monthlySeries.length - 1];
  const cp12 = monthlySeries[11] ?? monthlySeries[monthlySeries.length - 1];
  const cp24 = monthlySeries[23] ?? monthlySeries[monthlySeries.length - 1];
  const cpHorizon = monthlySeries[Math.min(horizonMonths, monthlySeries.length) - 1];

  // Representative active monthly rate (at month 1 or first steady post-shock month, plus end-of-horizon)
  const steadyMonthIdx = Math.min(horizonMonths, 12) - 1;
  const steadyPoint = monthlySeries[steadyMonthIdx] ?? cpHorizon;
  const firstPoint = monthlySeries[0];

  const projectedIncome =
    scenario.scenarioType === 'job_loss' ? firstPoint.scenarioIncome : steadyPoint.scenarioIncome;
  const projectedExpenses =
    scenario.events.length === 1 && scenario.events[0]?.kind === 'one_time_outflow'
      ? baseExpenses
      : steadyPoint.scenarioExpenses;
  const projectedMonthlySavings =
    scenario.events.length === 1 && scenario.events[0]?.kind === 'one_time_outflow'
      ? baseMonthlySavings
      : projectedIncome - projectedExpenses;

  const avgMonthlyDelta = Math.round(
    monthlySeries.slice(0, horizonMonths).reduce((s, p) => s + (p.scenarioNetCashFlow - p.baselineNetCashFlow), 0) /
      Math.max(1, horizonMonths)
  );
  const monthlySavingsImpact =
    scenario.scenarioType === 'job_transition' || scenario.scenarioType === 'job_loss'
      ? avgMonthlyDelta
      : Math.round(projectedMonthlySavings - baseMonthlySavings);

  const annualCashImpact = cp12.cumulativeNetDifference;
  const horizonNetImpact = cpHorizon.cumulativeNetDifference;

  const emergencyFundAfter = cpHorizon.emergencyFundRemaining;
  const baseBurn = Math.max(1000, baseExpenses || profile?.fixedExpenses || 10000);
  const newBurn = Math.max(1000, projectedExpenses || profile?.fixedExpenses || 10000);
  const runwayBeforeMonths = Number((emergencyFundBefore / baseBurn).toFixed(1));
  const runwayAfterMonths = Number((emergencyFundAfter / newBurn).toFixed(1));

  const existingDebtPaidDownBaseline = Math.max(
    0,
    Math.round(existingDebtTotal - baseDebtTrackers.reduce((s, t) => s + t.balance, 0))
  );
  const existingDebtPaidDownScenario = Math.max(
    0,
    Math.round(existingDebtTotal - scenDebtTrackers.reduce((s, t) => s + t.balance, 0))
  );
  const existingDebtRemainingAfter = Math.round(scenDebtTrackers.reduce((s, t) => s + t.balance, 0));
  const existingDebtInterestSaved = Math.max(0, Math.round(bInterestCumulative - sInterestCumulative));
  const totalDebtAfterHorizon = cpHorizon.debtRemaining;

  // Risk assessment
  const riskIndicators: string[] = [];
  if (cashShortfallMonths > 0) {
    riskIndicators.push(
      `Cash & emergency reserves are exhausted for ${cashShortfallMonths} month(s), creating a peak shortfall of ${formatCurrency(peakCashShortfall, profile?.currency ?? 'INR')}.`
    );
  }
  if (runwayAfterMonths < 3 && emergencyFundBefore > 0) {
    riskIndicators.push(`Emergency runway drops below 3 months (${runwayBeforeMonths} → ${runwayAfterMonths} mos).`);
  } else if (emergencyFundBefore === 0 && (scenario.oneTimePurchaseAmount > 0 || cashShortfallMonths > 0)) {
    riskIndicators.push('No emergency buffer recorded; any negative cash month creates an immediate shortfall.');
  }
  if (newLoanMonthlyEmi > 0 && baseIncome > 0 && newLoanMonthlyEmi / baseIncome > 0.2) {
    riskIndicators.push(
      `New loan EMI consumes ${Math.round((newLoanMonthlyEmi / baseIncome) * 100)}% of monthly income (>20% guideline).`
    );
  }

  const riskLevel: WhatIfProjectionResult['riskLevel'] =
    cashShortfallMonths > 0 || runwayAfterMonths < 1.5
      ? 'high'
      : runwayAfterMonths < 3 || horizonNetImpact < -baseIncome * 2
        ? 'moderate'
        : 'low';

  // Evaluate EVERY active goal
  const activeGoals = goals.filter((g) => g.status !== 'completed');
  const perGoalMonthlyDelta = activeGoals.length > 0 ? Math.round(avgMonthlyDelta / activeGoals.length) : 0;
  const deficitMonthsPenalty = cashShortfallMonths;

  const goalImpacts: GoalImpactItem[] = goals.map((g) => {
    if (g.status === 'completed' || g.savedAmount >= g.targetAmount) {
      return {
        id: g.id,
        title: g.title,
        savedAmount: g.savedAmount,
        targetAmount: g.targetAmount,
        monthlyContributionBase: g.monthlyContribution,
        status: 'completed',
        originalTargetDate: formatDisplayDate(g.targetDate),
        originalMonthsLeft: 0,
        projectedCompletionDate: 'Completed',
        projectedMonthsLeft: 0,
        delayMonths: 0,
        additionalMonthlyNeeded: 0,
      };
    }

    const remaining = Math.max(0, g.targetAmount - g.savedAmount);
    const baseContrib = Math.max(500, g.monthlyContribution || 5000);
    const originalMonthsLeft = Math.max(1, Math.ceil(remaining / baseContrib));

    const reserveReplenishDrag =
      emergencyFundAfter < emergencyFundBefore
        ? Math.round((emergencyFundBefore - emergencyFundAfter) / Math.max(1, activeGoals.length))
        : 0;
    const adjustedContrib = Math.max(250, baseContrib + perGoalMonthlyDelta);
    const rawProjectedMonths =
      Math.max(1, Math.ceil((remaining + reserveReplenishDrag) / adjustedContrib)) + deficitMonthsPenalty;

    const delayMonths = rawProjectedMonths - originalMonthsLeft;
    const projectedDateIso = addMonthsToDateIso(scenario.startDate, rawProjectedMonths);
    const status: GoalImpactItem['status'] =
      delayMonths < 0
        ? 'accelerated'
        : delayMonths === 0
          ? 'achievable'
          : delayMonths <= 4
            ? 'delayed'
            : 'at_risk';

    const additionalMonthlyNeeded =
      delayMonths > 0 ? Math.max(0, Math.ceil(remaining / originalMonthsLeft - adjustedContrib)) : 0;

    return {
      id: g.id,
      title: g.title,
      savedAmount: g.savedAmount,
      targetAmount: g.targetAmount,
      monthlyContributionBase: baseContrib,
      status,
      originalTargetDate: formatDisplayDate(g.targetDate),
      originalMonthsLeft,
      projectedCompletionDate: formatDisplayDate(projectedDateIso),
      projectedMonthsLeft: rawProjectedMonths,
      delayMonths,
      additionalMonthlyNeeded,
    };
  });

  const primaryGoalImpact = goalImpacts.find((g) => g.status !== 'completed') ?? goalImpacts[0];
  const primaryGoalTitle = primaryGoalImpact?.title ?? 'Primary Goal';
  const originalGoalDateText = primaryGoalImpact?.originalTargetDate ?? 'No active goal set';
  const revisedGoalDateText = primaryGoalImpact?.projectedCompletionDate ?? 'Create a goal to measure acceleration';
  const goalMonthsSaved = primaryGoalImpact ? -primaryGoalImpact.delayMonths : 0;

  // Health Score Before vs After
  const healthScoreBefore = model.healthScore;
  const newSavingsRate = projectedIncome > 0 ? Math.round((projectedMonthlySavings / projectedIncome) * 100) : 0;
  const rentEventDelta = scenario.events
    .filter((e) => e.kind === 'expense_delta' && e.category === 'Rent & Bills')
    .reduce((s, e) => s + e.monthlyAmount, 0);
  const projectedFixedExpenses = Math.max(0, (profile?.fixedExpenses ?? 0) + rentEventDelta + newLoanMonthlyEmi);
  const projectedLiabilityCount = Math.max(
    0,
    (scenDebtTrackers.filter((d) => d.balance > 0).length) + newLoans.filter((l) => l.remainingPrincipal > 0).length
  );

  const projectedHealth = computeFinancialHealthScore({
    hasAnyFinancialData:
      projectedIncome > 0 ||
      projectedExpenses > 0 ||
      emergencyFundAfter > 0 ||
      totalDebtAfterHorizon > 0,
    monthlyIncome: projectedIncome,
    monthlyExpenses: projectedExpenses,
    fixedExpenses: projectedFixedExpenses,
    savingsRate: newSavingsRate,
    savingsTargetRate: profile?.savingsTargetRate ?? 25,
    emergencyFund: emergencyFundAfter,
    emergencyRunwayMonths: runwayAfterMonths,
    liabilities: totalDebtAfterHorizon,
    liabilityCount: projectedLiabilityCount,
    expenseDeltaPct: model.expenseDeltaPct,
    goals,
  });

  const healthScoreAfter = projectedHealth.total;
  const healthScoreDelta = healthScoreAfter - healthScoreBefore;

  // Consequences, Recommendations, Data Limitations, Explanation
  const currency = profile?.currency ?? 'INR';
  const consequences: string[] = [];
  if (monthlySavingsImpact !== 0) {
    consequences.push(
      monthlySavingsImpact > 0
        ? `Improves average monthly cash retention by +${formatCurrency(monthlySavingsImpact, currency)}/mo.`
        : `Reduces average monthly cash flow by ${formatCurrency(Math.abs(monthlySavingsImpact), currency)}/mo.`
    );
  }
  if (newLoanMonthlyEmi > 0) {
    consequences.push(
      `Adds a ${formatCurrency(newLoanMonthlyEmi, currency)}/mo loan EMI (${formatCurrency(newLoanTotalInterest, currency)} total interest over full tenure).`
    );
  }
  if (existingDebtInterestSaved > 0 || existingDebtPaidDownScenario > existingDebtPaidDownBaseline) {
    consequences.push(
      `Reduces existing debt by ${formatCurrency(existingDebtPaidDownScenario, currency)} over ${horizonMonths} months (saving ~${formatCurrency(existingDebtInterestSaved, currency)} in interest).`
    );
  }
  if (emergencyFundAfter !== emergencyFundBefore) {
    consequences.push(
      `Emergency liquidity shifts from ${formatCurrency(emergencyFundBefore, currency)} (${runwayBeforeMonths} mos) to ${formatCurrency(emergencyFundAfter, currency)} (${runwayAfterMonths} mos).`
    );
  }
  if (primaryGoalImpact && primaryGoalImpact.delayMonths !== 0) {
    consequences.push(
      primaryGoalImpact.delayMonths < 0
        ? `Accelerates "${primaryGoalTitle}" by ${Math.abs(primaryGoalImpact.delayMonths)} month(s).`
        : `Delays "${primaryGoalTitle}" by ${primaryGoalImpact.delayMonths} month(s).`
    );
  }
  if (healthScoreDelta !== 0) {
    consequences.push(
      `Financial Health Score moves from ${healthScoreBefore} to ${healthScoreAfter}/100 (${healthScoreDelta > 0 ? '+' : ''}${healthScoreDelta} pts).`
    );
  }

  const recommendations: string[] = [];
  if (cashShortfallMonths > 0) {
    recommendations.push(
      `Build an additional ${formatCurrency(peakCashShortfall, currency)} cash cushion beforehand or temporarily reduce discretionary expenses during shock months to prevent debt shortfalls.`
    );
  }
  if (newLoanMonthlyEmi > 0 && baseIncome > 0 && newLoanMonthlyEmi / baseIncome > 0.18) {
    recommendations.push(
      `Consider increasing the upfront down payment or extending tenure slightly so loan EMI stays under 18% of monthly income (${formatCurrency(Math.round(baseIncome * 0.18), currency)}/mo).`
    );
  }
  if (runwayAfterMonths < 3 && projectedMonthlySavings > 0) {
    recommendations.push(
      `Prioritize replenishing your emergency reserve toward 3 months (${formatCurrency(Math.round(newBurn * 3), currency)}) before locking cash into non-liquid goals.`
    );
  }
  if (existingDebtRemainingAfter > 0 && projectedMonthlySavings > 5000 && scenario.scenarioType !== 'debt_repayment') {
    recommendations.push(
      `Directing 30% of projected monthly surplus (${formatCurrency(Math.round(projectedMonthlySavings * 0.3), currency)}/mo) to your highest-APR debt further cuts interest costs.`
    );
  }
  if (sInvestmentBalance > 0) {
    recommendations.push(
      `Revisit hypothetical ${scenario.annualReturnRatePct}% return assumptions annually; market returns vary and are not guaranteed.`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      `Your cash flow and ${runwayAfterMonths}-month runway remain resilient under this scenario—consider locking the monthly surplus directly into "${primaryGoalTitle}".`
    );
  }

  const dataLimitations: string[] = [];
  if (baseIncome <= 0) {
    dataLimitations.push('Monthly income is currently ₹0 in your profile; income-linked impacts use ₹0 baseline.');
  }
  if (baseExpenses <= 0) {
    dataLimitations.push('Monthly expenses baseline is missing; expense percentages default to category estimates.');
  }
  if (emergencyFundBefore <= 0) {
    dataLimitations.push('Emergency fund balance is ₹0; runway protection cannot absorb temporary deficits.');
  }
  if (debts.length === 0 && model.liabilities > 0) {
    dataLimitations.push(
      `Liabilities (${formatCurrency(model.liabilities, currency)}) exist on your profile without itemized Debt Planner accounts; modeled at an estimated 11% APR.`
    );
  }

  const calculationExplanation = [
    `Baseline starts at ${formatCurrency(baseIncome, currency)}/mo income, ${formatCurrency(baseExpenses, currency)}/mo outflow, ${formatCurrency(emergencyFundBefore, currency)} emergency reserve, and ${formatCurrency(existingDebtTotal, currency)} existing debt.`,
    `Simulates ${scenario.events.length} scenario event(s) sequentially month-by-month across ${simMonths} months (checkpoints at 1, 3, 6, 12, 24 months and ${horizonMonths}-month horizon).`,
    newLoanPrincipal > 0
      ? `New loan amortization calculates fixed EMI using standard compound interest P·r·(1+r)^n / ((1+r)^n - 1).`
      : null,
    sInvestmentBalance > 0
      ? `Investment balance compounds monthly using your hypothetical ${scenario.annualReturnRatePct}% annual rate (not guaranteed).`
      : null,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    scenario,
    horizonMonths,
    baseIncome,
    baseExpenses,
    baseMonthlySavings,
    projectedIncome,
    projectedExpenses,
    projectedMonthlySavings,
    peakMonthlyExpense,
    lowestMonthlyIncome,
    monthlySavingsImpact,
    annualCashImpact,
    horizonNetImpact,
    totalAdditionalCostOrSavings: horizonNetImpact,
    projectedBalance6Mo: cp6.scenarioBalance,
    projectedBalance12Mo: cp12.scenarioBalance,
    projectedBalance24Mo: cp24.scenarioBalance,
    projectedBalanceHorizon: cpHorizon.scenarioBalance,
    baselineBalanceHorizon: cpHorizon.baselineBalance,
    projectedInvestmentValue: cpHorizon.investmentValue,
    emergencyFundBefore,
    emergencyFundMin,
    emergencyFundAfter,
    runwayBeforeMonths,
    runwayAfterMonths,
    cashShortfallMonths,
    peakCashShortfall,
    existingDebtTotal,
    existingDebtPaidDownBaseline,
    existingDebtPaidDownScenario,
    existingDebtRemainingAfter,
    existingDebtInterestSaved,
    newLoanPrincipal,
    newLoanMonthlyEmi,
    newLoanTotalInterest,
    totalDebtAfterHorizon,
    riskLevel,
    riskIndicators,
    healthScoreBefore,
    healthScoreAfter,
    healthScoreDelta,
    goalImpacts,
    primaryGoalTitle,
    originalGoalDateText,
    revisedGoalDateText,
    goalMonthsSaved,
    checkpoints,
    monthlySeries: monthlySeries.slice(0, Math.min(simMonths, Math.max(24, horizonMonths))),
    consequences,
    recommendations,
    calculationExplanation,
    dataLimitations,
  };
}

export function serializeScenarioForStorage(scenario: WhatIfStructuredScenario): string {
  try {
    const compact = {
      title: scenario.title,
      scenarioType: scenario.scenarioType,
      startDate: scenario.startDate,
      horizonMonths: scenario.horizonMonths,
      annualReturnRatePct: scenario.annualReturnRatePct,
      annualInflationRatePct: scenario.annualInflationRatePct,
      events: scenario.events.slice(0, 12),
      assumptionsUsed: scenario.assumptionsUsed.slice(0, 8),
      missingAssumptions: scenario.missingAssumptions.slice(0, 6),
      interpretationNote: scenario.interpretationNote.slice(0, 260),
    };
    const json = JSON.stringify(compact);
    return json.length <= 8000 ? json : JSON.stringify({ ...compact, events: compact.events.slice(0, 6), assumptionsUsed: [] }).slice(0, 8000);
  } catch {
    return '';
  }
}

export function deserializeSavedScenario(
  jsonStr: string | undefined,
  fallbackTitle: string,
  baseIncome: number
): WhatIfStructuredScenario | null {
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr) as Partial<WhatIfStructuredScenario>;
    return normalizeScenario({ ...parsed, title: parsed.title || fallbackTitle }, baseIncome);
  } catch {
    return null;
  }
}
