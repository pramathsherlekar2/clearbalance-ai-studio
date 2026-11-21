import {
  CurrencyCode,
  EXPENSE_CATEGORIES,
  MonthlyBudget,
  Transaction,
  TransactionCategory,
  UserProfile,
} from '../types/finance';
import { CATEGORY_COLORS, formatCurrency } from './formatters';

export type BudgetThresholdBracket = 'healthy' | 'approaching_75' | 'high_90' | 'exhausted_100' | 'overspent';
export type AlertThresholdLevel = '75' | '90' | '100' | 'gt100';

export interface BudgetAlertItem {
  key: string; // e.g. "2026-11:overall:90" or "2026-11:Food & Dining:gt100"
  period: string;
  scope: 'overall' | TransactionCategory;
  threshold: AlertThresholdLevel;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  utilizationPct: number;
  limitAmount: number;
  spentAmount: number;
}

export interface CategoryBudgetProgress {
  category: TransactionCategory;
  color: string;
  limitAmount: number;
  spentAmount: number;
  remainingAmount: number;
  utilizationPct: number;
  status: BudgetThresholdBracket;
  hasExplicitBudget: boolean;
}

export interface MonthlyBudgetSnapshot {
  period: string;
  periodLabel: string;
  budget: MonthlyBudget | null;
  baseLimit: number;
  carryForwardApplied: number;
  effectiveLimit: number;
  totalSpent: number;
  remainingBudget: number;
  utilizationPct: number;
  overallStatus: BudgetThresholdBracket;
  transactionCount: number;
  excludedTransactionCount: number;
  categoryProgress: CategoryBudgetProgress[];
  atRiskCategories: CategoryBudgetProgress[];
  allocatedCategoryTotal: number;
  alerts: BudgetAlertItem[];
}

export interface CategoryMonthDelta {
  category: TransactionCategory;
  currentSpent: number;
  previousSpent: number;
  delta: number;
  deltaPct: number | null;
}

export interface BudgetHistoryEntry {
  period: string;
  periodLabel: string;
  budgetId: string;
  baseLimit: number;
  carryForwardAmount: number;
  effectiveLimit: number;
  totalSpent: number;
  remainingOrOverspent: number; // positive = unused budget, negative = overspent
  utilizationPct: number;
  status: 'under_budget' | 'on_limit' | 'overspent';
  previousPeriod: string | null;
  previousPeriodSpent: number;
  monthOverMonthDelta: number | null;
  monthOverMonthDeltaPct: number | null;
  categoryChanges: CategoryMonthDelta[];
  summaryText: string;
}

export interface BudgetIntelligenceRecommendation {
  title: string;
  category: string;
  action: string;
  estimatedMonthlySavings: number;
}

export interface BudgetIntelligenceResult {
  source: 'gemini' | 'deterministic_fallback';
  summary: string;
  recommendations: BudgetIntelligenceRecommendation[];
  suggestedAllocations: Array<{ category: string; suggestedLimit: number; rationale: string }>;
  comparisonNotes: string[];
  disclaimer: string;
}

const EXCLUDED_BUDGET_CATEGORIES = new Set<TransactionCategory>([
  'Income',
  'Salary',
  'Transfers',
  'Investments',
]);

export function getBudgetDocId(period: string): string {
  return `budget_${period.replace(/[^0-9]/g, '_')}`;
}

export function isValidBudgetPeriod(period: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
}

export function getCurrentPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function getPreviousPeriod(period: string): string {
  if (!isValidBudgetPeriod(period)) return getCurrentPeriod();
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatPeriodLabel(period: string): string {
  if (!isValidBudgetPeriod(period)) return period;
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function isCountableBudgetExpense(tx: Transaction): boolean {
  if (!tx || tx.type !== 'expense') return false;
  if (!Number.isFinite(tx.amount) || tx.amount <= 0) return false;
  if (EXCLUDED_BUDGET_CATEGORIES.has(tx.category)) return false;
  return true;
}

export function getUniquePeriodTransactions(
  transactions: Transaction[],
  period: string
): Transaction[] {
  if (!isValidBudgetPeriod(period)) return [];
  const seen = new Set<string>();
  const out: Transaction[] = [];
  for (const tx of transactions) {
    if (!tx.date || !tx.date.startsWith(period)) continue;
    const key = tx.id || `${tx.date}|${tx.merchant}|${tx.amount}|${tx.category}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tx);
  }
  return out;
}

export function classifyUtilizationBracket(utilizationPct: number): BudgetThresholdBracket {
  if (utilizationPct > 100) return 'overspent';
  if (utilizationPct === 100) return 'exhausted_100';
  if (utilizationPct >= 90) return 'high_90';
  if (utilizationPct >= 75) return 'approaching_75';
  return 'healthy';
}

export function validateBudgetInput(params: {
  period: string;
  overallLimit: number;
  categoryLimits: Partial<Record<TransactionCategory, number>>;
  existingBudgets: MonthlyBudget[];
  editingBudgetId?: string | null;
}): { valid: boolean; error?: string; warning?: string } {
  const { period, overallLimit, categoryLimits, existingBudgets, editingBudgetId } = params;

  if (!isValidBudgetPeriod(period)) {
    return { valid: false, error: 'Please select a valid budget period in YYYY-MM format.' };
  }

  if (!Number.isFinite(overallLimit) || overallLimit <= 0 || overallLimit > 1_000_000_000) {
    return {
      valid: false,
      error: 'Overall monthly spending limit must be a positive number greater than 0.',
    };
  }

  let categorySum = 0;
  for (const [cat, rawVal] of Object.entries(categoryLimits)) {
    if (rawVal === undefined) continue;
    if (!Number.isFinite(rawVal) || rawVal < 0 || rawVal > 1_000_000_000) {
      return {
        valid: false,
        error: `Budget amount for ${cat} must be zero or a positive number.`,
      };
    }
    categorySum += rawVal;
  }

  const duplicate = existingBudgets.find(
    (b) => b.period === period && b.id !== editingBudgetId
  );
  if (duplicate) {
    return {
      valid: false,
      error: `A budget for ${formatPeriodLabel(period)} already exists. Edit the existing budget instead of creating a duplicate.`,
    };
  }

  const warning =
    categorySum > overallLimit
      ? `Category allocations total ${categorySum.toLocaleString()}, which exceeds your overall limit of ${overallLimit.toLocaleString()}.`
      : undefined;

  return { valid: true, warning };
}

export function computeUnusedBudgetFromPeriod(
  period: string,
  budgetsByPeriod: Map<string, MonthlyBudget>,
  transactions: Transaction[],
  visited: Set<string> = new Set()
): number {
  if (visited.has(period)) return 0;
  visited.add(period);
  const b = budgetsByPeriod.get(period);
  if (!b) return 0;

  let carry = 0;
  if (b.carryForwardEnabled) {
    const prev = getPreviousPeriod(period);
    carry = budgetsByPeriod.has(prev)
      ? computeUnusedBudgetFromPeriod(prev, budgetsByPeriod, transactions, visited)
      : Math.max(0, Number(b.carryForwardAmount) || 0);
  }

  const effectiveLimit = Math.max(0, b.overallLimit) + carry;
  const periodTxs = getUniquePeriodTransactions(transactions, period);
  const spent = periodTxs
    .filter(isCountableBudgetExpense)
    .reduce((sum, tx) => sum + tx.amount, 0);

  return Math.max(0, Math.round(effectiveLimit - spent));
}

export function computeCategorySpendingMap(
  transactions: Transaction[],
  period: string
): {
  byCategory: Map<TransactionCategory, number>;
  totalSpent: number;
  countedCount: number;
  excludedCount: number;
} {
  const periodTxs = getUniquePeriodTransactions(transactions, period);
  const byCategory = new Map<TransactionCategory, number>();
  for (const cat of EXPENSE_CATEGORIES) {
    byCategory.set(cat, 0);
  }

  let totalSpent = 0;
  let countedCount = 0;
  let excludedCount = 0;

  for (const tx of periodTxs) {
    if (!isCountableBudgetExpense(tx)) {
      excludedCount++;
      continue;
    }
    const targetCat: TransactionCategory = EXPENSE_CATEGORIES.includes(tx.category)
      ? tx.category
      : 'Other';
    byCategory.set(targetCat, (byCategory.get(targetCat) ?? 0) + tx.amount);
    totalSpent += tx.amount;
    countedCount++;
  }

  return { byCategory, totalSpent, countedCount, excludedCount };
}

function createAlertForScope(params: {
  period: string;
  scope: 'overall' | TransactionCategory;
  limitAmount: number;
  spentAmount: number;
  utilizationPct: number;
  currency: CurrencyCode;
}): BudgetAlertItem | null {
  const { period, scope, limitAmount, spentAmount, utilizationPct, currency } = params;
  if (limitAmount <= 0 || utilizationPct < 75) return null;

  const scopeLabel = scope === 'overall' ? 'Overall monthly budget' : `${scope} budget`;
  const spentStr = formatCurrency(spentAmount, currency);
  const limitStr = formatCurrency(limitAmount, currency);

  if (utilizationPct > 100) {
    const overStr = formatCurrency(spentAmount - limitAmount, currency);
    return {
      key: `${period}:${scope}:gt100`,
      period,
      scope,
      threshold: 'gt100',
      title: 'Overspending warning',
      message: `${scopeLabel} exceeded by ${overStr} (${spentStr} spent of ${limitStr}, ${utilizationPct}% used).`,
      severity: 'critical',
      utilizationPct,
      limitAmount,
      spentAmount,
    };
  }

  if (utilizationPct === 100) {
    return {
      key: `${period}:${scope}:100`,
      period,
      scope,
      threshold: '100',
      title: 'Budget exhausted',
      message: `${scopeLabel} has reached 100% (${spentStr} of ${limitStr}). Any further spending will exceed your limit.`,
      severity: 'critical',
      utilizationPct,
      limitAmount,
      spentAmount,
    };
  }

  if (utilizationPct >= 90) {
    return {
      key: `${period}:${scope}:90`,
      period,
      scope,
      threshold: '90',
      title: 'High spending alert',
      message: `${scopeLabel} is at ${utilizationPct}% (${spentStr} of ${limitStr}).`,
      severity: 'warning',
      utilizationPct,
      limitAmount,
      spentAmount,
    };
  }

  return {
    key: `${period}:${scope}:75`,
    period,
    scope,
    threshold: '75',
    title: 'Approaching budget limit',
    message: `${scopeLabel} has reached ${utilizationPct}% (${spentStr} of ${limitStr}).`,
    severity: 'info',
    utilizationPct,
    limitAmount,
    spentAmount,
  };
}

export function computeMonthlyBudgetSnapshot(params: {
  period: string;
  budgets: MonthlyBudget[];
  transactions: Transaction[];
  currency?: CurrencyCode;
}): MonthlyBudgetSnapshot {
  const { period, budgets, transactions, currency = 'INR' } = params;
  const budgetsByPeriod = new Map<string, MonthlyBudget>();
  for (const b of budgets) {
    budgetsByPeriod.set(b.period, b);
  }

  const budget = budgetsByPeriod.get(period) ?? null;
  const prevPeriod = getPreviousPeriod(period);
  const carryForwardApplied =
    budget && budget.carryForwardEnabled
      ? budgetsByPeriod.has(prevPeriod)
        ? computeUnusedBudgetFromPeriod(prevPeriod, budgetsByPeriod, transactions)
        : Math.max(0, Math.round(Number(budget.carryForwardAmount) || 0))
      : 0;

  const baseLimit = budget ? Math.max(0, budget.overallLimit) : 0;
  const effectiveLimit = baseLimit + carryForwardApplied;

  const { byCategory, totalSpent, countedCount, excludedCount } = computeCategorySpendingMap(
    transactions,
    period
  );

  const remainingBudget = effectiveLimit - totalSpent;
  const utilizationPct =
    effectiveLimit > 0 ? Math.round((totalSpent / effectiveLimit) * 100) : 0;
  const overallStatus: BudgetThresholdBracket =
    effectiveLimit > 0 ? classifyUtilizationBracket(utilizationPct) : 'healthy';

  let allocatedCategoryTotal = 0;
  const categoryProgress: CategoryBudgetProgress[] = EXPENSE_CATEGORIES.map((category) => {
    const rawLimit = budget?.categoryLimits?.[category];
    const limitAmount = typeof rawLimit === 'number' && rawLimit > 0 ? rawLimit : 0;
    allocatedCategoryTotal += limitAmount;
    const spentAmount = byCategory.get(category) ?? 0;
    const remainingAmount = limitAmount > 0 ? limitAmount - spentAmount : 0;
    const catPct = limitAmount > 0 ? Math.round((spentAmount / limitAmount) * 100) : 0;
    const status: BudgetThresholdBracket =
      limitAmount > 0 ? classifyUtilizationBracket(catPct) : 'healthy';

    return {
      category,
      color: CATEGORY_COLORS[category] || '#87A96B',
      limitAmount,
      spentAmount,
      remainingAmount,
      utilizationPct: catPct,
      status,
      hasExplicitBudget: limitAmount > 0,
    };
  }).sort((a, b) => {
    // Prioritize budgeted categories & highest utilization/spend
    if (a.hasExplicitBudget !== b.hasExplicitBudget) {
      return a.hasExplicitBudget ? -1 : 1;
    }
    if (b.utilizationPct !== a.utilizationPct) {
      return b.utilizationPct - a.utilizationPct;
    }
    return b.spentAmount - a.spentAmount;
  });

  const atRiskCategories = categoryProgress.filter(
    (c) => c.hasExplicitBudget && c.utilizationPct >= 75
  );

  const alerts: BudgetAlertItem[] = [];
  if (budget && effectiveLimit > 0) {
    const overallAlert = createAlertForScope({
      period,
      scope: 'overall',
      limitAmount: effectiveLimit,
      spentAmount: totalSpent,
      utilizationPct,
      currency,
    });
    if (overallAlert) alerts.push(overallAlert);

    for (const cat of categoryProgress) {
      if (!cat.hasExplicitBudget) continue;
      const catAlert = createAlertForScope({
        period,
        scope: cat.category,
        limitAmount: cat.limitAmount,
        spentAmount: cat.spentAmount,
        utilizationPct: cat.utilizationPct,
        currency,
      });
      if (catAlert) alerts.push(catAlert);
    }
  }

  return {
    period,
    periodLabel: formatPeriodLabel(period),
    budget,
    baseLimit,
    carryForwardApplied,
    effectiveLimit,
    totalSpent,
    remainingBudget,
    utilizationPct,
    overallStatus,
    transactionCount: countedCount,
    excludedTransactionCount: excludedCount,
    categoryProgress,
    atRiskCategories,
    allocatedCategoryTotal,
    alerts,
  };
}

export function deduplicateNewAlerts(
  alerts: BudgetAlertItem[],
  alreadyTriggeredKeys: string[]
): {
  newAlerts: BudgetAlertItem[];
  nextTriggeredKeys: string[];
} {
  const known = new Set(alreadyTriggeredKeys);
  const newAlerts: BudgetAlertItem[] = [];

  for (const alert of alerts) {
    if (!known.has(alert.key)) {
      known.add(alert.key);
      newAlerts.push(alert);
    }
  }

  return {
    newAlerts,
    nextTriggeredKeys: Array.from(known).slice(-100),
  };
}

export function computeBudgetHistory(
  budgets: MonthlyBudget[],
  transactions: Transaction[],
  currency: CurrencyCode = 'INR'
): BudgetHistoryEntry[] {
  if (budgets.length === 0) return [];

  const sortedAsc = [...budgets].sort((a, b) => a.period.localeCompare(b.period));
  const budgetsByPeriod = new Map<string, MonthlyBudget>();
  for (const b of sortedAsc) {
    budgetsByPeriod.set(b.period, b);
  }

  const entries: BudgetHistoryEntry[] = sortedAsc.map((b) => {
    const prevPeriod = getPreviousPeriod(b.period);
    const carryForwardAmount = b.carryForwardEnabled
      ? budgetsByPeriod.has(prevPeriod)
        ? computeUnusedBudgetFromPeriod(prevPeriod, budgetsByPeriod, transactions)
        : Math.max(0, Math.round(Number(b.carryForwardAmount) || 0))
      : 0;

    const effectiveLimit = Math.max(0, b.overallLimit) + carryForwardAmount;
    const currentSpend = computeCategorySpendingMap(transactions, b.period);
    const prevSpend = computeCategorySpendingMap(transactions, prevPeriod);

    const hasPrevData = prevSpend.countedCount > 0 || budgetsByPeriod.has(prevPeriod);
    const monthOverMonthDelta = hasPrevData
      ? currentSpend.totalSpent - prevSpend.totalSpent
      : null;
    const monthOverMonthDeltaPct =
      hasPrevData && prevSpend.totalSpent > 0
        ? Math.round(((currentSpend.totalSpent - prevSpend.totalSpent) / prevSpend.totalSpent) * 100)
        : null;

    const remainingOrOverspent = effectiveLimit - currentSpend.totalSpent;
    const utilizationPct =
      effectiveLimit > 0 ? Math.round((currentSpend.totalSpent / effectiveLimit) * 100) : 0;

    const status: BudgetHistoryEntry['status'] =
      utilizationPct > 100
        ? 'overspent'
        : utilizationPct === 100
          ? 'on_limit'
          : 'under_budget';

    const categoryChanges: CategoryMonthDelta[] = EXPENSE_CATEGORIES.map((category) => {
      const cur = currentSpend.byCategory.get(category) ?? 0;
      const prev = prevSpend.byCategory.get(category) ?? 0;
      const delta = cur - prev;
      const deltaPct = prev > 0 ? Math.round((delta / prev) * 100) : null;
      return {
        category,
        currentSpent: cur,
        previousSpent: prev,
        delta,
        deltaPct,
      };
    })
      .filter((c) => c.currentSpent > 0 || c.previousSpent > 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

    const label = formatPeriodLabel(b.period);
    let summaryText = '';
    if (currentSpend.countedCount === 0) {
      summaryText = `Budget of ${formatCurrency(effectiveLimit, currency)} set for ${label}; no expense transactions recorded in this period yet.`;
    } else if (remainingOrOverspent >= 0) {
      summaryText = `Stayed under budget in ${label} with ${formatCurrency(remainingOrOverspent, currency)} unused (${utilizationPct}% of ${formatCurrency(effectiveLimit, currency)} used).`;
    } else {
      summaryText = `Overspent by ${formatCurrency(Math.abs(remainingOrOverspent), currency)} in ${label} (${utilizationPct}% of ${formatCurrency(effectiveLimit, currency)} budget).`;
    }

    return {
      period: b.period,
      periodLabel: label,
      budgetId: b.id,
      baseLimit: b.overallLimit,
      carryForwardAmount,
      effectiveLimit,
      totalSpent: currentSpend.totalSpent,
      remainingOrOverspent,
      utilizationPct,
      status,
      previousPeriod: hasPrevData ? prevPeriod : null,
      previousPeriodSpent: prevSpend.totalSpent,
      monthOverMonthDelta,
      monthOverMonthDeltaPct,
      categoryChanges,
      summaryText,
    };
  });

  return entries.reverse();
}

export function buildDeterministicBudgetAdvice(params: {
  snapshot: MonthlyBudgetSnapshot;
  historyEntry: BudgetHistoryEntry | null;
  profile: UserProfile | null;
}): BudgetIntelligenceResult {
  const { snapshot, historyEntry, profile } = params;
  const currency = profile?.currency ?? 'INR';
  const monthlyIncome = profile?.monthlyIncome ?? 0;
  const recommendations: BudgetIntelligenceRecommendation[] = [];
  const suggestedAllocations: Array<{ category: string; suggestedLimit: number; rationale: string }> = [];
  const comparisonNotes: string[] = [];

  if (snapshot.transactionCount === 0) {
    const safeCap = monthlyIncome > 0 ? Math.round(monthlyIncome * 0.7) : snapshot.effectiveLimit;
    return {
      source: 'deterministic_fallback',
      summary: `No recorded expense transactions exist for ${snapshot.periodLabel} yet, so actual spending is ${formatCurrency(0, currency)}. Add transactions to activate live variance coaching.`,
      recommendations: [
        {
          title: 'Set category guardrails before spending begins',
          category: 'Overall',
          action:
            monthlyIncome > 0
              ? `Keep total planned monthly spending within ${formatCurrency(safeCap, currency)} (70% of your ${formatCurrency(monthlyIncome, currency)} monthly income) to protect a 30% savings rate.`
              : 'Allocate explicit category limits for Food & Dining, Rent & Bills, Shopping, and Travel so real-time alerts trigger early.',
          estimatedMonthlySavings: monthlyIncome > 0 ? Math.round(monthlyIncome * 0.1) : 0,
        },
      ],
      suggestedAllocations: [],
      comparisonNotes: ['Recorded spending for this period is currently 0 across all categories.'],
      disclaimer:
        'Deterministic fallback analysis based strictly on your persisted profile and budget rules. No simulated transactions were invented.',
    };
  }

  // Evaluate overspent or approaching categories
  const pressured = snapshot.categoryProgress
    .filter((c) => c.hasExplicitBudget && c.utilizationPct >= 75)
    .slice(0, 3);

  for (const cat of pressured) {
    const suggestedTrim = Math.max(
      100,
      cat.spentAmount > cat.limitAmount
        ? Math.round(cat.spentAmount - cat.limitAmount)
        : Math.round(cat.spentAmount * 0.15)
    );
    recommendations.push({
      title:
        cat.utilizationPct > 100
          ? `Rebalance ${cat.category} overspend`
          : `Slow ${cat.category} pace (${cat.utilizationPct}% used)`,
      category: cat.category,
      action:
        cat.utilizationPct > 100
          ? `${cat.category} is ${formatCurrency(cat.spentAmount - cat.limitAmount, currency)} over its ${formatCurrency(cat.limitAmount, currency)} cap. Pause discretionary purchases in this category or reallocate from an under-utilized category.`
          : `${cat.category} has ${formatCurrency(cat.remainingAmount, currency)} remaining out of ${formatCurrency(cat.limitAmount, currency)}. Pacing remaining weekly spend will avoid breaching 100%.`,
      estimatedMonthlySavings: suggestedTrim,
    });
  }

  // Unbudgeted high-spend categories
  const unbudgetedTop = snapshot.categoryProgress
    .filter((c) => !c.hasExplicitBudget && c.spentAmount > 0)
    .slice(0, 3);

  for (const cat of unbudgetedTop) {
    const suggestedLimit = Math.max(500, Math.round((cat.spentAmount * 0.9) / 100) * 100);
    suggestedAllocations.push({
      category: cat.category,
      suggestedLimit,
      rationale: `Recorded ${formatCurrency(cat.spentAmount, currency)} in ${snapshot.periodLabel} without an explicit category cap.`,
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      title: 'Maintain current spending pace',
      category: 'Overall',
      action: `You have spent ${formatCurrency(snapshot.totalSpent, currency)} (${snapshot.utilizationPct}%) of your ${formatCurrency(snapshot.effectiveLimit, currency)} effective budget. Direct any unspent surplus toward your savings goals at month-end.`,
      estimatedMonthlySavings: Math.max(0, Math.round(snapshot.remainingBudget * 0.25)),
    });
  }

  if (historyEntry?.monthOverMonthDelta !== null && historyEntry?.monthOverMonthDelta !== undefined) {
    const dir = historyEntry.monthOverMonthDelta >= 0 ? 'up' : 'down';
    comparisonNotes.push(
      `Total spending is ${dir} ${formatCurrency(Math.abs(historyEntry.monthOverMonthDelta), currency)}${
        historyEntry.monthOverMonthDeltaPct !== null
          ? ` (${Math.abs(historyEntry.monthOverMonthDeltaPct)}%)`
          : ''
      } compared to ${formatPeriodLabel(historyEntry.previousPeriod || '')}.`
    );
    const biggestMover = historyEntry.categoryChanges[0];
    if (biggestMover && biggestMover.delta !== 0) {
      comparisonNotes.push(
        `Largest category shift: ${biggestMover.category} changed by ${biggestMover.delta > 0 ? '+' : '-'}${formatCurrency(Math.abs(biggestMover.delta), currency)}.`
      );
    }
  } else {
    comparisonNotes.push(
      `Recorded spending in ${snapshot.periodLabel} totals ${formatCurrency(snapshot.totalSpent, currency)} across ${snapshot.transactionCount} expense transaction(s).`
    );
  }

  return {
    source: 'deterministic_fallback',
    summary:
      snapshot.remainingBudget >= 0
        ? `You have ${formatCurrency(snapshot.remainingBudget, currency)} remaining (${100 - snapshot.utilizationPct}% buffer) in your ${snapshot.periodLabel} budget.`
        : `You are currently ${formatCurrency(Math.abs(snapshot.remainingBudget), currency)} above your ${snapshot.periodLabel} budget.`,
    recommendations,
    suggestedAllocations,
    comparisonNotes,
    disclaimer:
      'Deterministic fallback guidance computed locally from your verified transaction ledger and budget limits.',
  };
}
