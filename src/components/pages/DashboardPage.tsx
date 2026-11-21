import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  BarChart2,
  CalendarClock,
  CreditCard,
  Donut,
  Info,
  Landmark,
  Laptop,
  Lightbulb,
  PiggyBank,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Target,
  Wallet,
  Zap,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { formatCurrency, formatDisplayDate, formatShortDate } from '../../lib/formatters';
import { importSampleFinancialDataset } from '../../lib/firestoreService';
import { AppRoute, Transaction, TransactionCategory } from '../../types/finance';
import {
  BotanicalCornerLeaves,
  CashFlowLineChart,
  CircularHealthGauge,
  FinancialTwinLeafStackIcon,
  MonthlyTrendBarChart,
  SmartInsightBotanicalArt,
  SpendingDonutChart,
} from '../ui/Charts';
import { Button, Card, SummaryStatCard } from '../ui/Primitives';

interface DashboardPageProps {
  onNavigate: (route: AppRoute, filterCategory?: TransactionCategory) => void;
}

function renderMerchantAvatar(tx: Transaction) {
  const lower = tx.merchant.toLowerCase();
  if (lower.includes('amazon')) {
    return (
      <div className="w-9 h-9 rounded-full bg-[#FAF0DC] border border-[#E5CFA2] text-[#3B281B] flex items-center justify-center shrink-0 font-bold text-base">
        a
      </div>
    );
  }
  if (lower.includes('swiggy') || lower.includes('zomato')) {
    return (
      <div className="w-9 h-9 rounded-full bg-[#E86D2F] text-[#FAF6EC] flex items-center justify-center shrink-0 font-bold text-sm shadow-xs">
        {tx.merchant.charAt(0).toUpperCase()}
      </div>
    );
  }
  if (tx.type === 'income' || lower.includes('salary')) {
    return (
      <div className="w-9 h-9 rounded-full bg-[#6E8F53] text-[#FAF6EC] flex items-center justify-center shrink-0 shadow-xs">
        <Landmark className="w-4 h-4" />
      </div>
    );
  }
  if (lower.includes('electric') || lower.includes('bill') || tx.category === 'Rent & Bills') {
    return (
      <div className="w-9 h-9 rounded-full bg-[#F7EAD7] border border-[#E7C693] text-[#D5851F] flex items-center justify-center shrink-0">
        <Zap className="w-4 h-4" />
      </div>
    );
  }
  if (tx.category === 'Shopping') {
    return (
      <div className="w-9 h-9 rounded-full bg-[#F5E1D8] text-[#B4532A] flex items-center justify-center shrink-0">
        <ShoppingBag className="w-4 h-4" />
      </div>
    );
  }
  return (
    <div className="w-9 h-9 rounded-full bg-[#EDE5D6] border border-[#D8CCB7] text-[#5A3E2B] flex items-center justify-center shrink-0 font-bold text-xs">
      {tx.merchant.charAt(0).toUpperCase() || <CreditCard className="w-4 h-4" />}
    </div>
  );
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const {
    user,
    profile,
    transactions,
    goals,
    recurringPayments,
    timeframe,
    setTimeframe,
    model,
  } = useFinance();

  const [showScoreInfo, setShowScoreInfo] = useState(false);
  const [importingSample, setImportingSample] = useState(false);

  const currency = profile?.currency ?? 'INR';
  const hasAnyData =
    transactions.length > 0 ||
    (profile?.monthlyIncome ?? 0) > 0 ||
    (profile?.emergencyFund ?? 0) > 0 ||
    goals.length > 0;

  const topGoals = goals.slice(0, 2);
  const recentTxs = transactions.slice(0, 4);
  const upcomingCommitments = model.upcomingCommitments.slice(0, 3);
  const obligationsCount = recurringPayments.filter((r) => r.kind !== 'income').length;

  const handleLoadSample = async () => {
    if (!user || importingSample) return;
    setImportingSample(true);
    try {
      await importSampleFinancialDataset(user.uid);
    } finally {
      setImportingSample(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* First-run guide when user account has zero records yet */}
      {!hasAnyData && (
        <Card className="bg-[#EFE7D6] border-[#D5C6AE]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#3B281B]">
                Welcome to your ClearBalance Living Money Model
              </h2>
              <p className="text-sm text-[#6B5342] mt-1">
                Your balances start at {formatCurrency(0, currency)}. Add your financial profile, set a monthly budget plan, or load a sample dataset to explore every workspace feature.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button variant="walnut" size="sm" onClick={() => onNavigate('profile')}>
                Set Financial Profile
              </Button>
              <Button variant="primary" size="sm" onClick={() => onNavigate('budgets')}>
                <PiggyBank className="w-3.5 h-3.5" />
                Smart Budget Planner
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleLoadSample}
                disabled={importingSample}
              >
                {importingSample ? 'Loading...' : 'Load Sample Dataset'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Row 1: Four Financial Summary KPI Cards matching Visual Reference */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryStatCard
          title="Total Balance"
          value={formatCurrency(model.totalBalance, currency)}
          subtitle={
            model.liabilities > 0
              ? `Net worth: ${formatCurrency(model.netWorth, currency)} (after debt)`
              : model.totalBalance > 0
                ? `↑ +${model.balanceDeltaPct}% vs last month`
                : 'Add profile & transactions'
          }
          subtitleTone={model.totalBalance > 0 ? 'positive' : 'neutral'}
          iconBg="#7D9A62"
          accent="sage"
          icon={<Wallet className="w-5 h-5" />}
        />

        <SummaryStatCard
          title="Monthly Income"
          value={formatCurrency(model.monthlyIncome, currency)}
          subtitle={
            model.monthlyIncome > 0
              ? `Savings rate: ${model.savingsRate}%`
              : 'No monthly income recorded'
          }
          subtitleTone="neutral"
          iconBg="#D5851F"
          accent="amber"
          icon={<ArrowUpDown className="w-5 h-5" />}
        />

        <SummaryStatCard
          title="Monthly Expenses"
          value={formatCurrency(model.monthlyExpenses, currency)}
          subtitle={
            model.previousMonthExpenses > 0
              ? `${model.expenseDeltaPct >= 0 ? '↑ +' : '↓ '}${model.expenseDeltaPct}% vs last month`
              : `${transactions.filter((t) => t.type === 'expense').length} logged expenses`
          }
          subtitleTone={model.expenseDeltaPct > 5 ? 'warning' : 'neutral'}
          iconBg="#C66647"
          accent="terracotta"
          icon={<ShoppingCart className="w-5 h-5" />}
        />

        <SummaryStatCard
          title="Safe to Spend"
          value={formatCurrency(model.safeToSpend, currency)}
          subtitle={`≈ ${formatCurrency(model.dailySafeAllowance, currency)} / day`}
          subtitleTone="positive"
          iconBg="#7D9A62"
          accent="sage"
          icon={<ShieldCheck className="w-5 h-5" />}
        />
      </section>

      {/* Row 2: Financial Health Score | Spending Overview | Smart Insight */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Card className="lg:col-span-4 relative overflow-hidden flex flex-col justify-between">
          <BotanicalCornerLeaves className="pointer-events-none absolute -top-1 right-0 w-20 h-20 opacity-85" />
          <div className="relative z-10">
            <div className="flex items-center justify-between mb-3 pr-6">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                  <Target className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#3B281B]">Financial Health Score</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowScoreInfo((v) => !v)}
                aria-label="How Financial Health Score is calculated"
                className="p-1.5 rounded-lg text-[#7D6857] hover:bg-[#E7DEC9] cursor-pointer"
              >
                <Info className="w-4 h-4" />
              </button>
            </div>

            {showScoreInfo && (
              <div className="mb-3 p-2.5 rounded-xl bg-[#EAE0CE] text-[11px] text-[#4A3424] leading-relaxed tabular-nums">
                Savings {model.healthBreakdown.savingsPts}/25 · Runway {model.healthBreakdown.runwayPts}/20 · Debt {model.healthBreakdown.debtPts}/20 · Fixed Costs {model.healthBreakdown.fixedCostPts}/10 · Goals & Stability {model.healthBreakdown.goalStabilityPts}/10 · Income Stability {model.healthBreakdown.incomeStabilityPts}/8 · Data Quality {model.healthBreakdown.dataQualityPts}/7
              </div>
            )}

            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5 py-2">
              <CircularHealthGauge score={model.healthScore} />

              <div className="space-y-2 text-center sm:text-left lg:text-center xl:text-left">
                <span className="inline-block px-3 py-1 rounded-lg text-xs font-semibold bg-[#87A96B] text-[#FAF6EC] shadow-xs">
                  {model.healthStatus}
                </span>
                <p className="text-sm text-[#4A3424] leading-relaxed">
                  {model.healthExplanation}
                </p>
              </div>
            </div>
          </div>

          <div className="relative z-10 pt-3 mt-2 border-t border-[#E6DEC9]">
            <button
              type="button"
              onClick={() => onNavigate('financial-twin')}
              className="w-full flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#5A3E2B] hover:bg-[#493121] text-xs font-semibold text-[#FAF6EC] transition-colors cursor-pointer"
            >
              <span>View detailed breakdown</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </Card>

        <Card className="lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                  <Donut className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#3B281B]">Spending Overview</h2>
              </div>

              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as 'this_month' | 'last_month' | 'all_time')}
                aria-label="Spending timeframe"
                className="px-3 py-1.5 rounded-lg bg-[#FAF6EC] border border-[#D4C7B1] text-xs font-medium text-[#3B281B] cursor-pointer focus:outline-none focus:border-[#5A3E2B]"
              >
                <option value="this_month">This Month</option>
                <option value="last_month">Prior Month</option>
                <option value="all_time">All Time</option>
              </select>
            </div>

            <SpendingDonutChart
              items={model.categoryBreakdown}
              totalSpent={model.totalCategorizedSpend}
              currency={currency}
              onSelectCategory={(cat) => onNavigate('transactions', cat)}
            />
          </div>
        </Card>

        <Card className="lg:col-span-3 relative overflow-hidden flex flex-col justify-between bg-gradient-to-br from-[#FAF6EC] via-[#F4ECDC] to-[#EBE3CE]">
          <SmartInsightBotanicalArt className="pointer-events-none absolute right-0 bottom-0 w-36 h-32 opacity-90" />
          <div className="relative z-10">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 rounded-lg bg-[#F7EAD7] text-[#D5851F] flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <h2 className="text-base font-bold text-[#3B281B]">Smart Insight</h2>
            </div>
            <p className="text-sm text-[#4A3424] leading-relaxed pr-4">
              {model.smartInsight}
            </p>
          </div>

          <div className="relative z-10 pt-4 mt-6">
            <Button
              variant="walnut"
              size="sm"
              onClick={() => onNavigate('nudges')}
              className="px-4"
            >
              <span>See suggestions</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </Card>
      </section>

      {/* Row 3: Goal Progress | Cash Flow Forecast | Your Financial Twin */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                  <Target className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#3B281B]">Goal Progress</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('goals')}
                className="text-xs font-semibold text-[#5A3E2B] hover:underline cursor-pointer"
              >
                View All →
              </button>
            </div>

            {topGoals.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm text-[#6B5342] mb-3">
                  No active savings goals yet. Set a target date to track your progress.
                </p>
                <Button variant="primary" size="sm" onClick={() => onNavigate('goals')}>
                  Create First Goal
                </Button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {topGoals.map((goal) => {
                  const pct = Math.min(100, Math.round((goal.savedAmount / Math.max(1, goal.targetAmount)) * 100));
                  return (
                    <div key={goal.id} className="p-3.5 rounded-xl bg-[#F3ECE0] border border-[#E2D8C6]">
                      <div className="flex items-center gap-3 mb-2">
                        <div className="w-9 h-9 rounded-lg bg-[#FAF6EC] border border-[#DFD5C3] text-[#5A3E2B] flex items-center justify-center shrink-0">
                          <Laptop className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[#3B281B] truncate">{goal.title}</p>
                          <p className="text-xs text-[#6B5342] tabular-nums">
                            {formatCurrency(goal.savedAmount, currency)} / {formatCurrency(goal.targetAmount, currency)}
                          </p>
                        </div>
                        <span className="text-sm font-bold text-[#5A7B41] tabular-nums">{pct}%</span>
                      </div>

                      <div className="w-full h-2.5 rounded-full bg-[#E3DAC9] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#87A96B] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="mt-2 flex items-center justify-between text-xs text-[#7D6857]">
                        <span>Target: {formatDisplayDate(goal.targetDate)}</span>
                        <span className="tabular-nums">
                          {formatCurrency(goal.monthlyContribution, currency)}/mo
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        <Card className="lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                  <BarChart2 className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#3B281B]">Cash Flow Forecast</h2>
              </div>

              <div className="flex items-center gap-3 text-[11px] font-medium text-[#5A3E2B]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#6E8F53] inline-block" />
                  <span>Projected Balance</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-[#D5851F] inline-block" />
                  <span>Expected Expenses</span>
                </span>
              </div>
            </div>

            <CashFlowLineChart points={model.cashFlowForecast} currency={currency} />
          </div>
        </Card>

        <Card className="lg:col-span-3 relative overflow-hidden flex flex-col justify-between bg-gradient-to-br from-[#FAF6EC] via-[#F3ECE0] to-[#EAE2D0]">
          <BotanicalCornerLeaves className="pointer-events-none absolute -top-1 right-0 w-20 h-20 opacity-80" />
          <svg
            viewBox="0 0 220 70"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-14 opacity-70"
            aria-hidden="true"
          >
            <path d="M0 70 C55 45, 110 38, 220 12 L220 70 Z" fill="#E3D7BF" />
            <path d="M0 70 C85 52, 160 55, 220 42 L220 70 Z" fill="#C8D6B5" fillOpacity="0.65" />
          </svg>

          <div className="relative z-10">
            <div className="flex items-start gap-3 mb-3 pr-6">
              <FinancialTwinLeafStackIcon className="w-10 h-10 shrink-0" />
              <div>
                <h2 className="text-base font-bold text-[#3B281B]">Your Financial Twin</h2>
                <p className="text-xs sm:text-sm text-[#4A3424] leading-relaxed mt-1">
                  Your living financial model is up to date with{' '}
                  <strong className="text-[#3B281B] tabular-nums">{transactions.length}</strong>{' '}
                  transactions,{' '}
                  <strong className="text-[#3B281B] tabular-nums">{goals.length}</strong> goal(s) and{' '}
                  <strong className="text-[#3B281B] tabular-nums">{obligationsCount}</strong>{' '}
                  recurring payments.
                </p>
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-4">
            <Button
              variant="walnut"
              onClick={() => onNavigate('financial-twin')}
              className="w-full"
            >
              <span>View My Twin</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </Card>
      </section>

      {/* Row 4: Recent Transactions | Monthly Trend | Upcoming Commitments */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Recent Transactions */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                  <ArrowUpDown className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#3B281B]">Recent Transactions</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs font-semibold text-[#5A3E2B] hover:underline cursor-pointer"
              >
                View All →
              </button>
            </div>

            {recentTxs.length === 0 ? (
              <p className="text-xs text-[#6B5342] py-6 text-center">
                No transactions logged yet. Add a transaction or reconcile a statement to populate your ledger.
              </p>
            ) : (
              <div className="divide-y divide-[#E7DEC9]">
                {recentTxs.map((tx) => (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {renderMerchantAvatar(tx)}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#3B281B] truncate">{tx.merchant}</p>
                        <p className="text-[11px] text-[#7D6857]">
                          {tx.category} · {formatShortDate(tx.date)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                        tx.type === 'income' ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatCurrency(tx.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* Monthly Trend (6-month Income vs Expenses bar chart) */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                  <BarChart2 className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#3B281B]">Monthly Trend</h2>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-medium text-[#5A3E2B]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#87A96B] inline-block" />
                  Income
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#D5851F] inline-block" />
                  Expenses
                </span>
              </div>
            </div>

            <MonthlyTrendBarChart points={model.monthlyTrend} currency={currency} />
          </div>
        </Card>

        {/* Upcoming Commitments */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                  <CalendarClock className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#3B281B]">Upcoming Commitments</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('recurring')}
                className="text-xs font-semibold text-[#5A3E2B] hover:underline cursor-pointer"
              >
                View All →
              </button>
            </div>

            {upcomingCommitments.length === 0 ? (
              <p className="text-xs text-[#6B5342] py-6 text-center">
                No upcoming recurring bills or subscriptions scheduled.
              </p>
            ) : (
              <div className="divide-y divide-[#E7DEC9]">
                {upcomingCommitments.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-[#F3ECE0] border border-[#DFD5C3] text-[#5A3E2B] flex items-center justify-center shrink-0">
                        {item.kind === 'subscription' ? (
                          <span className="text-xs font-bold text-[#B44634]">
                            {item.name.charAt(0).toUpperCase()}
                          </span>
                        ) : (
                          <Repeat className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#3B281B] truncate">{item.name}</p>
                        <p className="text-[11px] text-[#7D6857]">
                          {item.daysUntilDue >= 0 && item.daysUntilDue <= 14
                            ? item.daysUntilDue === 0
                              ? 'Due today'
                              : `Due in ${item.daysUntilDue} days`
                            : `Due on ${formatShortDate(item.nextDate)}`}
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-bold text-[#3B281B] tabular-nums whitespace-nowrap">
                      {formatCurrency(item.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </section>
    </div>
  );
}
