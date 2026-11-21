import { CurrencyCode, Transaction } from '../types/finance';

export interface MonthlyIncomePoint {
  monthKey: string; // YYYY-MM
  monthLabel: string;
  amount: number;
  transactionCount: number;
  isLowOrMissing: boolean;
}

export interface IrregularIncomeAnalysis {
  hasEnoughData: boolean;
  confidenceLabel: 'High' | 'Moderate' | 'Limited' | 'Insufficient Data';
  monthsRecorded: number;
  includedIncomeTransactions: Transaction[];
  allIncomeTransactions: Transaction[];
  excludedCount: number;
  monthlySeries: MonthlyIncomePoint[];
  meanMonthlyIncome: number;
  medianMonthlyIncome: number;
  minMonthlyIncome: number;
  maxMonthlyIncome: number;
  stdDevMonthlyIncome: number;
  coefficientOfVariationPct: number;
  stabilityScore: number; // 0..100
  volatilityTier: 'Steady' | 'Moderate' | 'High Volatility' | 'Insufficient Data';
  safeBaselineBudget: number;
  recommendedReserveMonths: number;
  recommendedReserveAmount: number;
  currentEmergencyFund: number;
  reserveGap: number;
  missingOrLowMonths: MonthlyIncomePoint[];
  assumptions: string[];
  limitations: string[];
}

function medianOf(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile25Of(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = Math.floor(sorted.length * 0.25);
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

/**
 * Deterministic Irregular Income & Cash-Flow Volatility Engine.
 * Zero fabricated salary months: computes statistics strictly from recorded
 * income transactions (where excludeFromIncome !== true).
 */
export function computeIrregularIncomeAnalysis(
  transactions: Transaction[],
  emergencyFund: number,
  fixedExpenses: number,
  _currency: CurrencyCode = 'INR'
): IrregularIncomeAnalysis {
  const allIncomeTransactions = transactions
    .filter((t) => t.type === 'income')
    .sort((a, b) => b.date.localeCompare(a.date));

  const includedIncomeTransactions = allIncomeTransactions.filter((t) => !t.excludeFromIncome);
  const excludedCount = allIncomeTransactions.length - includedIncomeTransactions.length;

  // Group included income by YYYY-MM
  const monthBuckets = new Map<string, { amount: number; count: number }>();
  for (const tx of includedIncomeTransactions) {
    const ym = tx.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const prev = monthBuckets.get(ym) ?? { amount: 0, count: 0 };
    monthBuckets.set(ym, { amount: prev.amount + tx.amount, count: prev.count + 1 });
  }

  // Span contiguous calendar months from earliest to latest recorded income month
  const recordedKeys = Array.from(monthBuckets.keys()).sort();
  const fullMonthKeys: string[] = [];
  if (recordedKeys.length === 1) {
    fullMonthKeys.push(recordedKeys[0]);
  } else if (recordedKeys.length >= 2) {
    const [startY, startM] = recordedKeys[0].split('-').map(Number);
    const [endY, endM] = recordedKeys[recordedKeys.length - 1].split('-').map(Number);
    let y = startY;
    let m = startM;
    let guard = 0;
    while ((y < endY || (y === endY && m <= endM)) && guard < 36) {
      fullMonthKeys.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      guard += 1;
    }
  }

  const rawAmounts = fullMonthKeys.map((k) => monthBuckets.get(k)?.amount ?? 0);
  const sorted = [...rawAmounts].sort((a, b) => a - b);
  const count = fullMonthKeys.length;
  const meanMonthlyIncome = count > 0 ? Math.round(rawAmounts.reduce((s, v) => s + v, 0) / count) : 0;
  const medianMonthlyIncome = Math.round(medianOf(sorted));
  const minMonthlyIncome = sorted.length > 0 ? Math.round(sorted[0]) : 0;
  const maxMonthlyIncome = sorted.length > 0 ? Math.round(sorted[sorted.length - 1]) : 0;

  const variance =
    count > 1
      ? rawAmounts.reduce((s, v) => s + Math.pow(v - meanMonthlyIncome, 2), 0) / (count - 1)
      : 0;
  const stdDevMonthlyIncome = Math.round(Math.sqrt(variance));

  const coefficientOfVariationPct =
    meanMonthlyIncome > 0 && count >= 2
      ? Math.round((stdDevMonthlyIncome / meanMonthlyIncome) * 100)
      : 0;

  // Stability score: 100 when CV = 0%, drops proportionally down to 10 at CV >= 75%
  const stabilityScore =
    count < 2
      ? 0
      : Math.max(10, Math.min(100, Math.round(100 - Math.min(90, (coefficientOfVariationPct / 75) * 90))));

  const volatilityTier: IrregularIncomeAnalysis['volatilityTier'] =
    count < 2
      ? 'Insufficient Data'
      : coefficientOfVariationPct <= 15
        ? 'Steady'
        : coefficientOfVariationPct <= 35
          ? 'Moderate'
          : 'High Volatility';

  const lowThreshold = medianMonthlyIncome * 0.6;
  const monthlySeries: MonthlyIncomePoint[] = fullMonthKeys.map((monthKey) => {
    const bucket = monthBuckets.get(monthKey);
    const amount = Math.round(bucket?.amount ?? 0);
    const d = new Date(`${monthKey}-01T00:00:00`);
    const monthLabel = Number.isNaN(d.getTime())
      ? monthKey
      : d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    return {
      monthKey,
      monthLabel,
      amount,
      transactionCount: bucket?.count ?? 0,
      isLowOrMissing: count >= 2 && (amount === 0 || amount < lowThreshold),
    };
  });

  const missingOrLowMonths = monthlySeries.filter((p) => p.isLowOrMissing);

  // Conservative baseline: min(75% of median, 25th percentile) when >=2 months exist
  const p25 = Math.round(percentile25Of(sorted));
  const safeBaselineBudget =
    count >= 2
      ? Math.max(0, Math.min(Math.round(medianMonthlyIncome * 0.75), p25 > 0 ? p25 : Math.round(medianMonthlyIncome * 0.65)))
      : count === 1
        ? Math.round(meanMonthlyIncome * 0.7)
        : 0;

  // Volatile-earner reserve: 6 to 12 months scaled by CV%
  const recommendedReserveMonths =
    count < 2
      ? 6
      : coefficientOfVariationPct <= 15
        ? 6
        : coefficientOfVariationPct <= 30
          ? 8
          : coefficientOfVariationPct <= 50
            ? 10
            : 12;

  const monthlyCostBasis = fixedExpenses > 0 ? fixedExpenses : safeBaselineBudget;
  const recommendedReserveAmount = Math.round(monthlyCostBasis * recommendedReserveMonths);
  const reserveGap = Math.max(0, recommendedReserveAmount - Math.round(emergencyFund));

  const confidenceLabel: IrregularIncomeAnalysis['confidenceLabel'] =
    count >= 6 ? 'High' : count >= 3 ? 'Moderate' : count >= 2 ? 'Limited' : 'Insufficient Data';

  const assumptions = [
    'Computes metrics strictly from recorded income entries not excluded as transfers or refunds.',
    'Zero-income calendar months between your earliest and latest recorded credit are included so income gaps are visible.',
    'Safe baseline monthly budget uses the lower of 75% of median monthly income or the 25th percentile month.',
    `Reserve target scales from 6 to 12 months of ${fixedExpenses > 0 ? 'profile fixed expenses' : 'safe baseline spending'} based on income CV%.`,
  ];

  const limitations: string[] = [];
  if (count < 2) {
    limitations.push(
      'Fewer than 2 calendar months of recorded income transactions exist. Import additional bank statements or log income entries to measure volatility accurately.'
    );
  } else if (count < 4) {
    limitations.push(
      `Only ${count} months of income history analyzed; seasonal bonuses or quarterly payouts may skew dispersion.`
    );
  }
  if (excludedCount > 0) {
    limitations.push(`${excludedCount} income credit(s) excluded from baseline calculations by user toggle.`);
  }
  if (fixedExpenses <= 0) {
    limitations.push('Fixed monthly expenses are not set in your Profile; reserve target falls back to your safe income baseline.');
  }

  return {
    hasEnoughData: count >= 2,
    confidenceLabel,
    monthsRecorded: count,
    includedIncomeTransactions,
    allIncomeTransactions,
    excludedCount,
    monthlySeries,
    meanMonthlyIncome,
    medianMonthlyIncome,
    minMonthlyIncome,
    maxMonthlyIncome,
    stdDevMonthlyIncome,
    coefficientOfVariationPct,
    stabilityScore,
    volatilityTier,
    safeBaselineBudget,
    recommendedReserveMonths,
    recommendedReserveAmount,
    currentEmergencyFund: Math.round(emergencyFund),
    reserveGap,
    missingOrLowMonths,
    assumptions,
    limitations,
  };
}
