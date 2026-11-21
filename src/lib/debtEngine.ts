import { DebtAccount } from '../types/finance';

export type PayoffStrategy = 'avalanche' | 'snowball';

export interface DebtPayoffDetail {
  id: string;
  name: string;
  startingBalance: number;
  apr: number;
  monthsToPayoff: number;
  projectedPayoffDate: string;
  totalInterestPaid: number;
}

export interface PayoffTimelinePoint {
  monthIndex: number;
  label: string;
  avalancheRemaining: number;
  snowballRemaining: number;
}

export interface StrategyPayoffSummary {
  strategy: PayoffStrategy;
  monthsToDebtFree: number;
  projectedDebtFreeDate: string;
  totalInterestPaid: number;
  totalPaid: number;
  interestSavedWithExtra: number;
  perDebt: DebtPayoffDetail[];
}

export interface DebtComparisonResult {
  activeDebtsCount: number;
  totalOutstanding: number;
  totalMinimumMonthly: number;
  weightedAvgApr: number;
  extraMonthlyPayment: number;
  avalanche: StrategyPayoffSummary;
  snowball: StrategyPayoffSummary;
  recommendedStrategy: PayoffStrategy;
  avalancheInterestAdvantage: number;
  timeline: PayoffTimelinePoint[];
  warningNote?: string;
}

function addMonthsToLabel(offsetMonths: number): { isoDate: string; shortLabel: string } {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offsetMonths);
  return {
    isoDate: d.toISOString().slice(0, 10),
    shortLabel: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
  };
}

function simulateStrategy(
  debts: DebtAccount[],
  strategy: PayoffStrategy,
  extraMonthlyPayment: number
): {
  summary: StrategyPayoffSummary;
  monthlyTotals: number[];
  negativeAmortizationRisk: boolean;
} {
  const ordered = [...debts].sort((a, b) => {
    if (strategy === 'avalanche') {
      return b.interestRateApr - a.interestRateApr || a.outstandingBalance - b.outstandingBalance;
    }
    return a.outstandingBalance - b.outstandingBalance || b.interestRateApr - a.interestRateApr;
  });

  const states = ordered.map((d) => ({
    id: d.id,
    name: d.name,
    startingBalance: d.outstandingBalance,
    balance: d.outstandingBalance,
    apr: Math.max(0, d.interestRateApr),
    minPay: Math.max(100, d.minimumPayment || d.emiAmount || 500),
    interestPaid: 0,
    totalPaid: 0,
    paidOffMonth: 0,
  }));

  const monthlyTotals: number[] = [Math.round(states.reduce((s, d) => s + d.balance, 0))];
  const MAX_MONTHS = 360;
  let month = 0;
  let negativeAmortizationRisk = false;

  const baseMonthlyBudget =
    states.reduce((s, d) => s + d.minPay, 0) + Math.max(0, extraMonthlyPayment);

  while (month < MAX_MONTHS && states.some((s) => s.balance > 0.01)) {
    month += 1;

    // Step 1: Accrue monthly interest
    for (const s of states) {
      if (s.balance <= 0.01) continue;
      const monthlyRate = s.apr / 100 / 12;
      const interest = s.balance * monthlyRate;
      if (month === 1 && baseMonthlyBudget < states.reduce((acc, x) => acc + x.balance * (x.apr / 100 / 12), 0)) {
        negativeAmortizationRisk = true;
      }
      s.balance += interest;
      s.interestPaid += interest;
    }

    // Step 2: Apply minimum payments first from monthly budget
    let remainingBudget = baseMonthlyBudget;
    for (const s of states) {
      if (s.balance <= 0.01) continue;
      const payment = Math.min(s.balance, s.minPay, remainingBudget);
      s.balance -= payment;
      s.totalPaid += payment;
      remainingBudget -= payment;
      if (s.balance <= 0.01 && s.paidOffMonth === 0) {
        s.balance = 0;
        s.paidOffMonth = month;
      }
    }

    // Step 3: Roll freed budget + extra payment into priority debt according to strategy
    for (const s of states) {
      if (remainingBudget <= 0.01) break;
      if (s.balance <= 0.01) continue;
      const extraApplied = Math.min(s.balance, remainingBudget);
      s.balance -= extraApplied;
      s.totalPaid += extraApplied;
      remainingBudget -= extraApplied;
      if (s.balance <= 0.01 && s.paidOffMonth === 0) {
        s.balance = 0;
        s.paidOffMonth = month;
      }
    }

    monthlyTotals.push(Math.round(states.reduce((acc, s) => acc + s.balance, 0)));
  }

  for (const s of states) {
    if (s.paidOffMonth === 0) {
      s.paidOffMonth = s.balance <= 0.01 ? month : MAX_MONTHS;
    }
  }

  const totalInterestPaid = Math.round(states.reduce((s, d) => s + d.interestPaid, 0));
  const totalPaid = Math.round(states.reduce((s, d) => s + d.totalPaid, 0));
  const finalDate = addMonthsToLabel(month).isoDate;

  return {
    summary: {
      strategy,
      monthsToDebtFree: month,
      projectedDebtFreeDate: finalDate,
      totalInterestPaid,
      totalPaid,
      interestSavedWithExtra: 0,
      perDebt: states.map((s) => ({
        id: s.id,
        name: s.name,
        startingBalance: Math.round(s.startingBalance),
        apr: s.apr,
        monthsToPayoff: s.paidOffMonth,
        projectedPayoffDate: addMonthsToLabel(s.paidOffMonth).isoDate,
        totalInterestPaid: Math.round(s.interestPaid),
      })),
    },
    monthlyTotals,
    negativeAmortizationRisk,
  };
}

export function computeDebtPayoffComparison(
  debts: DebtAccount[],
  extraMonthlyPayment = 0
): DebtComparisonResult {
  const active = debts.filter((d) => d.status !== 'paid_off' && d.outstandingBalance > 0);
  if (active.length === 0) {
    const today = new Date().toISOString().slice(0, 10);
    return {
      activeDebtsCount: 0,
      totalOutstanding: 0,
      totalMinimumMonthly: 0,
      weightedAvgApr: 0,
      extraMonthlyPayment,
      avalanche: {
        strategy: 'avalanche',
        monthsToDebtFree: 0,
        projectedDebtFreeDate: today,
        totalInterestPaid: 0,
        totalPaid: 0,
        interestSavedWithExtra: 0,
        perDebt: [],
      },
      snowball: {
        strategy: 'snowball',
        monthsToDebtFree: 0,
        projectedDebtFreeDate: today,
        totalInterestPaid: 0,
        totalPaid: 0,
        interestSavedWithExtra: 0,
        perDebt: [],
      },
      recommendedStrategy: 'avalanche',
      avalancheInterestAdvantage: 0,
      timeline: [],
    };
  }

  const totalOutstanding = Math.round(active.reduce((s, d) => s + d.outstandingBalance, 0));
  const totalMinimumMonthly = Math.round(
    active.reduce((s, d) => s + Math.max(100, d.minimumPayment || d.emiAmount || 500), 0)
  );
  const weightedAvgApr =
    totalOutstanding > 0
      ? Number(
          (
            active.reduce((s, d) => s + d.outstandingBalance * d.interestRateApr, 0) /
            totalOutstanding
          ).toFixed(2)
        )
      : 0;

  const baselineAvalanche = simulateStrategy(active, 'avalanche', 0);
  const baselineSnowball = simulateStrategy(active, 'snowball', 0);
  const withExtraAvalanche = simulateStrategy(active, 'avalanche', extraMonthlyPayment);
  const withExtraSnowball = simulateStrategy(active, 'snowball', extraMonthlyPayment);

  withExtraAvalanche.summary.interestSavedWithExtra = Math.max(
    0,
    baselineAvalanche.summary.totalInterestPaid - withExtraAvalanche.summary.totalInterestPaid
  );
  withExtraSnowball.summary.interestSavedWithExtra = Math.max(
    0,
    baselineSnowball.summary.totalInterestPaid - withExtraSnowball.summary.totalInterestPaid
  );

  const avalancheInterestAdvantage =
    withExtraSnowball.summary.totalInterestPaid - withExtraAvalanche.summary.totalInterestPaid;

  const maxLen = Math.max(
    withExtraAvalanche.monthlyTotals.length,
    withExtraSnowball.monthlyTotals.length
  );
  const step = Math.max(1, Math.ceil(maxLen / 12));
  const timeline: PayoffTimelinePoint[] = [];
  for (let i = 0; i < maxLen; i += step) {
    timeline.push({
      monthIndex: i,
      label: i === 0 ? 'Now' : addMonthsToLabel(i).shortLabel,
      avalancheRemaining: withExtraAvalanche.monthlyTotals[i] ?? 0,
      snowballRemaining: withExtraSnowball.monthlyTotals[i] ?? 0,
    });
  }
  const lastIdx = maxLen - 1;
  if (timeline[timeline.length - 1]?.monthIndex !== lastIdx) {
    timeline.push({
      monthIndex: lastIdx,
      label: addMonthsToLabel(lastIdx).shortLabel,
      avalancheRemaining: withExtraAvalanche.monthlyTotals[lastIdx] ?? 0,
      snowballRemaining: withExtraSnowball.monthlyTotals[lastIdx] ?? 0,
    });
  }

  return {
    activeDebtsCount: active.length,
    totalOutstanding,
    totalMinimumMonthly,
    weightedAvgApr,
    extraMonthlyPayment,
    avalanche: withExtraAvalanche.summary,
    snowball: withExtraSnowball.summary,
    recommendedStrategy: avalancheInterestAdvantage > 0 ? 'avalanche' : 'snowball',
    avalancheInterestAdvantage: Math.max(0, avalancheInterestAdvantage),
    timeline,
    warningNote: withExtraAvalanche.negativeAmortizationRisk
      ? 'Current minimum payments barely cover monthly interest accrual. Adding an extra monthly payment will prevent balance growth.'
      : undefined,
  };
}
