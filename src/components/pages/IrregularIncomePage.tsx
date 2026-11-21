import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Info,
  PiggyBank,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { updateTransactionFields } from '../../lib/firestoreService';
import { formatCurrency, formatShortDate } from '../../lib/formatters';
import { computeIrregularIncomeAnalysis } from '../../lib/irregularIncomeEngine';
import { AppRoute, Transaction } from '../../types/finance';
import { Button, Card, EmptyState, SummaryStatCard } from '../ui/Primitives';

export function IrregularIncomePage({ onNavigate }: { onNavigate?: (route: AppRoute) => void }) {
  const { user, profile, transactions } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const analysis = useMemo(
    () =>
      computeIrregularIncomeAnalysis(
        transactions,
        profile?.emergencyFund ?? 0,
        profile?.fixedExpenses ?? 0,
        currency
      ),
    [transactions, profile?.emergencyFund, profile?.fixedExpenses, currency]
  );

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleToggleExclude = async (tx: Transaction) => {
    if (!user) return;
    setBusyId(tx.id);
    setNotice(null);
    setError(null);
    try {
      const nextExcluded = !tx.excludeFromIncome;
      await updateTransactionFields(user.uid, tx.id, { excludeFromIncome: nextExcluded });
      setNotice(
        nextExcluded
          ? `Excluded "${tx.merchant}" (${formatCurrency(tx.amount, currency)}) from baseline income calculations.`
          : `Included "${tx.merchant}" (${formatCurrency(tx.amount, currency)}) back into baseline income calculations.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update transaction income exclusion.');
    } finally {
      setBusyId(null);
    }
  };

  const maxChartVal = Math.max(
    1,
    analysis.safeBaselineBudget,
    ...analysis.monthlySeries.map((m) => m.amount)
  );
  const baselinePct = Math.min(100, Math.round((analysis.safeBaselineBudget / maxChartVal) * 100));

  const tierTone =
    analysis.volatilityTier === 'Steady'
      ? 'bg-[#E4EEDB] border-[#9BB983] text-[#3F592B]'
      : analysis.volatilityTier === 'Moderate'
        ? 'bg-[#F6E9D2] border-[#E0C38E] text-[#8E5311]'
        : analysis.volatilityTier === 'High Volatility'
          ? 'bg-[#F9E4DF] border-[#D99B8C] text-[#7D2B1D]'
          : 'bg-[#EDE5D6] border-[#CFC3AE] text-[#5A3E2B]';

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Activity className="w-5 h-5 text-[#6E8F53]" />
              <h2 className="text-lg font-bold text-[#3B281B]">
                Irregular Income & Volatility Planner
              </h2>
              <span className={`px-2.5 py-0.5 rounded-lg border text-xs font-semibold ${tierTone}`}>
                {analysis.volatilityTier}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#6B5342] max-w-3xl leading-relaxed">
              Calibrate a conservative safe monthly spending baseline and volatility reserve from your actual recorded income credits — without inventing or smoothing unrecorded months.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#7D6857] tabular-nums">
              <span>Months Analyzed: <strong className="text-[#3B281B]">{analysis.monthsRecorded}</strong></span>
              <span aria-hidden="true">·</span>
              <span>Confidence: <strong className="text-[#3B281B]">{analysis.confidenceLabel}</strong></span>
              <span aria-hidden="true">·</span>
              <span>Dispersion (CV): <strong className="text-[#3B281B]">{analysis.coefficientOfVariationPct}%</strong></span>
              <span aria-hidden="true">·</span>
              <span>Excluded Credits: <strong className="text-[#3B281B]">{analysis.excludedCount}</strong></span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onNavigate && (
              <>
                <Button variant="secondary" size="sm" onClick={() => onNavigate('profile')}>
                  Update Reserve
                </Button>
                <Button variant="walnut" size="sm" onClick={() => onNavigate('budgets')}>
                  <PiggyBank className="w-3.5 h-3.5" />
                  Smart Budget Planner
                </Button>
              </>
            )}
          </div>
        </div>

        {notice && (
          <div className="mt-3 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="mt-3 p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs font-medium text-[#7D2B1D] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </Card>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryStatCard
          title="Safe Monthly Baseline"
          value={formatCurrency(analysis.safeBaselineBudget, currency)}
          subtitle={
            analysis.hasEnoughData
              ? 'Lower of 75% median or 25th pct'
              : 'Requires >= 2 months of credits'
          }
          subtitleTone={analysis.safeBaselineBudget > 0 ? 'positive' : 'neutral'}
          iconBg="#7D9A62"
          accent="sage"
          icon={<ShieldCheck className="w-5 h-5" />}
        />

        <SummaryStatCard
          title="Median Monthly Income"
          value={formatCurrency(analysis.medianMonthlyIncome, currency)}
          subtitle={`Mean: ${formatCurrency(analysis.meanMonthlyIncome, currency)}`}
          subtitleTone="neutral"
          iconBg="#5A3E2B"
          accent="sage"
          icon={<TrendingUp className="w-5 h-5" />}
        />

        <SummaryStatCard
          title={`Reserve Target (${analysis.recommendedReserveMonths} mos)`}
          value={formatCurrency(analysis.recommendedReserveAmount, currency)}
          subtitle={
            analysis.reserveGap > 0
              ? `Gap: ${formatCurrency(analysis.reserveGap, currency)}`
              : 'Emergency reserve meets target'
          }
          subtitleTone={analysis.reserveGap > 0 ? 'warning' : 'positive'}
          iconBg="#D5851F"
          accent="amber"
          icon={<CalendarRange className="w-5 h-5" />}
        />

        <SummaryStatCard
          title="Income Stability Score"
          value={analysis.hasEnoughData ? `${analysis.stabilityScore}/100` : 'Insufficient'}
          subtitle={
            analysis.hasEnoughData
              ? `Std dev: ${formatCurrency(analysis.stdDevMonthlyIncome, currency)}`
              : `${analysis.monthsRecorded} month recorded so far`
          }
          subtitleTone={
            !analysis.hasEnoughData
              ? 'neutral'
              : analysis.stabilityScore >= 70
                ? 'positive'
                : 'warning'
          }
          iconBg="#B4532A"
          accent="terracotta"
          icon={<Activity className="w-5 h-5" />}
        />
      </div>

      {/* Monthly Income Bar Trend + Dispersion Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <Card className="lg:col-span-7 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-bold text-[#3B281B]">
                  Recorded Monthly Income Timeline
                </h3>
                <p className="text-xs text-[#6B5342]">
                  Contiguous calendar months from earliest to latest credit; gap months appear as zero.
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[#5A3E2B]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#87A96B] inline-block" />
                  Normal Month
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#D5851F] inline-block" />
                  Low / Gap Month
                </span>
              </div>
            </div>

            {analysis.monthlySeries.length === 0 ? (
              <EmptyState
                icon={<CalendarRange className="w-5 h-5" />}
                title="No recorded income credits yet"
                description="Add income transactions in your ledger to inspect month-to-month variability and compute a safe spending floor."
                action={
                  onNavigate ? (
                    <Button variant="walnut" size="sm" onClick={() => onNavigate('transactions')}>
                      Open Transactions
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="relative pt-4 pb-2">
                {/* Chart Canvas */}
                <div className="relative h-52 flex items-end gap-2 sm:gap-3 border-b border-[#D8CCB7] px-2 pb-1">
                  {analysis.safeBaselineBudget > 0 && (
                    <div
                      className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-[#5A3E2B]/65 z-10 flex justify-end"
                      style={{ bottom: `${baselinePct}%` }}
                    >
                      <span className="-mt-5 px-1.5 py-0.5 rounded bg-[#FAF6EC]/95 border border-[#DFD5C3] text-[10px] font-semibold text-[#5A3E2B] tabular-nums">
                        Safe Baseline {formatCurrency(analysis.safeBaselineBudget, currency)}
                      </span>
                    </div>
                  )}

                  {analysis.monthlySeries.map((pt) => {
                    const barHeightPct =
                      pt.amount <= 0 ? 4 : Math.max(8, Math.round((pt.amount / maxChartVal) * 100));
                    return (
                      <div
                        key={pt.monthKey}
                        className="flex-1 min-w-[28px] h-full flex flex-col justify-end items-center group"
                      >
                        <div className="w-full max-w-[44px] flex flex-col items-center justify-end h-full">
                          <span className="text-[10px] font-semibold text-[#4A3424] tabular-nums mb-1 opacity-0 group-hover:opacity-100 transition-opacity truncate max-w-full">
                            {formatCurrency(pt.amount, currency)}
                          </span>
                          <div
                            title={`${pt.monthLabel}: ${formatCurrency(pt.amount, currency)} (${pt.transactionCount} credit${pt.transactionCount === 1 ? '' : 's'})`}
                            className={`w-full rounded-t-lg transition-all duration-200 ${
                              pt.isLowOrMissing ? 'bg-[#D5851F]' : 'bg-[#87A96B]'
                            }`}
                            style={{ height: `${barHeightPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* X-Axis Labels */}
                <div className="flex items-center gap-2 sm:gap-3 px-2 pt-2">
                  {analysis.monthlySeries.map((pt) => (
                    <div key={pt.monthKey} className="flex-1 min-w-[28px] text-center">
                      <p className="text-[10.5px] font-medium text-[#5A3E2B] truncate">
                        {pt.monthLabel}
                      </p>
                      <p className="text-[10px] text-[#7D6857] tabular-nums">
                        {pt.transactionCount} tx
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {analysis.monthlySeries.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[#E6DEC9] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
              <div>
                <p className="text-[#7D6857]">Lowest Month</p>
                <p className="font-bold text-[#3B281B]">
                  {formatCurrency(analysis.minMonthlyIncome, currency)}
                </p>
              </div>
              <div>
                <p className="text-[#7D6857]">Highest Month</p>
                <p className="font-bold text-[#3B281B]">
                  {formatCurrency(analysis.maxMonthlyIncome, currency)}
                </p>
              </div>
              <div>
                <p className="text-[#7D6857]">Current Reserve</p>
                <p className="font-bold text-[#5A7B41]">
                  {formatCurrency(analysis.currentEmergencyFund, currency)}
                </p>
              </div>
              <div>
                <p className="text-[#7D6857]">Low / Gap Months</p>
                <p className="font-bold text-[#B4532A]">
                  {analysis.missingOrLowMonths.length}
                </p>
              </div>
            </div>
          )}
        </Card>

        {/* Assumptions & Honest Limitations */}
        <Card className="lg:col-span-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-[#D5851F]" />
              <h3 className="text-base font-bold text-[#3B281B]">
                Methodology, Assumptions & Limitations
              </h3>
            </div>

            {analysis.limitations.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#F6E9D2]/75 border border-[#E0C38E] space-y-2">
                <p className="text-xs font-bold text-[#6B4512]">Current Data Limitations</p>
                <ul className="space-y-1.5 text-xs text-[#6B4512] leading-relaxed">
                  {analysis.limitations.map((lim, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#D5851F] shrink-0 mt-0.5" />
                      <span>{lim}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-bold text-[#5A3E2B]">Deterministic Calculation Rules</p>
              <ul className="divide-y divide-[#E7DEC9] text-xs text-[#4A3424]">
                {analysis.assumptions.map((rule, i) => (
                  <li key={i} className="py-2 leading-relaxed">
                    {rule}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] text-xs text-[#5A3E2B] leading-relaxed">
            <strong>Tip:</strong> Refunds, self-transfers, or reimbursements marked as income can artificially inflate your volatility. Exclude them below so your baseline reflects genuine earned income.
          </div>
        </Card>
      </div>

      {/* Recorded Income Transactions with Include / Exclude Toggle */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base font-bold text-[#3B281B]">
              Recorded Income Credits ({analysis.allIncomeTransactions.length})
            </h3>
            <p className="text-xs text-[#6B5342]">
              Exclude non-income credits (reimbursements, self-transfers, refunds) from irregular income statistics.
            </p>
          </div>
          <span className="text-xs text-[#6B5342] tabular-nums">
            {analysis.includedIncomeTransactions.length} included · {analysis.excludedCount} excluded
          </span>
        </div>

        {analysis.allIncomeTransactions.length === 0 ? (
          <EmptyState
            icon={<TrendingUp className="w-5 h-5" />}
            title="No income transactions in ledger"
            description="Once salary, freelance invoices, or client payouts are imported or added, you can include or exclude individual entries here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E1D7C5] text-[#6B5342]">
                  <th className="py-2 pr-3 font-semibold">Date</th>
                  <th className="py-2 pr-3 font-semibold">Source / Merchant</th>
                  <th className="py-2 pr-3 font-semibold">Category</th>
                  <th className="py-2 pr-3 font-semibold text-right">Amount</th>
                  <th className="py-2 pr-3 font-semibold">Baseline Status</th>
                  <th className="py-2 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE3D3]">
                {analysis.allIncomeTransactions.map((tx) => {
                  const excluded = Boolean(tx.excludeFromIncome);
                  return (
                    <tr
                      key={tx.id}
                      className={`text-[#3B281B] ${excluded ? 'opacity-65 bg-[#F3EDE0]/50' : ''}`}
                    >
                      <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                        {formatShortDate(tx.date)}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold max-w-[240px] truncate">
                        {tx.merchant}
                      </td>
                      <td className="py-2.5 pr-3 text-[#6B5342]">{tx.category}</td>
                      <td className="py-2.5 pr-3 text-right font-bold tabular-nums text-[#5A7B41] whitespace-nowrap">
                        +{formatCurrency(tx.amount, currency)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-semibold ${
                            excluded
                              ? 'bg-[#EDE5D6] text-[#6B5342]'
                              : 'bg-[#E4EEDB] text-[#3F592B]'
                          }`}
                        >
                          {excluded ? 'Excluded' : 'Included'}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          variant={excluded ? 'secondary' : 'ghost'}
                          size="sm"
                          disabled={busyId === tx.id}
                          onClick={() => handleToggleExclude(tx)}
                        >
                          {busyId === tx.id
                            ? 'Updating...'
                            : excluded
                              ? 'Include in Baseline'
                              : 'Exclude (Transfer/Refund)'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
