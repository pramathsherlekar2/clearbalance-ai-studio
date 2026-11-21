import {
  CurrencyCode,
  DebtAccount,
  EXPENSE_CATEGORIES,
  FinancialGoal,
  RecurringPayment,
  Transaction,
  TransactionCategory,
  UserProfile,
} from '../types/finance';

const CURRENCY_LOCALE: Record<CurrencyCode, { locale: string; symbol: string }> = {
  INR: { locale: 'en-IN', symbol: '₹' },
  USD: { locale: 'en-US', symbol: '$' },
  EUR: { locale: 'de-DE', symbol: '€' },
  GBP: { locale: 'en-GB', symbol: '£' },
};

export function getCurrencySymbol(currency: CurrencyCode = 'INR'): string {
  return CURRENCY_LOCALE[currency]?.symbol ?? '₹';
}

export function formatNumberLocale(amount: number, currency: CurrencyCode = 'INR'): string {
  const cfg = CURRENCY_LOCALE[currency] ?? CURRENCY_LOCALE.INR;
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat(cfg.locale, {
    maximumFractionDigits: 0,
  }).format(Math.round(safe));
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'INR'): string {
  const cfg = CURRENCY_LOCALE[currency] ?? CURRENCY_LOCALE.INR;
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat(cfg.locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(Math.round(safe));
}

export function formatCompactCurrency(amount: number, currency: CurrencyCode = 'INR'): string {
  const symbol = getCurrencySymbol(currency);
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${symbol}${Math.round(abs / 1_000)}K`;
  return `${sign}${symbol}${Math.round(abs)}`;
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function getGreetingPrefix(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export const CATEGORY_COLORS: Record<TransactionCategory, string> = {
  'Food & Dining': '#5A3E2B',
  'Rent & Bills': '#87A96B',
  Housing: '#6B8E55',
  Utilities: '#8EA885',
  Transportation: '#5C7B88',
  Healthcare: '#9B6A6C',
  Education: '#7C6C8E',
  Entertainment: '#C48B45',
  Shopping: '#D5851F',
  Travel: '#6D8C7A',
  Subscriptions: '#B87A4B',
  Transfers: '#9A8C7D',
  Salary: '#6E8F53',
  Income: '#5A7B41',
  Investments: '#9E825C',
  Other: '#B6A894',
};

export interface CategoryBreakdownItem {
  category: TransactionCategory;
  amount: number;
  percentage: number;
  color: string;
}

export interface ForecastPoint {
  dateLabel: string;
  isoDate: string;
  projectedBalance: number;
  expectedExpenses: number;
}

export interface MonthlyTrendPoint {
  monthKey: string;
  monthLabel: string;
  income: number;
  expenses: number;
}

export interface UpcomingCommitmentItem {
  id: string;
  name: string;
  kind: RecurringPayment['kind'];
  amount: number;
  nextDate: string;
  daysUntilDue: number;
  frequency: RecurringPayment['frequency'];
}

export interface HealthScoreBreakdown {
  total: number;
  savingsPts: number;
  runwayPts: number;
  debtPts: number;
  fixedCostPts: number;
  goalStabilityPts: number;
  incomeStabilityPts: number;
  dataQualityPts: number;
  debtToAnnualIncomePct: number;
  fixedExpenseRatioPct: number;
  incomeStabilityRatioPct: number;
  dataQualityPct: number;
}

export interface ComputedFinancialModel {
  totalBalance: number;
  netWorth: number;
  liabilities: number;
  liabilityCount: number;
  debtToIncomePct: number;
  balanceDeltaPct: number;
  monthlyIncome: number;
  expectedMonthlySalary: number;
  actualRecordedIncome: number;
  monthlyExpenses: number;
  previousMonthExpenses: number;
  expenseDeltaPct: number;
  safeToSpend: number;
  dailySafeAllowance: number;
  savingsRate: number;
  healthScore: number;
  healthBreakdown: HealthScoreBreakdown;
  healthStatus: 'Strong' | 'Good' | 'Building' | 'Needs Focus';
  healthExplanation: string;
  emergencyRunwayMonths: number;
  monthlyRecurringTotal: number;
  monthlySubscriptionTotal: number;
  categoryBreakdown: CategoryBreakdownItem[];
  totalCategorizedSpend: number;
  cashFlowForecast: ForecastPoint[];
  monthlyTrend: MonthlyTrendPoint[];
  upcomingCommitments: UpcomingCommitmentItem[];
  smartInsight: string;
  topExpenseCategory: CategoryBreakdownItem | null;
  activeGoalsCount: number;
  activeRecurringCount: number;
  activeMonthLabel: string;
}

/**
 * Centralized deterministic 7-Factor Financial Health Score calculation (0-100).
 * Factors:
 *  - Savings Rate (25 pts)
 *  - Emergency Fund Runway (20 pts)
 *  - Debt & Liabilities Burden (20 pts)
 *  - Fixed Expense Discipline (10 pts)
 *  - Goal Progress & Expense Stability (10 pts)
 *  - Income Stability (8 pts)
 *  - Financial Data Quality (7 pts)
 */
export function computeFinancialHealthScore(params: {
  hasAnyFinancialData: boolean;
  monthlyIncome: number;
  monthlyExpenses: number;
  fixedExpenses: number;
  savingsRate: number;
  savingsTargetRate: number;
  emergencyFund: number;
  emergencyRunwayMonths: number;
  liabilities: number;
  liabilityCount: number;
  expenseDeltaPct: number;
  goals: FinancialGoal[];
  incomeStabilityScore?: number;
  dataQualityScore?: number;
}): HealthScoreBreakdown {
  const {
    hasAnyFinancialData,
    monthlyIncome,
    fixedExpenses,
    savingsRate,
    savingsTargetRate,
    emergencyFund,
    emergencyRunwayMonths,
    liabilities,
    liabilityCount,
    expenseDeltaPct,
    goals,
    incomeStabilityScore,
    dataQualityScore,
  } = params;

  if (!hasAnyFinancialData) {
    return {
      total: 0,
      savingsPts: 0,
      runwayPts: 0,
      debtPts: 0,
      fixedCostPts: 0,
      goalStabilityPts: 0,
      incomeStabilityPts: 0,
      dataQualityPts: 0,
      debtToAnnualIncomePct: 0,
      fixedExpenseRatioPct: 0,
      incomeStabilityRatioPct: 0,
      dataQualityPct: 0,
    };
  }

  // 1. Savings Rate (25 pts)
  const effectiveTarget = Math.max(20, savingsTargetRate || 25);
  const savingsPts = Number(
    Math.min(25, Math.max(0, (Math.max(0, savingsRate) / effectiveTarget) * 25)).toFixed(1)
  );

  // 2. Emergency Fund Runway (20 pts — 6 months = full score)
  const runwayPts = Number(
    Math.min(20, Math.max(0, (emergencyRunwayMonths / 6) * 20)).toFixed(1)
  );

  // 3. Debt & Liabilities Ratio (20 pts)
  const annualIncome = monthlyIncome > 0 ? monthlyIncome * 12 : 0;
  const referenceBase = annualIncome > 0 ? annualIncome : Math.max(emergencyFund, 100000);
  const debtRatio = liabilities > 0 ? liabilities / Math.max(1, referenceBase) : 0;
  const debtToAnnualIncomePct = Math.round(debtRatio * 100);
  let debtPts = 20;
  if (liabilities > 0) {
    const baseDebtPts = Math.max(0, 20 * (1 - Math.min(1.8, debtRatio) / 1.8));
    const countPenalty = liabilityCount > 1 ? Math.min(2, (liabilityCount - 1) * 0.5) : 0;
    debtPts = Number(Math.max(0, baseDebtPts - countPenalty).toFixed(1));
  }

  // 4. Fixed Expense Discipline (10 pts — <= 40% of income = full 10 pts)
  const fixedExpenseRatioPct =
    monthlyIncome > 0 ? Math.round((fixedExpenses / monthlyIncome) * 100) : fixedExpenses > 0 ? 80 : 0;
  let fixedCostPts = 10;
  if (monthlyIncome > 0) {
    const ratio = fixedExpenses / monthlyIncome;
    if (ratio <= 0.4) {
      fixedCostPts = 10;
    } else if (ratio >= 0.85) {
      fixedCostPts = 1;
    } else {
      fixedCostPts = Number((10 - ((ratio - 0.4) / 0.45) * 9).toFixed(1));
    }
  } else if (fixedExpenses > 0) {
    fixedCostPts = 3;
  }

  // 5. Goal Progress (6 pts) + Expense Stability (4 pts) = 10 pts
  const goalCompletionAvg =
    goals.length > 0
      ? goals.reduce((s, g) => s + Math.min(1, g.savedAmount / Math.max(1, g.targetAmount)), 0) / goals.length
      : 0.45;
  const goalPts = goalCompletionAvg * 6;
  const stabilityPts =
    expenseDeltaPct <= 5 ? 4 : Math.max(0.5, 4 - (expenseDeltaPct - 5) * 0.2);
  const goalStabilityPts = Number((goalPts + stabilityPts).toFixed(1));

  // 6. Income Stability (8 pts)
  const resolvedIncomeRatio =
    incomeStabilityScore !== undefined ? Math.min(100, Math.max(0, Math.round(incomeStabilityScore))) : 56;
  const incomeStabilityPts =
    incomeStabilityScore !== undefined
      ? Number(((resolvedIncomeRatio / 100) * 8).toFixed(1))
      : 4.5;

  // 7. Financial Data Quality (7 pts)
  const resolvedQualityRatio =
    dataQualityScore !== undefined ? Math.min(100, Math.max(0, Math.round(dataQualityScore))) : 57;
  const dataQualityPts =
    dataQualityScore !== undefined
      ? Number(((resolvedQualityRatio / 100) * 7).toFixed(1))
      : 4.0;

  const total = Math.min(
    100,
    Math.max(
      0,
      Math.round(
        savingsPts +
          runwayPts +
          debtPts +
          fixedCostPts +
          goalStabilityPts +
          incomeStabilityPts +
          dataQualityPts
      )
    )
  );

  return {
    total,
    savingsPts,
    runwayPts,
    debtPts,
    fixedCostPts,
    goalStabilityPts,
    incomeStabilityPts,
    dataQualityPts,
    debtToAnnualIncomePct,
    fixedExpenseRatioPct,
    incomeStabilityRatioPct: resolvedIncomeRatio,
    dataQualityPct: resolvedQualityRatio,
  };
}

export function computeFinancialModel(
  profile: UserProfile | null,
  transactions: Transaction[],
  recurring: RecurringPayment[],
  goals: FinancialGoal[],
  timeframe: 'this_month' | 'last_month' | 'all_time' = 'this_month'
): ComputedFinancialModel {
  const now = new Date();
  const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const txThisMonth = transactions.filter((t) => t.date.startsWith(currentMonthPrefix));
  const txLastMonth = transactions.filter((t) => t.date.startsWith(prevMonthPrefix));

  let activeMonthKey = currentMonthPrefix;
  let activeMonthTxs = txThisMonth;
  let comparisonMonthTxs = txLastMonth;

  if (txThisMonth.length === 0 && transactions.length > 0) {
    const months = Array.from(new Set(transactions.map((t) => t.date.slice(0, 7)))).sort().reverse();
    const latestMonth = months[0];
    const priorMonth = months[1];
    activeMonthKey = latestMonth;
    activeMonthTxs = transactions.filter((t) => t.date.startsWith(latestMonth));
    comparisonMonthTxs = priorMonth ? transactions.filter((t) => t.date.startsWith(priorMonth)) : [];
  }

  const activeMonthDate = new Date(`${activeMonthKey}-01T00:00:00`);
  const activeMonthLabel = Number.isNaN(activeMonthDate.getTime())
    ? 'This Month'
    : activeMonthDate.toLocaleDateString('en-US', { month: 'long' });

  // Separate expected salary (profile / recurring income) from actual historical bank credit txs
  const actualRecordedIncome = activeMonthTxs
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const nonSalaryIncomeTx = activeMonthTxs
    .filter((t) => t.type === 'income' && t.category !== 'Salary')
    .reduce((sum, t) => sum + t.amount, 0);

  const recurringIncomeSum = recurring
    .filter((r) => r.kind === 'income' && r.status !== 'Paused')
    .reduce((sum, r) => sum + r.amount, 0);

  const expectedMonthlySalary =
    (profile?.monthlyIncome ?? 0) > 0 ? profile!.monthlyIncome : recurringIncomeSum;

  const monthlyIncome =
    expectedMonthlySalary > 0
      ? expectedMonthlySalary + nonSalaryIncomeTx
      : actualRecordedIncome;

  const monthlyExpenses = activeMonthTxs
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const previousMonthExpenses = comparisonMonthTxs
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const expenseDeltaPct =
    previousMonthExpenses > 0
      ? Number((((monthlyExpenses - previousMonthExpenses) / previousMonthExpenses) * 100).toFixed(1))
      : 0;

  const allTimeIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const allTimeExpenses = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const goalSavingsTotal = goals.reduce((sum, g) => sum + g.savedAmount, 0);
  const emergencyFund = profile?.emergencyFund ?? 0;
  const liabilities = profile?.liabilities ?? 0;
  const liabilityCount =
    profile?.liabilityCount !== undefined
      ? profile.liabilityCount
      : liabilities > 0
        ? 1
        : 0;

  // Liquid Total Balance vs Net Worth (after subtracting liabilities)
  const totalBalance = Math.max(
    0,
    Math.round(
      emergencyFund +
        Math.max(0, allTimeIncome - allTimeExpenses) +
        (transactions.length === 0 ? 0 : goalSavingsTotal * 0.25)
    )
  );
  const netWorth = Math.round(totalBalance - liabilities);

  const netCash = monthlyIncome - monthlyExpenses;
  const savingsRate = monthlyIncome > 0 ? Math.round((netCash / monthlyIncome) * 100) : 0;

  // Recurring obligations strictly exclude expected 'income' records and paused/cancelled/incorrect items
  const activeRecurringObligations = recurring.filter(
    (r) => (r.status === 'Active' || r.status === 'Fixed') && r.kind !== 'income'
  );
  const monthlyRecurringTotal = activeRecurringObligations.reduce((sum, r) => {
    if (r.frequency === 'Yearly') return sum + r.amount / 12;
    if (r.frequency === 'Quarterly') return sum + r.amount / 3;
    return sum + r.amount;
  }, 0);

  const monthlySubscriptionTotal = activeRecurringObligations
    .filter((r) => r.kind === 'subscription')
    .reduce((sum, r) => {
      if (r.frequency === 'Yearly') return sum + r.amount / 12;
      if (r.frequency === 'Quarterly') return sum + r.amount / 3;
      return sum + r.amount;
    }, 0);

  const fixedBaseline = profile?.fixedExpenses ?? 0;
  const upcomingCommitmentsBudget = Math.max(0, monthlyRecurringTotal - monthlyExpenses * 0.25);
  const safeToSpend = Math.max(
    0,
    Math.round(monthlyIncome - monthlyExpenses - Math.min(upcomingCommitmentsBudget, fixedBaseline * 0.2))
  );

  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const remainingDays = Math.max(1, daysInMonth - now.getDate() + 1);
  const dailySafeAllowance = Math.round(safeToSpend / remainingDays);

  const monthlyBurn = monthlyExpenses > 0 ? monthlyExpenses : fixedBaseline;
  const emergencyRunwayMonths =
    monthlyBurn > 0 ? Number((emergencyFund / monthlyBurn).toFixed(1)) : emergencyFund > 0 ? 12 : 0;

  const hasAnyFinancialData =
    monthlyIncome > 0 || transactions.length > 0 || emergencyFund > 0 || liabilities > 0 || fixedBaseline > 0;

  // Compute recorded income stability & ledger data quality for the 7-factor score
  const recordedIncomeBuckets = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.type === 'income' && !tx.excludeFromIncome && /^\d{4}-\d{2}/.test(tx.date)) {
      const ym = tx.date.slice(0, 7);
      recordedIncomeBuckets.set(ym, (recordedIncomeBuckets.get(ym) ?? 0) + tx.amount);
    }
  }
  const incAmounts = Array.from(recordedIncomeBuckets.values());
  let incomeStabilityScore: number | undefined;
  if (incAmounts.length >= 2) {
    const meanInc = incAmounts.reduce((s, v) => s + v, 0) / incAmounts.length;
    if (meanInc > 0) {
      const variance =
        incAmounts.reduce((s, v) => s + Math.pow(v - meanInc, 2), 0) / (incAmounts.length - 1);
      const cvPct = (Math.sqrt(variance) / meanInc) * 100;
      incomeStabilityScore = Math.max(10, Math.min(100, Math.round(100 - Math.min(90, (cvPct / 75) * 90))));
    }
  }
  const completenessMetrics = computeDataCompletenessMetrics(profile, transactions, recurring, goals);

  const healthBreakdown = computeFinancialHealthScore({
    hasAnyFinancialData,
    monthlyIncome,
    monthlyExpenses,
    fixedExpenses: fixedBaseline,
    savingsRate,
    savingsTargetRate: profile?.savingsTargetRate ?? 25,
    emergencyFund,
    emergencyRunwayMonths,
    liabilities,
    liabilityCount,
    expenseDeltaPct,
    goals,
    incomeStabilityScore,
    dataQualityScore: hasAnyFinancialData ? completenessMetrics.completenessScore : undefined,
  });

  const healthScore = healthBreakdown.total;
  const debtToIncomePct = healthBreakdown.debtToAnnualIncomePct;

  const healthStatus: ComputedFinancialModel['healthStatus'] =
    healthScore >= 82
      ? 'Strong'
      : healthScore >= 65
        ? 'Good'
        : healthScore >= 40
          ? 'Building'
          : 'Needs Focus';

  const healthExplanation = !hasAnyFinancialData
    ? 'Add your financial profile and transactions to activate your live score.'
    : liabilities > monthlyIncome * 6 && monthlyIncome > 0
      ? `Your debt-to-annual-income ratio (${debtToIncomePct}%) weighs on your score. Reducing liabilities will lift it.`
      : healthScore >= 75
        ? 'Your financial health is strong. Keep building your emergency fund and maintaining spending discipline.'
        : healthScore >= 55
          ? 'Steady progress. Trimming discretionary drift and liabilities will boost your score.'
          : 'Focus on building a 3-month emergency cushion and reducing debt or recurring outflows.';

  // Category Breakdown for selected timeframe
  const timeframeTxs =
    timeframe === 'last_month'
      ? comparisonMonthTxs
      : timeframe === 'all_time'
        ? transactions
        : activeMonthTxs;

  const expenseTxs = timeframeTxs.filter((t) => t.type === 'expense');
  const totalCategorizedSpend = expenseTxs.reduce((s, t) => s + t.amount, 0);

  const byCat = new Map<TransactionCategory, number>();
  for (const cat of EXPENSE_CATEGORIES) {
    byCat.set(cat, 0);
  }
  for (const t of expenseTxs) {
    const cat: TransactionCategory = EXPENSE_CATEGORIES.includes(t.category) ? t.category : 'Other';
    byCat.set(cat, (byCat.get(cat) ?? 0) + t.amount);
  }

  const categoryBreakdown: CategoryBreakdownItem[] = EXPENSE_CATEGORIES.map((cat) => {
    const amount = byCat.get(cat) ?? 0;
    const percentage = totalCategorizedSpend > 0 ? Math.round((amount / totalCategorizedSpend) * 100) : 0;
    return {
      category: cat,
      amount,
      percentage,
      color: CATEGORY_COLORS[cat],
    };
  });

  const sortedCats = [...categoryBreakdown].sort((a, b) => b.amount - a.amount);
  const topExpenseCategory = sortedCats[0]?.amount > 0 ? sortedCats[0] : null;

  // Cash flow forecast (5 checkpoints over next 22 days)
  const dailyOutflow = monthlyExpenses > 0 ? monthlyExpenses / 30 : fixedBaseline / 30;
  const startingForecastBalance = totalBalance > 0 ? totalBalance : safeToSpend;
  const cashFlowForecast: ForecastPoint[] = [0, 5, 10, 16, 22].map((dayOffset, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() + dayOffset);
    const isoDate = d.toISOString().slice(0, 10);
    const dateLabel = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const cumulativeExpected = Math.round(dailyOutflow * dayOffset + (idx >= 2 ? monthlyRecurringTotal * 0.35 : 0));
    const projectedBalance = Math.max(0, Math.round(startingForecastBalance - cumulativeExpected * 0.45));
    return {
      dateLabel,
      isoDate,
      projectedBalance,
      expectedExpenses: Math.round(dailyOutflow * 7 + (idx === 2 ? monthlyRecurringTotal * 0.3 : 0)),
    };
  });

  // 6-Month Monthly Trend (Income vs Expenses)
  const monthlyTrend: MonthlyTrendPoint[] = [];
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', { month: 'short' });
    const monthTxs = transactions.filter((t) => t.date.startsWith(key));
    const txIncome = monthTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const txExp = monthTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

    const isLatestBar = key === currentMonthPrefix || (offset === 0 && activeMonthKey === key);
    monthlyTrend.push({
      monthKey: key,
      monthLabel: label,
      income: isLatestBar ? monthlyIncome : txIncome,
      expenses: isLatestBar ? monthlyExpenses : txExp,
    });
  }

  // Upcoming Commitments (top 3 non-income active recurring obligations)
  const todayMs = new Date(now.toISOString().slice(0, 10) + 'T00:00:00').getTime();
  const upcomingCommitments: UpcomingCommitmentItem[] = [...activeRecurringObligations]
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate))
    .slice(0, 4)
    .map((r) => {
      const targetMs = new Date(`${r.nextDate}T00:00:00`).getTime();
      const diffDays = Number.isNaN(targetMs) ? 0 : Math.ceil((targetMs - todayMs) / (1000 * 60 * 60 * 24));
      return {
        id: r.id,
        name: r.name,
        kind: r.kind,
        amount: r.amount,
        nextDate: r.nextDate,
        daysUntilDue: diffDays,
        frequency: r.frequency,
      };
    });

  // Smart Insight
  let smartInsight =
    'Log transactions or import a statement so ClearBalance can surface category drift and savings tips.';
  if (topExpenseCategory && totalCategorizedSpend > 0) {
    const prevTopAmount = comparisonMonthTxs
      .filter((t) => t.type === 'expense' && t.category === topExpenseCategory.category)
      .reduce((s, t) => s + t.amount, 0);
    const currency = profile?.currency ?? 'INR';
    if (prevTopAmount > 0) {
      const diffPct = Math.round(((topExpenseCategory.amount - prevTopAmount) / prevTopAmount) * 100);
      const potentialSave = Math.round(topExpenseCategory.amount * 0.25);
      if (diffPct > 5) {
        smartInsight = `${topExpenseCategory.category} expenses are ${diffPct}% higher than last month (${formatCurrency(prevTopAmount, currency)}). A 25% reduction could save ~${formatCurrency(potentialSave, currency)} this month.`;
      } else {
        smartInsight = `${topExpenseCategory.category} accounts for ${topExpenseCategory.percentage}% of your spending (${formatCurrency(topExpenseCategory.amount, currency)}). A 10% reduction frees ${formatCurrency(Math.round(topExpenseCategory.amount * 0.1), currency)} this month.`;
      }
    } else {
      const potentialSave = Math.round(topExpenseCategory.amount * 0.15);
      smartInsight = `${topExpenseCategory.category} accounts for ${topExpenseCategory.percentage}% of your spending (${formatCurrency(topExpenseCategory.amount, currency)}). Trimming 15% can save ~${formatCurrency(potentialSave, currency)} this month.`;
    }
  }

  return {
    totalBalance,
    netWorth,
    liabilities,
    liabilityCount,
    debtToIncomePct,
    balanceDeltaPct: savingsRate > 0 ? Number((savingsRate * 0.25).toFixed(1)) : 0,
    monthlyIncome,
    expectedMonthlySalary,
    actualRecordedIncome,
    monthlyExpenses,
    previousMonthExpenses,
    expenseDeltaPct,
    safeToSpend,
    dailySafeAllowance,
    savingsRate,
    healthScore,
    healthBreakdown,
    healthStatus,
    healthExplanation,
    emergencyRunwayMonths,
    monthlyRecurringTotal,
    monthlySubscriptionTotal,
    categoryBreakdown,
    totalCategorizedSpend,
    cashFlowForecast,
    monthlyTrend,
    upcomingCommitments,
    smartInsight,
    topExpenseCategory,
    activeGoalsCount: goals.filter((g) => g.status !== 'completed').length,
    activeRecurringCount: activeRecurringObligations.length,
    activeMonthLabel,
  };
}

export function buildFinancialContextForAI(
  profile: UserProfile | null,
  transactions: Transaction[],
  recurringPayments: RecurringPayment[],
  goals: FinancialGoal[],
  model: ComputedFinancialModel,
  debts: DebtAccount[] = []
) {
  return {
    memberName: profile?.displayName ?? 'Member',
    currency: profile?.currency ?? 'INR',
    totalBalance: model.totalBalance,
    netWorth: model.netWorth,
    liabilities: model.liabilities,
    liabilityCount: model.liabilityCount,
    debtToAnnualIncomePct: model.debtToIncomePct,
    expectedMonthlySalary: model.expectedMonthlySalary,
    actualRecordedIncomeThisCycle: model.actualRecordedIncome,
    projectedMonthlyIncome: model.monthlyIncome,
    monthlyExpenses: model.monthlyExpenses,
    previousMonthExpenses: model.previousMonthExpenses,
    expenseDeltaPct: model.expenseDeltaPct,
    fixedExpensesBaseline: profile?.fixedExpenses ?? 0,
    safeToSpend: model.safeToSpend,
    dailySafeAllowance: model.dailySafeAllowance,
    savingsRatePct: model.savingsRate,
    healthScore: model.healthScore,
    healthBreakdown: model.healthBreakdown,
    emergencyFund: profile?.emergencyFund ?? 0,
    emergencyRunwayMonths: model.emergencyRunwayMonths,
    monthlyRecurringCommitments: Math.round(model.monthlyRecurringTotal),
    monthlySubscriptionSpend: Math.round(model.monthlySubscriptionTotal),
    categoryBreakdown: model.categoryBreakdown.map((c) => ({
      category: c.category,
      amount: Math.round(c.amount),
      percentage: c.percentage,
    })),
    recentTransactions: transactions.slice(0, 25).map((t) => ({
      date: t.date,
      merchant: t.merchant,
      amount: t.amount,
      type: t.type,
      category: t.category,
    })),
    recurringObligations: recurringPayments
      .filter((r) => r.kind !== 'income')
      .map((r) => ({
        name: r.name,
        kind: r.kind,
        amount: r.amount,
        frequency: r.frequency,
        nextDate: r.nextDate,
        priceIncreased: r.priceIncreased,
        potentiallyUnused: r.potentiallyUnused,
      })),
    activeDebts: debts
      .filter((d) => d.status !== 'paid_off' && d.outstandingBalance > 0)
      .map((d) => ({
        name: d.name,
        lender: d.lender,
        outstandingBalance: d.outstandingBalance,
        interestRateApr: d.interestRateApr,
        emiAmount: d.emiAmount,
        minimumPayment: d.minimumPayment,
      })),
    goals: goals.map((g) => ({
      title: g.title,
      savedAmount: g.savedAmount,
      targetAmount: g.targetAmount,
      monthlyContribution: g.monthlyContribution,
      targetDate: g.targetDate,
      status: g.status,
    })),
  };
}

export type ReportPeriod =
  | 'this_month'
  | 'last_month'
  | 'last_3_months'
  | 'last_6_months'
  | 'all_time'
  | string; // YYYY-MM

export interface ReportCategoryComparison {
  category: TransactionCategory;
  actual: number;
  budgetBaseline: number;
  variance: number;
  percentageOfSpend: number;
  color: string;
}

export interface ComputedFinancialReport {
  period: ReportPeriod;
  periodLabel: string;
  hasData: boolean;
  transactionCount: number;
  incomeTotal: number;
  expenseTotal: number;
  netSavings: number;
  savingsRatePct: number;
  categoryComparisons: ReportCategoryComparison[];
  topCategory: ReportCategoryComparison | null;
  activeGoalsSummary: Array<{
    id: string;
    title: string;
    savedAmount: number;
    targetAmount: number;
    progressPct: number;
    status: FinancialGoal['status'];
  }>;
  goalsOnTrackCount: number;
  recurringObligationTotal: number;
  priceIncreasedSubscriptions: number;
  availableMonths: string[];
}

export function computeFinancialReport(
  profile: UserProfile | null,
  transactions: Transaction[],
  recurring: RecurringPayment[],
  goals: FinancialGoal[],
  period: ReportPeriod
): ComputedFinancialReport {
  const availableMonths = Array.from(new Set(transactions.map((t) => t.date.slice(0, 7))))
    .filter((m) => /^\d{4}-\d{2}$/.test(m))
    .sort()
    .reverse();

  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevYm = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const last3Set = new Set<string>();
  const last6Set = new Set<string>();
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (i < 3) last3Set.add(key);
    last6Set.add(key);
  }

  let filtered: Transaction[] = [];
  let monthMultiplier = 1;
  let periodLabel = 'All Time';

  if (period === 'this_month') {
    const activeYm = transactions.some((t) => t.date.startsWith(currentYm))
      ? currentYm
      : availableMonths[0] ?? currentYm;
    filtered = transactions.filter((t) => t.date.startsWith(activeYm));
    const d = new Date(`${activeYm}-01T00:00:00`);
    periodLabel = Number.isNaN(d.getTime())
      ? activeYm
      : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    monthMultiplier = 1;
  } else if (period === 'last_month') {
    const targetYm = transactions.some((t) => t.date.startsWith(prevYm))
      ? prevYm
      : availableMonths[1] ?? '';
    filtered = targetYm ? transactions.filter((t) => t.date.startsWith(targetYm)) : [];
    const d = targetYm ? new Date(`${targetYm}-01T00:00:00`) : null;
    periodLabel = d && !Number.isNaN(d.getTime())
      ? d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      : 'Previous Month';
    monthMultiplier = 1;
  } else if (period === 'last_3_months') {
    filtered = transactions.filter((t) => last3Set.has(t.date.slice(0, 7)));
    monthMultiplier = 3;
    periodLabel = 'Last 3 Months';
  } else if (period === 'last_6_months') {
    filtered = transactions.filter((t) => last6Set.has(t.date.slice(0, 7)));
    monthMultiplier = 6;
    periodLabel = 'Last 6 Months';
  } else if (period === 'all_time') {
    filtered = transactions;
    monthMultiplier = Math.max(1, availableMonths.length);
    periodLabel = 'All Recorded History';
  } else {
    filtered = transactions.filter((t) => t.date.startsWith(period));
    const d = new Date(`${period}-01T00:00:00`);
    periodLabel = Number.isNaN(d.getTime())
      ? period
      : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    monthMultiplier = 1;
  }

  const txIncome = filtered.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const expenseTotal = filtered.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  // Use recorded income; only supplement salary for single-month active view when user set monthlyIncome and has expenses
  const incomeTotal =
    txIncome > 0
      ? txIncome
      : period === 'this_month' && (profile?.monthlyIncome ?? 0) > 0 && filtered.length > 0
        ? profile!.monthlyIncome
        : 0;

  const netSavings = incomeTotal - expenseTotal;
  const savingsRatePct = incomeTotal > 0 ? Math.round((netSavings / incomeTotal) * 100) : 0;

  // Budget allocation heuristics against profile income/fixedExpenses for honest actual-vs-budget variance
  const monthlyIncomeRef = Math.max(profile?.monthlyIncome ?? 0, incomeTotal / Math.max(1, monthMultiplier));
  const discretionaryPool = Math.max(0, monthlyIncomeRef - (profile?.fixedExpenses ?? 0));
  const monthlyCategoryBudgets: Record<TransactionCategory, number> = {
    'Rent & Bills': Math.round((profile?.fixedExpenses ?? monthlyIncomeRef * 0.35) * 0.55),
    Housing: Math.round((profile?.fixedExpenses ?? monthlyIncomeRef * 0.35) * 0.35),
    Utilities: Math.round((profile?.fixedExpenses ?? monthlyIncomeRef * 0.35) * 0.1),
    'Food & Dining': Math.round(discretionaryPool * 0.25),
    Shopping: Math.round(discretionaryPool * 0.14),
    Travel: Math.round(discretionaryPool * 0.1),
    Transportation: Math.round(discretionaryPool * 0.1),
    Healthcare: Math.round(discretionaryPool * 0.08),
    Education: Math.round(discretionaryPool * 0.08),
    Entertainment: Math.round(discretionaryPool * 0.07),
    Subscriptions: Math.round(discretionaryPool * 0.08),
    Other: Math.round(discretionaryPool * 0.1),
    Transfers: 0,
    Salary: 0,
    Income: 0,
    Investments: 0,
  };

  const byCat = new Map<TransactionCategory, number>();
  for (const cat of EXPENSE_CATEGORIES) byCat.set(cat, 0);
  for (const tx of filtered) {
    if (tx.type !== 'expense') continue;
    const cat = EXPENSE_CATEGORIES.includes(tx.category) ? tx.category : 'Other';
    byCat.set(cat, (byCat.get(cat) ?? 0) + tx.amount);
  }

  const categoryComparisons: ReportCategoryComparison[] = EXPENSE_CATEGORIES.map((category) => {
    const actual = Math.round(byCat.get(category) ?? 0);
    const budgetBaseline = Math.round((monthlyCategoryBudgets[category] ?? 0) * monthMultiplier);
    return {
      category,
      actual,
      budgetBaseline,
      variance: budgetBaseline > 0 ? actual - budgetBaseline : 0,
      percentageOfSpend: expenseTotal > 0 ? Math.round((actual / expenseTotal) * 100) : 0,
      color: CATEGORY_COLORS[category],
    };
  }).sort((a, b) => b.actual - a.actual);

  const topCategory = categoryComparisons[0]?.actual > 0 ? categoryComparisons[0] : null;

  const activeGoalsSummary = goals.map((g) => ({
    id: g.id,
    title: g.title,
    savedAmount: g.savedAmount,
    targetAmount: g.targetAmount,
    progressPct: Math.min(100, Math.round((g.savedAmount / Math.max(1, g.targetAmount)) * 100)),
    status: g.status,
  }));

  const recurringObligations = recurring.filter((r) => r.kind !== 'income' && r.status !== 'Paused');
  const recurringObligationTotal = Math.round(
    recurringObligations.reduce((s, r) => {
      if (r.frequency === 'Yearly') return s + r.amount / 12;
      if (r.frequency === 'Quarterly') return s + r.amount / 3;
      return s + r.amount;
    }, 0)
  );

  return {
    period,
    periodLabel,
    hasData: filtered.length > 0,
    transactionCount: filtered.length,
    incomeTotal: Math.round(incomeTotal),
    expenseTotal: Math.round(expenseTotal),
    netSavings: Math.round(netSavings),
    savingsRatePct,
    categoryComparisons,
    topCategory,
    activeGoalsSummary,
    goalsOnTrackCount: goals.filter((g) => g.status !== 'behind').length,
    recurringObligationTotal,
    priceIncreasedSubscriptions: recurringObligations.filter((r) => r.priceIncreased).length,
    availableMonths,
  };
}

export interface DataCompletenessResult {
  completenessScore: number; // Explicit 0-100 rubric score (NOT a probability)
  totalTransactions: number;
  categorizedCount: number;
  uncategorizedOtherCount: number;
  lowConfidenceTransactions: Transaction[];
  intraLedgerDuplicates: Array<[Transaction, Transaction]>;
  missingMonthGaps: string[];
  profileCompletenessPct: number;
  missingProfileFields: string[];
  limitations: string[];
}

export function computeDataCompletenessMetrics(
  profile: UserProfile | null,
  transactions: Transaction[],
  recurring: RecurringPayment[],
  goals: FinancialGoal[]
): DataCompletenessResult {
  const totalTransactions = transactions.length;
  const uncategorizedOtherCount = transactions.filter((t) => t.category === 'Other').length;
  const categorizedCount = totalTransactions - uncategorizedOtherCount;
  const lowConfidenceTransactions = transactions.filter(
    (t) => t.confidence < 85 || t.category === 'Other'
  );

  // Detect intra-ledger potential duplicates (same date + amount + normalized merchant)
  const seenMap = new Map<string, Transaction>();
  const intraLedgerDuplicates: Array<[Transaction, Transaction]> = [];
  for (const tx of transactions) {
    const key = `${tx.date}|${Math.round(tx.amount * 100)}|${tx.merchant.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    const prev = seenMap.get(key);
    if (prev) {
      intraLedgerDuplicates.push([prev, tx]);
    } else {
      seenMap.set(key, tx);
    }
  }

  // Detect missing calendar months between earliest and latest recorded transactions
  const monthKeys = Array.from(
    new Set(transactions.map((t) => t.date.slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)))
  ).sort();
  const missingMonthGaps: string[] = [];
  if (monthKeys.length >= 2) {
    const [startY, startM] = monthKeys[0].split('-').map(Number);
    const [endY, endM] = monthKeys[monthKeys.length - 1].split('-').map(Number);
    const existingSet = new Set(monthKeys);
    let y = startY;
    let m = startM;
    let guard = 0;
    while ((y < endY || (y === endY && m <= endM)) && guard < 120) {
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      if (!existingSet.has(ym)) missingMonthGaps.push(ym);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      guard += 1;
    }
  }

  // Profile completeness check
  const missingProfileFields: string[] = [];
  if (!profile || profile.monthlyIncome <= 0) missingProfileFields.push('Monthly Income');
  if (!profile || profile.fixedExpenses <= 0) missingProfileFields.push('Fixed Monthly Expenses');
  if (!profile || profile.emergencyFund <= 0) missingProfileFields.push('Emergency Fund');
  if (!profile || profile.liabilities === undefined) missingProfileFields.push('Liabilities');
  const profileCompletenessPct = Math.round(((4 - missingProfileFields.length) / 4) * 100);

  // Weighted Completeness Rubric (transparent heuristic, not statistical inference):
  // - 30 pts: Profile completeness
  // - 30 pts: Categorization clarity (% not in 'Other' & >=85% confidence)
  // - 20 pts: Timeline continuity (zero missing month gaps, >=2 months history)
  // - 20 pts: Duplicate & Setup Hygiene (zero duplicates + goals/recurring present)
  const profilePts = (profileCompletenessPct / 100) * 30;
  const highClarityRatio =
    totalTransactions > 0
      ? transactions.filter((t) => t.category !== 'Other' && t.confidence >= 85).length / totalTransactions
      : 0;
  const categorizationPts = highClarityRatio * 30;
  const timelinePts =
    monthKeys.length === 0
      ? 0
      : Math.max(0, (monthKeys.length >= 2 ? 20 : 12) - missingMonthGaps.length * 4);
  const hygieneBase = (goals.length > 0 ? 10 : 4) + (recurring.length > 0 ? 10 : 4);
  const hygienePts = Math.max(0, hygieneBase - intraLedgerDuplicates.length * 4);

  const completenessScore = totalTransactions === 0 && profileCompletenessPct === 0
    ? 0
    : Math.min(100, Math.round(profilePts + categorizationPts + timelinePts + hygienePts));

  const limitations: string[] = [];
  if (totalTransactions < 5) {
    limitations.push('Fewer than 5 transactions recorded; trend charts and anomaly baselines have limited coverage.');
  }
  if (missingMonthGaps.length > 0) {
    limitations.push(`Missing statement history for ${missingMonthGaps.join(', ')}; month-over-month deltas may skip gaps.`);
  }
  if (uncategorizedOtherCount > 0) {
    limitations.push(`${uncategorizedOtherCount} transaction(s) sit in "Other" category; recategorizing improves Spending Overview & What-If precision.`);
  }
  if (intraLedgerDuplicates.length > 0) {
    limitations.push(`${intraLedgerDuplicates.length} potential duplicate pair(s) found inside your ledger; removing duplicates corrects expense totals.`);
  }
  if (missingProfileFields.length > 0) {
    limitations.push(`Profile missing: ${missingProfileFields.join(', ')}.`);
  }

  return {
    completenessScore,
    totalTransactions,
    categorizedCount,
    uncategorizedOtherCount,
    lowConfidenceTransactions,
    intraLedgerDuplicates,
    missingMonthGaps,
    profileCompletenessPct,
    missingProfileFields,
    limitations,
  };
}

