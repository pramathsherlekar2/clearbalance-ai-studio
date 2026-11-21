import { useMemo, useState } from 'react';
import { CalendarRange, Download, FileSpreadsheet, TrendingUp } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  computeFinancialReport,
  formatCurrency,
  ReportPeriod,
} from '../../lib/formatters';
import { MonthlyTrendBarChart, SpendingDonutChart } from '../ui/Charts';
import { Button, Card, EmptyState, SummaryStatCard } from '../ui/Primitives';

export function ReportsPage() {
  const { profile, transactions, recurringPayments, goals, model } = useFinance();
  const currency = profile?.currency ?? 'INR';
  const [period, setPeriod] = useState<ReportPeriod>('this_month');

  const report = useMemo(
    () => computeFinancialReport(profile, transactions, recurringPayments, goals, period),
    [profile, transactions, recurringPayments, goals, period]
  );

  const priceChanges = recurringPayments.filter((r) => r.kind !== 'income' && r.priceIncreased);

  const handleDownloadTxt = () => {
    const lines = [
      `ClearBalance Financial Report — ${report.periodLabel}`,
      `Member: ${profile?.displayName ?? 'Member'} (${profile?.email ?? ''})`,
      `------------------------------------------------------------`,
      `Transactions Included: ${report.transactionCount}`,
      `Total Income: ${formatCurrency(report.incomeTotal, currency)}`,
      `Total Expenses: ${formatCurrency(report.expenseTotal, currency)}`,
      `Net Savings: ${formatCurrency(report.netSavings, currency)} (${report.savingsRatePct}%)`,
      `Current Net Worth: ${formatCurrency(model.netWorth, currency)}`,
      `Total Liabilities: ${formatCurrency(model.liabilities, currency)} (${model.liabilityCount} account(s))`,
      `Financial Health Score: ${model.healthScore}/100 (${model.healthStatus})`,
      ``,
      `Category Breakdown vs Budget Baseline:`,
      ...report.categoryComparisons.map(
        (c) =>
          `  - ${c.category}: Actual ${formatCurrency(c.actual, currency)} (${c.percentageOfSpend}%) | Baseline ${formatCurrency(c.budgetBaseline, currency)}`
      ),
      ``,
      `Goals Progress (${report.activeGoalsSummary.length}):`,
      ...report.activeGoalsSummary.map(
        (g) =>
          `  - ${g.title}: ${formatCurrency(g.savedAmount, currency)} / ${formatCurrency(g.targetAmount, currency)} (${g.progressPct}%)`
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clearbalance-report-${period}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = () => {
    const header = 'Category,Actual Spend,Budget Baseline,Variance,Share %\n';
    const rows = report.categoryComparisons
      .map(
        (c) =>
          `"${c.category}",${c.actual},${c.budgetBaseline},${c.variance},${c.percentageOfSpend}%`
      )
      .join('\n');
    const summaryRow = `\n"SUMMARY - ${report.periodLabel}",Income:${report.incomeTotal},Expenses:${report.expenseTotal},NetSavings:${report.netSavings},${report.savingsRatePct}%`;
    const blob = new Blob([header + rows + summaryRow], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clearbalance-report-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const donutItems = report.categoryComparisons.map((c) => ({
    category: c.category,
    amount: c.actual,
    percentage: c.percentageOfSpend,
    color: c.color,
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#3B281B]">Financial Report — {report.periodLabel}</h2>
          <p className="text-xs sm:text-sm text-[#6B5342]">
            {report.transactionCount} transaction(s) analyzed · Budget variance, category shares, goal pace, and exports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF6EC] border border-[#D4C7B1]">
            <CalendarRange className="w-3.5 h-3.5 text-[#5A3E2B]" />
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              aria-label="Report period"
              className="bg-transparent text-xs font-semibold text-[#3B281B] focus:outline-none cursor-pointer"
            >
              <option value="this_month">This Month</option>
              <option value="last_month">Prior Month</option>
              <option value="last_3_months">Last 3 Months</option>
              <option value="last_6_months">Last 6 Months</option>
              <option value="all_time">All Recorded History</option>
              {report.availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  Month: {ym}
                </option>
              ))}
            </select>
          </div>
          <Button variant="secondary" size="sm" onClick={handleDownloadCsv} disabled={!report.hasData}>
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </Button>
          <Button variant="walnut" size="sm" onClick={handleDownloadTxt}>
            <Download className="w-3.5 h-3.5" />
            Download Report
          </Button>
        </div>
      </div>

      {!report.hasData ? (
        <Card>
          <EmptyState
            icon={<FileSpreadsheet className="w-5 h-5" />}
            title={`No transactions recorded for ${report.periodLabel}`}
            description="ClearBalance never invents sample metrics when a period has no transactions. Switch to All Recorded History or import a bank statement."
            action={
              period !== 'all_time' && transactions.length > 0 ? (
                <Button variant="primary" size="sm" onClick={() => setPeriod('all_time')}>
                  View All Recorded History
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <SummaryStatCard
              title="Period Income"
              value={formatCurrency(report.incomeTotal, currency)}
              subtitle={`${report.transactionCount} total records in period`}
              iconBg="#7D9A62"
              accent="sage"
              icon={<TrendingUp className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Period Expenses"
              value={formatCurrency(report.expenseTotal, currency)}
              subtitle={
                report.topCategory
                  ? `Top: ${report.topCategory.category} (${report.topCategory.percentageOfSpend}%)`
                  : 'No categorized expenses'
              }
              iconBg="#C66647"
              accent="terracotta"
              icon={<FileSpreadsheet className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Net Savings"
              value={formatCurrency(report.netSavings, currency)}
              subtitle={`Savings rate: ${report.savingsRatePct}%`}
              subtitleTone={report.netSavings >= 0 ? 'positive' : 'warning'}
              iconBg="#D5851F"
              accent="amber"
              icon={<TrendingUp className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Active Goals On Track"
              value={`${report.goalsOnTrackCount} / ${report.activeGoalsSummary.length}`}
              subtitle={`Monthly recurring pace: ${formatCurrency(report.recurringObligationTotal, currency)}`}
              iconBg="#7D9A62"
              accent="sage"
              icon={<TrendingUp className="w-5 h-5" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-6">
              <h3 className="text-base font-bold text-[#3B281B] mb-4">Category Share Breakdown</h3>
              <SpendingDonutChart
                items={donutItems}
                totalSpent={report.expenseTotal}
                currency={currency}
              />
            </Card>

            <Card className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#3B281B]">Actual vs Budget Baseline</h3>
                <span className="text-[11px] text-[#7D6857]">Derived from Financial Profile</span>
              </div>
              <div className="space-y-3">
                {report.categoryComparisons.map((item) => {
                  const pctOfBudget =
                    item.budgetBaseline > 0
                      ? Math.min(135, Math.round((item.actual / item.budgetBaseline) * 100))
                      : 0;
                  const over = item.budgetBaseline > 0 && item.actual > item.budgetBaseline;
                  return (
                    <div key={item.category} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#3B281B]">{item.category}</span>
                        <span className="tabular-nums text-[#4A3424]">
                          <strong>{formatCurrency(item.actual, currency)}</strong>
                          {item.budgetBaseline > 0 && (
                            <span className="text-[#7D6857]"> / {formatCurrency(item.budgetBaseline, currency)}</span>
                          )}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#E5DBC9] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${over ? 'bg-[#C66647]' : 'bg-[#87A96B]'}`}
                          style={{ width: `${Math.min(100, pctOfBudget || (item.actual > 0 ? 40 : 0))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-6">
              <h3 className="text-base font-bold text-[#3B281B] mb-3">6-Month Income vs Expenses Trend</h3>
              <MonthlyTrendBarChart points={model.monthlyTrend} currency={currency} />
            </Card>

            <Card className="lg:col-span-6 space-y-5">
              <div>
                <h3 className="text-base font-bold text-[#3B281B] mb-2">Goal Progress</h3>
                {report.activeGoalsSummary.length === 0 ? (
                  <p className="text-xs text-[#6B5342]">No active goals tracked yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {report.activeGoalsSummary.map((g) => (
                      <div key={g.id} className="text-xs">
                        <div className="flex justify-between font-medium text-[#3B281B] mb-1">
                          <span>{g.title}</span>
                          <span className="tabular-nums">
                            {formatCurrency(g.savedAmount, currency)} / {formatCurrency(g.targetAmount, currency)} ({g.progressPct}%)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#DFD5C3] overflow-hidden">
                          <div className="h-full bg-[#87A96B]" style={{ width: `${g.progressPct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-[#E2D8C6]">
                <h3 className="text-base font-bold text-[#3B281B] mb-2">Recurring Price Alerts</h3>
                {priceChanges.length === 0 ? (
                  <p className="text-xs text-[#5A7B41] font-medium">
                    All recurring bills and subscriptions remained stable this period.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {priceChanges.map((r) => (
                      <div
                        key={r.id}
                        className="p-2.5 rounded-xl bg-[#F7EAD7] text-xs flex items-center justify-between"
                      >
                        <span className="font-semibold text-[#3B281B]">{r.name}</span>
                        <span className="tabular-nums text-[#8C5214]">
                          {formatCurrency(r.previousAmount, currency)} → {formatCurrency(r.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
