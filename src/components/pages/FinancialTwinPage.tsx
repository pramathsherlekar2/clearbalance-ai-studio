import { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Scale,
  ShieldCheck,
  Sprout,
  TrendingUp,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { saveProfileSnapshot } from '../../lib/firestoreService';
import { formatCurrency, formatDisplayDate } from '../../lib/formatters';
import { AppRoute } from '../../types/finance';
import { BotanicalTwinIllustration, CircularHealthGauge } from '../ui/Charts';
import { Button, Card, SummaryStatCard } from '../ui/Primitives';

export function FinancialTwinPage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { user, profile, transactions, goals, recurringPayments, profileHistory, model } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [capturing, setCapturing] = useState(false);
  const [capturedMsg, setCapturedMsg] = useState(false);

  const obligationCount = recurringPayments.filter((r) => r.kind !== 'income').length;

  const handleCaptureSnapshot = async () => {
    if (!user) return;
    setCapturing(true);
    setCapturedMsg(false);
    try {
      await saveProfileSnapshot(user.uid, {
        label: `Twin Snapshot (${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`,
        monthlyIncome: model.monthlyIncome,
        monthlyExpenses: model.monthlyExpenses,
        savingsRate: model.savingsRate,
        healthScore: model.healthScore,
        netBalance: model.netWorth,
      });
      setCapturedMsg(true);
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Living Financial Twin Hero Card */}
      <Card>
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex-1 space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#5A7B41]">
              <Sprout className="w-4 h-4" />
              <span>Living Money Model · Continuously Adapting</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#3B281B]">
              {profile?.displayName || 'Your'} Living Financial Twin
            </h2>
            <p className="text-sm text-[#6B5342] max-w-2xl leading-relaxed">
              Synchronized across{' '}
              <strong className="text-[#3B281B] tabular-nums">{transactions.length}</strong>{' '}
              transactions,{' '}
              <strong className="text-[#3B281B] tabular-nums">{goals.length}</strong> active goals,{' '}
              <strong className="text-[#3B281B] tabular-nums">{obligationCount}</strong>{' '}
              recurring obligations, and{' '}
              <strong className="text-[#3B281B] tabular-nums">
                {formatCurrency(model.liabilities, currency)}
              </strong>{' '}
              in tracked liabilities ({model.liabilityCount} account(s)).
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-2.5">
              <Button variant="walnut" size="sm" onClick={handleCaptureSnapshot} disabled={capturing}>
                <Camera className="w-3.5 h-3.5" />
                {capturing ? 'Saving Snapshot...' : 'Capture Twin Snapshot'}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('profile')}>
                Edit Profile & Debt
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('what-if')}>
                Run What-If Simulation
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('life-event')}>
                Stress-Test Life Event
              </Button>
            </div>
            {capturedMsg && (
              <p className="text-xs font-medium text-[#5A7B41] flex items-center gap-1.5 pt-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Snapshot saved to your timeline below.
              </p>
            )}
          </div>

          <div className="flex items-center gap-6 shrink-0">
            <BotanicalTwinIllustration className="w-28 h-28 hidden sm:block" />
            <CircularHealthGauge score={model.healthScore} />
          </div>
        </div>
      </Card>

      {/* Core Twin Indicators */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <SummaryStatCard
          title="Expected / Proj. Income"
          value={formatCurrency(model.monthlyIncome, currency)}
          subtitle={`Recorded credits: ${formatCurrency(model.actualRecordedIncome, currency)}`}
          iconBg="#87A96B"
          icon={<TrendingUp className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Monthly Expenses"
          value={formatCurrency(model.monthlyExpenses, currency)}
          subtitle={`Fixed baseline: ${formatCurrency(profile?.fixedExpenses ?? 0, currency)}`}
          iconBg="#BA5C3B"
          icon={<TrendingUp className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Net Worth"
          value={formatCurrency(model.netWorth, currency)}
          subtitle={`Balance ${formatCurrency(model.totalBalance, currency)}`}
          subtitleTone={model.netWorth >= 0 ? 'positive' : 'warning'}
          iconBg="#5A3E2B"
          icon={<Sprout className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Liabilities / Debt"
          value={formatCurrency(model.liabilities, currency)}
          subtitle={`${model.liabilityCount} acct · ${model.debtToIncomePct}% DTI`}
          subtitleTone={model.liabilities > 0 ? 'warning' : 'positive'}
          iconBg="#A33D2C"
          icon={<Scale className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Emergency Runway"
          value={`${model.emergencyRunwayMonths} mos`}
          subtitle={`${formatCurrency(profile?.emergencyFund ?? 0, currency)} reserve`}
          subtitleTone={model.emergencyRunwayMonths >= 3 ? 'positive' : 'warning'}
          iconBg="#D5851F"
          icon={<ShieldCheck className="w-5 h-5" />}
        />
      </div>

      {/* Synchronized 7-Factor Health Score Breakdown */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base font-bold text-[#3B281B]">
              Financial Health Score Breakdown ({model.healthScore}/100 · {model.healthStatus})
            </h3>
            <p className="text-xs text-[#6B5342]">
              Centralized deterministic 7-factor rubric synchronized with Dashboard and Financial Profile.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#5A3E2B] tabular-nums">
            Savings Rate: {model.savingsRate}% (Target {profile?.savingsTargetRate ?? 25}%)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Savings Rate', pts: model.healthBreakdown.savingsPts, max: 25, tone: '#87A96B' },
            { label: 'Emergency Runway', pts: model.healthBreakdown.runwayPts, max: 20, tone: '#6E8F53' },
            { label: 'Debt & Liabilities', pts: model.healthBreakdown.debtPts, max: 20, tone: '#D5851F' },
            { label: 'Fixed Cost Discipline', pts: model.healthBreakdown.fixedCostPts, max: 10, tone: '#5A3E2B' },
            { label: 'Goals & Expense Pace', pts: model.healthBreakdown.goalStabilityPts, max: 10, tone: '#9E825C' },
            { label: 'Income Stability', pts: model.healthBreakdown.incomeStabilityPts, max: 8, tone: '#7A9A6B' },
            { label: 'Data Quality', pts: model.healthBreakdown.dataQualityPts, max: 7, tone: '#B4532A' },
          ].map((factor) => {
            const pct = Math.min(100, Math.round((factor.pts / factor.max) * 100));
            return (
              <div key={factor.label} className="p-3 rounded-xl bg-[#FAF6EC] border border-[#E2D8C6]">
                <div className="flex items-center justify-between text-xs font-semibold text-[#3B281B] mb-1.5">
                  <span>{factor.label}</span>
                  <span className="tabular-nums">
                    {factor.pts}/{factor.max}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#E5DBC9] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: factor.tone }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Twin Insights, Goal Status & Historical Change Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-5 space-y-4">
          <h3 className="text-base font-bold text-[#3B281B]">Behavioral Insights & Goal Status</h3>
          <div className="p-3.5 rounded-xl bg-[#FAF6EC] border border-[#E2D8C6] text-sm text-[#4A3424] leading-relaxed">
            {model.smartInsight}
          </div>
          <div className="space-y-2.5">
            {goals.length === 0 ? (
              <p className="text-xs text-[#6B5342]">No active goals linked to your twin yet.</p>
            ) : (
              goals.map((g) => {
                const pct = Math.min(100, Math.round((g.savedAmount / Math.max(1, g.targetAmount)) * 100));
                return (
                  <div key={g.id} className="p-3 rounded-xl bg-[#FAF6EC] border border-[#E2D8C6] text-xs">
                    <div className="flex justify-between font-semibold text-[#3B281B]">
                      <span>{g.title}</span>
                      <span className="tabular-nums">{pct}%</span>
                    </div>
                    <p className="text-[#7D6857] mt-0.5">
                      Target {formatDisplayDate(g.targetDate)} ·{' '}
                      {formatCurrency(g.savedAmount, currency)} / {formatCurrency(g.targetAmount, currency)}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <Card className="lg:col-span-7">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-4 h-4 text-[#5A3E2B]" />
            <h3 className="text-base font-bold text-[#3B281B]">Financial Change Timeline</h3>
          </div>
          {profileHistory.length === 0 ? (
            <p className="text-sm text-[#6B5342]">
              Capture your first Twin Snapshot above or update your Financial Profile to track month-over-month changes.
            </p>
          ) : (
            <div className="space-y-3">
              {profileHistory.map((snap) => (
                <div
                  key={snap.id}
                  className="p-3.5 rounded-xl bg-[#FAF6EC] border border-[#E2D8C6] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-bold text-[#3B281B]">{snap.label}</p>
                    <p className="text-xs text-[#6B5342] tabular-nums">
                      Income: {formatCurrency(snap.monthlyIncome, currency)} · Expenses:{' '}
                      {formatCurrency(snap.monthlyExpenses, currency)} · Savings Rate: {snap.savingsRate}%
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-bold tabular-nums">
                    <span className="px-2.5 py-1 rounded-lg bg-[#DCE6D0] text-[#4A6833]">
                      Score {snap.healthScore}/100
                    </span>
                    <span className="text-[#3B281B] text-sm">
                      {formatCurrency(snap.netBalance, currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
